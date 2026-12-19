import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {beforeAll,beforeEach,describe,it,expect,vi} from 'vitest';
import {Hono} from 'hono';
process.env.NC_DATA_DIR=mkdtempSync(join(tmpdir(),'lit-sso-'));
const mock=vi.hoisted(()=>({claims:{sub:'subject'},info:{} as any,grant:vi.fn(),discovery:vi.fn()}));
vi.mock('openid-client',async importOriginal=>{
 const original=await importOriginal<typeof import('openid-client')>();
 return {...original,discovery:mock.discovery,enableNonRepudiationChecks:vi.fn(),buildAuthorizationUrl:()=>new URL('https://identity.example/authorize'),authorizationCodeGrant:mock.grant,fetchUserInfo:async()=>mock.info};
});
let sso:typeof import('../src/sso.ts'),db:typeof import('../src/db.ts'),seed:typeof import('../src/seed.ts'),auth:typeof import('../src/auth.ts');
const config={issuer:new URL('https://identity.example/application/o/litpage/'),spaceId:'space',admin:'Admins',ownerUuid:'owner-uuid',ownerSubject:'owner-sub',ownerId:'owner'};
const person=(sub='sub',email=sub+'@example.test')=>({sub,email,name:'Synthetic',groups:['internal']});
let app:Hono;
beforeAll(async()=>{db=await import('../src/db.ts');seed=await import('../src/seed.ts');auth=await import('../src/auth.ts');sso=await import('../src/sso.ts');app=new Hono();sso.registerSsoRoutes(app);});
beforeEach(()=>{
 db.db.exec('DELETE FROM lit_sso_flows; DELETE FROM lit_sso_identities; DELETE FROM records; DELETE FROM passwords; DELETE FROM sessions;');
 seed.createUser('owner','owner@example.test','Original owner');
 seed.saveRecord('space',{id:'space',alive:true,name:'Original',permissions:[{type:'user_permission',role:'owner',user_id:'owner'}],default_team_ids:[]});
 Object.assign(process.env,{NC_SSO_ISSUER:config.issuer.href,NC_SSO_CLIENT_ID:'litpage',NC_SSO_CLIENT_SECRET:'test-secret',NC_SSO_SPACE_ID:'space',NC_PUBLIC_URL:'https://litpage.example',NC_SSO_GROUP_CLAIM:'litpage_groups',NC_SSO_ALLOWED_GROUP:'internal'});
 mock.discovery.mockResolvedValue({});mock.grant.mockResolvedValue({claims:()=>mock.claims,access_token:'synthetic'});mock.info={...person('subject'),litpage_groups:['internal']};
});
const flow=(cookie='flow',state='state',expires=Date.now()+100000,user:string|null=null,token:string|null=null)=>db.db.prepare('INSERT INTO lit_sso_flows VALUES(?,?,?,?,?,?,?,?)').run(createHash('sha256').update(cookie).digest('hex'),state,'nonce','verifier',expires,user,token?createHash('sha256').update(token).digest('hex'):null,'/');
const callback=(cookie='flow',state='state',token='')=>app.request('https://litpage.example/api/auth/callback?code=code&state='+state,{headers:{cookie:'__Host-lit_sso='+cookie+'; lit_session='+token}});
describe('identity ownership and role isolation',()=>{
 it('maps only the explicitly pinned admin identity to the original owner and records',()=>{
  const before=db.getRecord('lit_user','owner');const p={...person('owner-sub'),uuid:'owner-uuid'};
  expect(sso.resolveIdentity(p,config)).toBe('owner');expect(sso.resolveIdentity(p,config)).toBe('owner');expect(db.getRecord('lit_user','owner')).toEqual(before);
  expect(sso.resolveIdentity({...person('other'),uuid:'owner-uuid'},config)).not.toBe('owner');
 });
 it('email matching never takes over the existing owner',()=>{
  expect(()=>sso.resolveIdentity(person('attacker','owner@example.test'),config)).toThrow('collision');
  expect(db.db.prepare('SELECT * FROM lit_sso_identities').all()).toHaveLength(0);
 });
 it('explicit linking preserves existing account identity and role',()=>{
  expect(sso.resolveIdentity(person('linked','different@example.test'),config,'owner')).toBe('owner');
  expect(db.getRecord<any>('space','space')!.permissions[0].role).toBe('owner');
 });
 it('cannot link one subject to two local accounts',()=>{
  seed.createUser('other','other@example.test');sso.resolveIdentity(person(),config,'owner');
  expect(()=>sso.resolveIdentity(person(),config,'other')).toThrow('denied');
 });
 it('provisions an editor in the existing workspace with empty private pages and no new workspace',()=>{
  const uid=sso.resolveIdentity(person(),config);expect(db.getRecord<any>('space','space')!.permissions.find((x:any)=>x.user_id===uid).role).toBe('editor');
  const root=db.getRecord<any>('user_root',uid)!;expect(db.getRecord<any>('space_view',root.space_views[0])!.private_pages).toEqual([]);
  expect(db.db.prepare("SELECT count(*) AS n FROM records WHERE tbl='space'").get()).toEqual({n:1});
 });
 it('syncs only provisioned roles, including removing IdP admin access',()=>{
  const p={...person(),groups:['Admins']},uid=sso.resolveIdentity(p,config);
  expect(db.getRecord<any>('space','space')!.permissions.find((x:any)=>x.user_id===uid).role).toBe('membership_admin');
  sso.resolveIdentity({...p,groups:[]},config);expect(db.getRecord<any>('space','space')!.permissions.find((x:any)=>x.user_id===uid).role).toBe('editor');
 });
 it('fails atomically when a second subject tries linking to the same local account',()=>{
  sso.resolveIdentity(person('a'),config,'owner');expect(()=>sso.resolveIdentity(person('b'),config,'owner')).toThrow();
  expect(db.db.prepare('SELECT * FROM lit_sso_identities').all()).toHaveLength(1);
 });
 it('fails closed if the pinned destination is not an existing owner',()=>{
  expect(()=>sso.resolveIdentity({...person('owner-sub'),uuid:'owner-uuid'},{...config,ownerId:'missing'})).toThrow('denied');
 });
});
describe('OIDC flow boundaries',()=>{
 it.each(['https://evil.example','//evil.example','/\\evil','/api/auth/login','/\nfoo'])('rejects unsafe return path %j',value=>expect(sso.safeReturn(value)).toBe('/'));
 it('allows ordinary relative application navigation',()=>expect(sso.safeReturn('/docs/page?q=x')).toBe('/docs/page?q=x'));
 it('requires internal claim and a valid subject; email is contact metadata, never ownership proof',()=>{
  expect(()=>sso.profile({sub:'a',email:'a@example.test',litpage_groups:[]},{groupClaim:'litpage_groups',allowed:'internal'})).toThrow('denied');
  expect(()=>sso.profile({email:'a@example.test',litpage_groups:['internal']},{groupClaim:'litpage_groups',allowed:'internal'})).toThrow('denied');
 });
 it('consumes a flow once, rejecting replay and expired/wrong-state flows',()=>{
  flow();expect(sso.consumeFlow('flow','state')).not.toBeNull();expect(sso.consumeFlow('flow','state')).toBeNull();
  flow('expired','state',Date.now()-1);expect(sso.consumeFlow('expired','state')).toBeNull();
  flow();expect(sso.consumeFlow('flow','wrong')).toBeNull();expect(sso.consumeFlow('flow','state')).toBeNull();
 });
 it('rejects unauthenticated linking and does not exchange missing cookies',async()=>{
  expect((await app.request('https://litpage.example/api/auth/link')).status).toBe(401);
  const before=mock.grant.mock.calls.length;expect((await callback('missing')).headers.get('location')).toBe('/login?sso=failed');expect(mock.grant.mock.calls.length).toBe(before);
 });
 it('passes nonce/state/PKCE and requires ID token via standard library',async()=>{
  flow();const res=await callback();expect(res.headers.get('location')).toBe('/');
  expect(mock.grant).toHaveBeenLastCalledWith(expect.anything(),expect.any(URL),{pkceCodeVerifier:'verifier',expectedState:'state',expectedNonce:'nonce',idTokenExpected:true});
  expect(res.headers.get('set-cookie')).toContain('HttpOnly');expect(res.headers.get('set-cookie')).toContain('Secure');
  expect((await callback()).headers.get('location')).toBe('/login?sso=failed');
 });
 it('requires the exact live initiating session for account linking',async()=>{
  const token=auth.createSession('owner'),other=auth.createSession('owner');flow('flow','state',Date.now()+10000,'owner',token);
  expect((await callback('flow','state',other)).headers.get('location')).toBe('/login?sso=failed');
  flow('flow','state',Date.now()+10000,'owner',token);auth.destroySession(token);expect((await callback('flow','state',token)).headers.get('location')).toBe('/login?sso=failed');
 });
 it('does not create a session when the OIDC library rejects the response',async()=>{
  flow();mock.grant.mockRejectedValueOnce(new Error('Invalid token'));expect((await callback()).headers.get('location')).toBe('/login?sso=failed');
  expect(db.db.prepare('SELECT * FROM sessions').all()).toHaveLength(0);
 });
 it('native password authentication remains valid after explicit SSO linking',()=>{
  auth.setPassword('owner','Synthetic secure password');sso.resolveIdentity(person(),config,'owner');expect(auth.checkPassword('owner','Synthetic secure password')).toBe(true);
 });
});

