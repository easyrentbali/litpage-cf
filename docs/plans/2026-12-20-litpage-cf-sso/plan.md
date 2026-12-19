# Design

Use openid-client with Authentik authorization code + PKCE. Persist expiring one-use state and nonce in SQLite; bind explicit linking to initiating local session. Identity key is issuer + subject. New internal users join configured existing workspace as editors; IdP admins receive membership administration, without automatic private-page ownership. Exact admin123 subject is explicitly mapped only after ownership/identity inspection, as user authorized. Existing owner account and records retained. Use current secret APP_ENV_JSON; separate owned provider and strict canonical callback.

Alternative email-only auto-linking rejected because it proves no ownership of existing accounts. New workspace creation rejected because it would hide imported data. No custom cryptographic implementation.

Verified correction: Authentik user_uuid returns the UUID string; the separate hashed uid is not the subject. Pin UUID + subject to the existing owner. A guarded reconciliation of the exact initial provisioned rollout account revokes that account’s sessions and removes its workspace membership; no business records are copied or deleted. The preserved owner’s password and private-page hierarchy continue to work. Remaining old rollout account view/team membership is detached through the standard owner-only removeMember operation during cleanup.
