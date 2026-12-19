/** Authentik OIDC using the standard client; native Litpage sessions/permissions remain authoritative. */
import * as oidc from 'openid-client';
import { createHash } from 'node:crypto';
import type { Hono } from 'hono';
import { newId } from '@nc/shared/ids.ts';
import { db, findUserIdByEmail, getRecord, tx } from './db.ts';
import { saveRecord } from './seed.ts';
import { createSession, parseCookies, sessionCookie, userForToken } from './auth.ts';
import { hit } from './ratelimit.ts';
import { auditAccount } from './audit.ts';

const COOKIE = '__Host-lit_sso';
const TTL = 10 * 60_000;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
export class SsoError extends Error {}
export const messages: Record<string, string> = {
  failed: 'SSO could not complete. Please try again.',
  collision: 'This email already has a Litpage account. Sign in with your existing method, then connect Authentik in Settings → Account.',
  denied: 'This account is not permitted to sign in.',
  linked: 'Authentik connected. You can now use SSO to sign in.',
};
export function safeReturn(value: string | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\r\n]/.test(value) || value.startsWith('/api/') || value.length > 2000) return '/';
  return value;
}
function settings() {
  const e = process.env;
  if (!e.NC_SSO_ISSUER || !e.NC_SSO_CLIENT_ID || !e.NC_SSO_CLIENT_SECRET || !e.NC_SSO_SPACE_ID) return null;
  const issuer = new URL(e.NC_SSO_ISSUER), origin = new URL(e.NC_PUBLIC_URL!);
  if (issuer.protocol !== 'https:' || origin.protocol !== 'https:' || issuer.username || issuer.password || origin.username || origin.password) throw new SsoError('Invalid SSO configuration');
  return { issuer, origin: origin.origin, clientId: e.NC_SSO_CLIENT_ID, secret: e.NC_SSO_CLIENT_SECRET, spaceId: e.NC_SSO_SPACE_ID,
    groupClaim: e.NC_SSO_GROUP_CLAIM ?? 'litpage_groups', allowed: e.NC_SSO_ALLOWED_GROUP ?? 'litpage-internal-users', admin: e.NC_SSO_ADMIN_GROUP ?? 'authentik Admins',
    ownerUuid: e.NC_SSO_OWNER_UUID, ownerSubject: e.NC_SSO_OWNER_SUBJECT, ownerHome: safeReturn(e.NC_SSO_OWNER_HOME), ownerPreviousUserId: e.NC_SSO_OWNER_PREVIOUS_USER_ID, ownerId: e.NC_SSO_OWNER_USER_ID };
}
export function installSsoTables() {
  db.exec(`CREATE TABLE IF NOT EXISTS lit_sso_flows (
    id TEXT PRIMARY KEY, state TEXT NOT NULL, nonce TEXT NOT NULL, verifier TEXT NOT NULL,
    expires INTEGER NOT NULL, user_id TEXT, session_hash TEXT, return_to TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS lit_sso_flows_expires ON lit_sso_flows(expires);
    CREATE TABLE IF NOT EXISTS lit_sso_identities (
      issuer TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL, managed INTEGER NOT NULL DEFAULT 0,
      created_time INTEGER NOT NULL, PRIMARY KEY(issuer, subject), UNIQUE(issuer, user_id));`);
}
installSsoTables();
let cached: { key: string; expires: number; promise: Promise<oidc.Configuration> } | undefined;
async function configuration(s: NonNullable<ReturnType<typeof settings>>) {
  const key = hash(s.issuer.href + s.clientId + s.secret);
  if (!cached || cached.key !== key || cached.expires < Date.now()) {
    const guardedFetch: oidc.CustomFetch = async (input, init) => {
      const u = new URL(String(input));
      if (u.origin !== s.issuer.origin || u.protocol !== 'https:' || u.username || u.password) throw new SsoError('Unexpected identity endpoint');
      const res = await fetch(input, { ...init as RequestInit, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
      if (res.status >= 300 && res.status < 400) throw new SsoError('Identity endpoint redirected');
      const reader = res.body?.getReader(), chunks: Uint8Array[] = []; let size = 0;
      if (reader) for (;;) {
        const {value, done} = await reader.read(); if (done) break; size += value.byteLength;
        if (size > 1024 * 1024) { await reader.cancel(); throw new SsoError('Identity response too large'); } chunks.push(value);
      }
      const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return new Response(bytes, { status: res.status, headers: res.headers });
    };
    const promise = oidc.discovery(s.issuer, s.clientId, { client_secret: s.secret, id_token_signed_response_alg: 'RS256' }, undefined, { [oidc.customFetch]: guardedFetch })
      .then(c => { oidc.enableNonRepudiationChecks(c); return c; });
    cached = { key, expires: Date.now() + 300_000, promise };
    promise.catch(() => { if (cached?.promise === promise) cached = undefined; });
  }
  return cached.promise;
}
export interface Profile { sub: string; email: string; name: string; groups: string[]; uuid?: string }
export function profile(info: Record<string, unknown>, s: {groupClaim: string; allowed: string}): Profile {
  const groups = info[s.groupClaim];
  if (typeof info.sub !== 'string' || !info.sub || typeof info.email !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(info.email) || !Array.isArray(groups) || !groups.includes(s.allowed)) throw new SsoError('denied');
  return { sub: info.sub, email: info.email.toLowerCase(), name: typeof info.name === 'string' ? info.name.slice(0, 200) : '', groups: groups.filter((x): x is string => typeof x === 'string'), uuid: typeof info.litpage_user_uuid === 'string' ? info.litpage_user_uuid : undefined };
}
/** All account/membership/link mutations commit together. Existing accounts are never linked by email. */
export function resolveIdentity(p: Profile, s: {issuer: URL; spaceId: string; admin: string; ownerUuid?: string; ownerSubject?: string; ownerPreviousUserId?: string; ownerId?: string}, linkUser?: string): string {
  return tx(() => {
    const issuer = s.issuer.href;
    const space = getRecord<any>('space', s.spaceId);
    if (!space || space.alive === false) throw new SsoError('denied');
    let existing = db.prepare('SELECT user_id, managed FROM lit_sso_identities WHERE issuer=? AND subject=?').get(issuer, p.sub) as {user_id: string; managed: number} | undefined;
    const ownerId = s.ownerUuid && p.uuid === s.ownerUuid && s.ownerSubject === p.sub ? s.ownerId : undefined;
    // Reconcile only the explicitly recorded empty account from this SSO rollout.
    if (ownerId && existing?.managed === 1 && existing.user_id === s.ownerPreviousUserId && (!linkUser || linkUser === ownerId)) {
      if (!space.permissions?.some((x: any) => x.user_id === ownerId && x.role === 'owner')) throw new SsoError('denied');
      db.prepare('UPDATE lit_sso_identities SET user_id=?, managed=0 WHERE issuer=? AND subject=? AND user_id=? AND managed=1').run(ownerId, issuer, p.sub, s.ownerPreviousUserId!);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(s.ownerPreviousUserId!);
      saveRecord('space', {...space, permissions: space.permissions.filter((x: any) => x.user_id !== s.ownerPreviousUserId)});
      existing = {user_id: ownerId, managed: 0};
    }
    if (existing && (linkUser && existing.user_id !== linkUser || ownerId && existing.user_id !== ownerId)) throw new SsoError('denied');
    if (linkUser && ownerId && linkUser !== ownerId) throw new SsoError('denied');
    let userId = existing?.user_id ?? ownerId ?? linkUser;
    const managed = existing?.managed ?? (userId ? 0 : 1);
    if (!userId) {
      if (findUserIdByEmail(p.email)) throw new SsoError('collision');
      userId = newId();
      saveRecord('lit_user', { id: userId, email: p.email, name: p.name, given_name: p.name, created_time: Date.now(), onboarding_completed: true });
      saveRecord('user_root', { id: userId, space_views: [] });
      saveRecord('user_settings', { id: userId, settings: { locale: 'en-US', time_zone: 'Asia/Makassar', preferred_theme: 'system' } });
    }
    const localUser = getRecord<any>('lit_user', userId);
    if (!localUser || localUser.deleted_time || !localUser.email) throw new SsoError('denied');
    if (ownerId && !space.permissions?.some((x: any) => x.user_id === ownerId && x.role === 'owner')) throw new SsoError('denied');
    // Only provisioned users have IdP-managed roles. Explicit linking preserves existing permissions.
    if (managed) {
      const role = p.groups.includes(s.admin) ? 'membership_admin' : 'editor';
      const previous = space.permissions?.find((x: any) => x.user_id === userId);
      if (previous?.role !== role) saveRecord('space', { ...space, permissions: [...(space.permissions ?? []).filter((x: any) => x.user_id !== userId), { type: 'user_permission', user_id: userId, role, added_timestamp: previous?.added_timestamp ?? Date.now() }] });
      const root = getRecord<any>('user_root', userId)!;
      if (!root.space_views?.some((id: string) => getRecord<any>('space_view', id)?.space_id === s.spaceId)) {
        const viewId = newId(), defaults: string[] = space.default_team_ids ?? [];
        saveRecord('space_view', { id: viewId, space_id: s.spaceId, parent_id: userId, parent_table: 'user_root', alive: true, private_pages: [], bookmarked_pages: [], joined_teams: defaults, first_joined_space_time: Date.now(), settings: {} });
        saveRecord('user_root', { ...root, space_views: [...(root.space_views ?? []), viewId] });
        for (const id of defaults) {
          const team = getRecord<any>('team', id);
          if (team && !team.membership?.some((m: any) => m.user_id === userId)) saveRecord('team', { ...team, membership: [...(team.membership ?? []), { user_id: userId, role: 'member', added_time: Date.now() }] });
        }
      }
    }
    if (!existing) db.prepare('INSERT INTO lit_sso_identities(issuer,subject,user_id,managed,created_time) VALUES(?,?,?,?,?)').run(issuer, p.sub, userId, managed, Date.now());
    return userId;
  });
}
export function consumeFlow(id: string, state: string | undefined) {
  return tx(() => {
    const f = db.prepare('SELECT * FROM lit_sso_flows WHERE id=?').get(hash(id)) as any;
    db.prepare('DELETE FROM lit_sso_flows WHERE id=?').run(hash(id));
    if (!f || f.expires < Date.now() || !state || state !== f.state) return null;
    return f;
  });
}
export function registerSsoRoutes(app: Hono) {
  app.use('/api/auth/*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next(); });
  app.get('/api/auth/config', c => c.json({ enabled: !!settings(), provider: 'Authentik' }));
  app.get('/api/auth/status', c => {
    const uid = userForToken(parseCookies(c.req.header('cookie')).lit_session);
    if (!uid) return c.json({ error: 'Unauthorized' }, 401);
    const s = settings();
    return c.json({ enabled: !!s, linked: !!s && !!db.prepare('SELECT 1 FROM lit_sso_identities WHERE issuer=? AND user_id=?').get(s.issuer.href, uid) });
  });
  for (const action of ['login', 'link']) app.get('/api/auth/' + action, async c => {
    const s = settings();
    if (!s) return c.redirect('/login?sso=failed');
    if (new URL(c.req.url).origin !== s.origin) return c.redirect(s.origin + '/api/auth/' + action);
    if (c.req.header('sec-fetch-site') === 'cross-site' && action === 'link') return c.text('Start linking from Account settings', 403);
    const token = parseCookies(c.req.header('cookie')).lit_session, uid = userForToken(token);
    if (action === 'link' && !uid) return c.text('Sign in before connecting Authentik', 401);
    if (!hit('sso:start:' + (c.req.header('x-litpage-client-ip') ?? 'unknown'), 30, 60_000)) return c.text('Try again later', 429);
    try {
      const config = await configuration(s), state = oidc.randomState(), nonce = oidc.randomNonce(), verifier = oidc.randomPKCECodeVerifier(), cookie = oidc.randomState();
      const challenge = await oidc.calculatePKCECodeChallenge(verifier);
      tx(() => {
        db.prepare('DELETE FROM lit_sso_flows WHERE expires<?').run(Date.now());
        if ((db.prepare('SELECT count(*) AS n FROM lit_sso_flows').get() as any).n >= 1000) throw new SsoError('denied');
        db.prepare('INSERT INTO lit_sso_flows VALUES(?,?,?,?,?,?,?,?)').run(hash(cookie), state, nonce, verifier, Date.now() + TTL, action === 'link' ? uid : null, action === 'link' ? hash(token!) : null, safeReturn(c.req.query('returnTo')));
      });
      const url = oidc.buildAuthorizationUrl(config, { redirect_uri: s.origin + '/api/auth/callback', scope: 'openid profile email litpage', state, nonce, code_challenge: challenge, code_challenge_method: 'S256', ...(action === 'link' ? {prompt: 'login'} : {}) });
      c.header('Set-Cookie', `${COOKIE}=${cookie}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
      return c.redirect(url.href);
    } catch { return c.redirect('/login?sso=failed'); }
  });
  app.get('/api/auth/callback', async c => {
    const s = settings();
    c.header('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
    try {
      if (!s || new URL(c.req.url).origin !== s.origin) throw new SsoError('failed');
      const cookies = parseCookies(c.req.header('cookie')), cookie = cookies[COOKIE];
      if (!cookie || cookie.length > 200) throw new SsoError('failed');
      const f = consumeFlow(cookie, c.req.query('state'));
      if (!f) throw new SsoError('failed');
      if (f.user_id && (userForToken(cookies.lit_session) !== f.user_id || hash(cookies.lit_session ?? '') !== f.session_hash)) throw new SsoError('failed');
      const config = await configuration(s);
      const tokens = await oidc.authorizationCodeGrant(config, new URL(c.req.url), { pkceCodeVerifier: f.verifier, expectedState: f.state, expectedNonce: f.nonce, idTokenExpected: true });
      const claims = tokens.claims();
      if (!claims) throw new SsoError('failed');
      const info = await oidc.fetchUserInfo(config, tokens.access_token, claims.sub);
      if (f.user_id && (userForToken(cookies.lit_session) !== f.user_id || hash(cookies.lit_session ?? '') !== f.session_hash)) throw new SsoError('failed');
      const p = profile(info, s), uid = resolveIdentity(p, s, f.user_id ?? undefined);
      auditAccount('login', uid, {data: {method: 'authentik', linked: !!f.user_id}});
      c.header('Set-Cookie', sessionCookie(createSession(uid), true), { append: true });
      return c.redirect(f.user_id ? '/?sso=linked' : uid === s.ownerId && f.return_to === '/' ? s.ownerHome : safeReturn(f.return_to));
    } catch (e) {
      const key = e instanceof SsoError && ['denied', 'collision'].includes(e.message) ? e.message : 'failed';
      // Only a fixed code is exposed; provider tokens/profile/error details are never logged.
      return c.redirect('/login?sso=' + key);
    }
  });
}