describe('SSO route controls',()=>{
 it('public config exposes only provider availability and status requires a session',async()=>{
  expect(await (await app.request('https://litpage.example/api/auth/config')).json()).toEqual({enabled:true,provider:'Authentik'});
  expect((await app.request('https://litpage.example/api/auth/status')).status).toBe(401);
  const token=auth.createSession('owner');
  expect(await (await app.request('https://litpage.example/api/auth/status',{headers:{cookie:'lit_session='+token}})).json()).toEqual({enabled:true,linked:false});
  sso.resolveIdentity(person(),config,'owner');
  expect(await (await app.request('https://litpage.example/api/auth/status',{headers:{cookie:'lit_session='+token}})).json()).toEqual({enabled:true,linked:true});
 });
 it('pins canonical login origin and blocks cross-site account linking',async()=>{
  expect((await app.request('https://other.example/api/auth/login')).headers.get('location')).toBe('https://litpage.example/api/auth/login');
  expect((await app.request('https://litpage.example/api/auth/link',{headers:{'sec-fetch-site':'cross-site'}})).status).toBe(403);
 });
 it('starts an expiring PKCE flow and issues a host-only cookie',async()=>{
  const res=await app.request('https://litpage.example/api/auth/login?returnTo=//evil.example',{headers:{'x-litpage-client-ip':'start'}});
  expect(res.headers.get('location')).toBe('https://identity.example/authorize');expect(res.headers.get('set-cookie')).toContain('__Host-lit_sso=');
  const f=db.db.prepare('SELECT * FROM lit_sso_flows').get()as any;expect(f.verifier.length).toBeGreaterThan(30);expect(f.return_to).toBe('/');expect(f.user_id).toBeNull();
 });
 it('starts and completes explicit linking to the initiating account',async()=>{
  const token=auth.createSession('owner');
  const res=await app.request('https://litpage.example/api/auth/link',{headers:{cookie:'lit_session='+token,'sec-fetch-site':'same-origin','x-litpage-client-ip':'link'}});
  const ck=res.headers.get('set-cookie')!.split(';')[0].split('=')[1],f=db.db.prepare('SELECT * FROM lit_sso_flows').get()as any;
  expect(f.user_id).toBe('owner');expect((await callback(ck,f.state,token)).headers.get('location')).toBe('/?sso=linked');
 });
 it('disabled configuration keeps password login available and refuses SSO',async()=>{
  delete process.env.NC_SSO_CLIENT_SECRET;
  expect(await(await app.request('https://litpage.example/api/auth/config')).json()).toEqual({enabled:false,provider:'Authentik'});
  expect((await app.request('https://litpage.example/api/auth/login')).headers.get('location')).toBe('/login?sso=failed');
 });
 it('never returns provider errors, secrets or tokens on a failed start',async()=>{
  process.env.NC_SSO_CLIENT_SECRET='different-secret';mock.discovery.mockRejectedValueOnce(new Error('sensitive-provider-detail'));
  const r=await app.request('https://litpage.example/api/auth/login',{headers:{'x-litpage-client-ip':'fail-start'}});expect(r.headers.get('location')).toBe('/login?sso=failed');expect(await r.text()).not.toContain('sensitive-provider-detail');
 });
 it('rejects callbacks with a different origin or without an ID token',async()=>{
  expect((await app.request('https://other.example/api/auth/callback')).headers.get('location')).toBe('/login?sso=failed');
  flow();mock.grant.mockResolvedValueOnce({claims:()=>undefined,access_token:'a'});expect((await callback()).headers.get('location')).toBe('/login?sso=failed');
 });
 it('returns an owner to the configured original EasyRent page',async()=>{
  Object.assign(process.env,{NC_SSO_OWNER_UUID:'owner-uuid',NC_SSO_OWNER_SUBJECT:'subject',NC_SSO_OWNER_USER_ID:'owner',NC_SSO_OWNER_HOME:'/docs/easyrent'});
  mock.info={...person('subject'),litpage_groups:['internal'],litpage_user_uuid:'owner-uuid'};flow();expect((await callback()).headers.get('location')).toBe('/docs/easyrent');
  for(const k of ['NC_SSO_OWNER_UUID','NC_SSO_OWNER_SUBJECT','NC_SSO_OWNER_USER_ID','NC_SSO_OWNER_HOME'])delete process.env[k];
 });
});

