# Progress

2026-12-20: Restored source and named plan; clean baseline except owned plan. Implementation and provider changes not started. One oversized skill read blocked by Context Mode; used bounded read instead.

Separate provider/policy configured; policy test passes member/admin and denies external/service/disabled. Source passes 47 focused/native tests, 100% SSO lines and 88.94% branches; whole-workspace and native Worker typechecks and builds passed. Production dependency audit has zero vulnerabilities. No local server started. Admin mapping includes pinned UUID + user_uuid-mode subject and original owner; default landing is original suitcase database.

Hosted admin123 ERP authentication succeeded, but initial pin used hashed UID rather than actual UUID-format OIDC subject. Reopened admin acceptance; correcting secret and reconciling only exact newly provisioned rollout account. Original data unchanged.

Final runtime ea3ef4de1cbb901b84ebab2a34eace5350bcce82 / 0505dbfa-f696-4620-aeb9-860cc1610799: real admin123 ERP SSO maps original owner and lands on existing EASYRENT suitcase database. All records renders; original 22722-byte attachment SHA256 matches initial snapshot; anonymous file access 404. Account Settings shows Authentik Connected. Owner browser closed; serial TesterArmy role checks running.

First serial synthetic run timed out on Authentik heading readiness before submitting any synthetic password. Updated helper to poll the rendered username/password controls and reload once before admitting credentials. No identity operation was replayed. Admin owner test remains passed on exact final runtime.

2026-12-20T00:48:35.866747+08:00: Four-role TesterArmy run 01a28f31-53a1-7372-a7ae-7cfd7c556334 passed in 64.36 seconds. Member/editor and IdP admin/membership-admin roles verified; both denied owner-private original records/files; external/service actual policy denial; disabled tested via policy API. Existing native password login passes; exact initial rollout account detached using normal owner removeMember. Two synthetic local profiles anonymized via their own deleteAccount, no workspace deleted; five synthetic IdP users removed. Eight named browsers have zero owned survivors. Parent layout check retains unrelated retired-path failures; skip-auth passed. Publication pending.

2026-12-20T00:49:43.235596+08:00: Evidence commit 3a93a0b869d02d95ee14f55052ac00d7c57efc03 pushed without force to origin/main and remote SHA matched. All six SSO requirements verified with stated coverage limits. Final receipt does not alter deployed app bytes.
