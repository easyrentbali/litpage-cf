# Litpage CF Authentik SSO

Updated 2026-12-20T00:48:35.866747+08:00 (Asia/Makassar). Agent `/root`; Codex thread and Paseo agent identifiers unavailable in this runtime. Standalone Git checkout `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf`; target `origin/main`, https://github.com/easyrentbali/litpage-cf. No JJ applies. Starting source `7d597415f8cddd1fff2c5f2c149196d700682194`. Parent checkout and original Litpage service were not deployed or modified.

Permanent app: **https://litpage-cf.intra.easyrentbali.com**. Login → SSO → Continue with ERP staff credentials → existing `admin123` credentials opens the original **EASYRENT 💼** database. The existing native password login also works.

Accepted runtime source `ea3ef4de1cbb901b84ebab2a34eace5350bcce82`; Worker version `0505dbfa-f696-4620-aeb9-860cc1610799`; release 0.2.2. Workers + SQLite Durable Object + private R2, no containers. Cloudflare account `0369cdefda56cab0966bfe7cccb10bdd`; Worker `litpage-cf`, binding INSTALLATION/class LitpageInstallation and UPLOADS/bucket litpage-cf-private preserved. Both APP_ENV_JSON and CONTROL_TOKEN verified secret_text. Domain routing unchanged; unrelated domains preserved. The permanent host is the approved provider-equivalent acceptance endpoint. The workers.dev host is mutable, not an immutable Preview. Later test/evidence commits do not change deployed application bytes.

## Identity and data

Separate Authentik `litpage-cf` provider/application uses the existing default authentication flow (native identity or ERP staff alternative), strict callback and an active-internal-only policy. OpenID Client 6.9.1 performs authorization-code, PKCE, nonce/state, issuer/audience and asymmetric signature checks. Flows persist once, expire after ten minutes and have host-only secure HttpOnly cookies. Existing-account linking requires the same live initiating native session; email alone never links accounts. Default provider email_verified is false, so email is contact metadata only.

The user explicitly authorized admin123 access to original data. Its UUID-format subject and separate UUID claim pin to the existing Easy Rent owner. Initial use of Authentik's different hashed UID field opened an empty provisioned account; corrected with exact guarded reconciliation, its sessions revoked and workspace/team access detached. Its empty profile remains for audit; no customer/business records were deleted. The original owner, private sidebar roots, both import roots and EASYRENT collection identity remain. SSO lands directly on the existing suitcase database, whose All records tab rendered. An original 22,722-byte private attachment hash matches the source snapshot; anonymous file access returns 404. Original migration reconciliation remains 42,350 records and 1,202 files; this SSO run did not rehash every attachment or claim new whole-upstream/Notion parity. No synchronization to local Litpage is implied.

New internal SSO users join the existing workspace as editors. Authentik Admins receive membership administration. Neither inherits the owner's private pages/files. Existing linked roles/ownership remain unchanged; IdP role updates apply to SSO-provisioned users at sign-in. Existing native sessions retain their normal expiry after IdP logout/deactivation; immediate global session revocation is not implemented.

## Verification and cleanup

49 focused/native tests pass, including collisions, wrong state, expiry/replay, callback failures, linking-session proof, deleted accounts, native passwords and explicit owner reconciliation. SSO coverage: 100% lines, 88.73% branches. Seventeen frontend tests pass; workspace/Worker types and web/native bundles pass; production dependency audit reports zero vulnerabilities. Existing UI components/styles preserved; manual design detector returned no findings. No local app server was started. Parent skip-auth check passed; parent repository-layout check still reports unrelated pre-existing retired paths, with no owned Litpage paths.

Real admin123 ERP SSO, native recovery and the four-case TesterArmy run `01a28f31-53a1-7372-a7ae-7cfd7c556334` passed on the exact runtime. Member administration request returns 403; member/admin cannot read original owner-private records/files; external/service actual sign-in denied; disabled policy API denies. An earlier four-case run timed out waiting for Authentik's heading before shadow controls hydrated; the helper now waits for actual controls and permits one precredential reload. It passed afterward without changing shared flows.

Two owned synthetic local profiles were anonymized with their own normal account deletion, preserving the existing workspace; five synthetic Authentik users removed. Eight named browser sessions closed and zero owned survivors verified. Ordinary audit/session metadata and anonymized account/link records remain. All private receipts/secrets stay under ~/.local/state/litpage-cf and are excluded from Git.

## Evidence

- [Owner data acceptance](../../cloudflare/evidence/sso-admin-acceptance.json) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/sso-admin-acceptance.json`.
- [Hosted SSO and recovery](../../cloudflare/evidence/sso-hosted-acceptance.json) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/sso-hosted-acceptance.json`.
- [Provider identity](../../cloudflare/evidence/sso-provider-readback.json) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/sso-provider-readback.json`.
- [Local checks](../../cloudflare/evidence/sso-local-verification.json) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/sso-local-verification.json`.
- [Cleanup](../../cloudflare/evidence/sso-cleanup.json) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/sso-cleanup.json`.

Application source commits f5ab5427734144a30d2250d69d42dd6afa3429e0, b7cd9924aa7529a37124041e259fd000731c3c63, 2a3f3a01661eb4f5d8302462052400a203d8199c and ea3ef4de1cbb901b84ebab2a34eace5350bcce82 were pushed without force and remote SHAs read back. Final evidence publication receipt will be added after verification. Recovery is forward deployment with the same existing bindings/instance and preserved secrets; do not rerun migration or overwrite native edits with initial-source.db. The original local service and initial migration recovery material remain available.