it('restricts identity network endpoints, redirects and response sizes',async()=>{
 const originalFetch=globalThis.fetch;
 process.env.NC_SSO_CLIENT_SECRET='guard-test';
 const oidc=await import('openid-client');
 mock.discovery.mockImplementationOnce(async(_issuer,_id,_meta,_auth,options)=>{
  const f=options[oidc.customFetch];
  await expect(f(new URL('https://evil.example/'),{})).rejects.toThrow('Unexpected identity endpoint');
  globalThis.fetch=vi.fn().mockResolvedValue(new Response('',{status:302,headers:{location:'https://evil.example/'}}));
  await expect(f(new URL('https://identity.example/token'),{})).rejects.toThrow('redirected');
  globalThis.fetch=vi.fn().mockResolvedValue(new Response(new Uint8Array(1024*1024+1)));
  await expect(f(new URL('https://identity.example/token'),{})).rejects.toThrow('too large');
  globalThis.fetch=vi.fn().mockResolvedValue(new Response('{"ok":true}',{headers:{'content-type':'application/json'}}));
  expect(await(await f(new URL('https://identity.example/token'),{})).json()).toEqual({ok:true});
  globalThis.fetch=vi.fn().mockResolvedValue(new Response(null,{status:200}));
  expect(await(await f(new URL('https://identity.example/token'),{})).text()).toBe('');
  return {};
 });
 try{expect((await app.request('https://litpage.example/api/auth/login',{headers:{'x-litpage-client-ip':'guard'}})).headers.get('location')).toBe('https://identity.example/authorize');}
 finally{globalThis.fetch=originalFetch;}
});
it('denies missing/deleted workspace and repairs default-team membership for a new internal account',()=>{
 expect(()=>sso.resolveIdentity(person(),{...config,spaceId:'missing'})).toThrow('denied');
 const space=db.getRecord<any>('space','space')!;seed.saveRecord('space',{...space,default_team_ids:['team']});seed.saveRecord('team',{id:'team',membership:[]});
 const uid=sso.resolveIdentity(person(),config);expect(db.getRecord<any>('team','team')!.membership[0].user_id).toBe(uid);
});

it('reconciles only an explicitly pinned newly provisioned rollout account to the existing owner',()=>{
 const p={...person('owner-sub'),uuid:'owner-uuid'};
 const previous=sso.resolveIdentity(p,{...config,ownerSubject:'wrong'});
 expect(()=>sso.resolveIdentity(p,config)).toThrow('denied');
 expect(sso.resolveIdentity(p,{...config,ownerPreviousUserId:previous})).toBe('owner');
 expect(db.getRecord('lit_user',previous)).toBeTruthy();
});

it('a deleted local account cannot regain a session through its old SSO link',()=>{
 const p=person();const uid=sso.resolveIdentity(p,config);const user=db.getRecord<any>('lit_user',uid)!;seed.saveRecord('lit_user',{...user,email:'',deleted_time:Date.now()});expect(()=>sso.resolveIdentity(p,config)).toThrow('denied');
});
