# 0.2.2 — 2026-12-20

- Reject deleted local profiles on subsequent SSO sign-in. Add reusable serial hosted identity-policy and data-isolation checks.

# 0.2.1 — 2026-12-20

- Pin the actual UUID-format OIDC subject and reconcile only the recorded rollout account to the original owner.

# 0.2.0 — 2026-12-20

- Add Authentik OIDC SSO with standard token validation, PKCE, expiring single-use flows, and explicit existing-account linking.
- Preserve native login and existing data; pin the authorized admin123 identity to the original Easy Rent owner account.
- Provision internal users in the existing workspace with separate member/admin roles.

# Native deployment changelog

## 0.1.0 — 2026-12-19

- Create official-derived native Workers fork retaining Easy Rent layout, palette and import/recovery changes.
- Adapt SQLite prepared statements/transactions, private R2 storage with durable file staging, hibernating WebSockets and alarm scheduling.
- Add checkpointed import and exact database/file reconciliation controls; source service preserved.
- Native file processing is bounded; oversized existing files remain stream-downloadable.

## 0.1.1 — 2026-12-19

- Patch inherited Hono, Node adapter, ws and sanitizer advisories; production audit clean.
- Add resumable snapshot/import scripts, independent table and streamed attachment reconciliation, native scheduler lease tests and 95.58% line coverage for storage adapters.
- Revalidate sessions on live-update sends as well as incoming events.

## 0.1.2 — 2026-12-19

- Use application-owned `_litpage_cf_` SQL names; Cloudflare reserves `_cf_` for its internal storage. No source data replay or schema replacement.

## 0.1.3 — 2026-12-19

- Resolve all 39 upstream RPC modules at build time, preserving sorted load order and recording hashes. Workers no longer depends on discovering source files in a runtime filesystem.

## 0.1.4 — 2026-12-19

- Serve migrated managed-file links from the new host while keeping source records byte-identical. Preserve unrelated external links and private file authorization.
- Quiet expected duplicate-column guards while retaining unexpected native schema diagnostics.

## 0.1.5 — 2026-12-19

- Protect staged downloads from concurrent publication cleanup using durable reader leases. Add a concurrency regression.
- Register the requested dedicated domain and enable native persisted job alarms. Add reusable authenticated hosted/TesterArmy cases and guarded synthetic fixture cleanup.

## 0.1.6 — 2026-12-19

- Reconcile uncertain R2 publications by exact checksum/byte readback before further admission; fail closed on occupied mismatched keys. Preserve older pending files across the metadata upgrade.

## 0.1.7 — 2026-12-19

- Verify timestamp-free collection/view fixture ownership using the exact creation transaction, matching upstream metadata semantics. Retain strict creator, lineage, operation and file allowlists; cancel only owned export-expiry jobs during cleanup.
