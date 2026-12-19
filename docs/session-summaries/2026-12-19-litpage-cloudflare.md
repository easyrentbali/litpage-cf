# Native Cloudflare Litpage deployment

Updated 2026-12-19T23:48:42.670298+08:00 (Asia/Makassar). Codex thread `01a28eb9-e0f6-7d52-b6fa-ee48939960aa`; Paseo agent `0e17f822-a5ad-499f-81ed-fd430a2559a4`; agent `/root`. No JJ applies: explicitly requested standalone Git repository, branch `main`.

Permanent application: **https://litpage-cf.intra.easyrentbali.com**. Existing Litpage login is preserved. The core app and data run on Cloudflare without containers or a trial deadline. AI continues to depend on the existing configured provider. Usage is metered under the existing account; no new subscription was purchased.

## Ownership and immutable sources

Official fork https://github.com/easyrentbali/litpage-cf has GitHub parent litmers-dev/litpage. Official base `e4b70e01a70f1625a84e8ea7557aa66d2ef007bf`; maintained Easy Rent changes through `3c51264693eec2fca59a6d2a56915185594c911a` retain history and MIT attribution. GitHub Actions remain disabled/manual.

Actual folder `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf`; target `origin/main`, non-force source push verified. Starting parent folder `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus`, branch `admiring-walrus`, source `f1d0939a25cd47c404edc29395a98ea76313f68a`, remains unchanged apart from the owned planning ledger. All app changes and evidence belong to the dedicated fork.

Accepted deployed Git source `df703875bb43cec196c37852bd24199ee6fde2d0`; Worker version `ada3ffea-2a8d-4c58-a3fc-8500a48d0ba6`; deployment release 0.1.7. Temporary verification host https://litpage-cf.vonzbern.workers.dev is mutable and is not an immutable Preview. The permanent provider endpoint above has fresh authenticated exact-source acceptance. This handoff/evidence change does not alter app bytes, so no additional Preview applies.

## Data and storage

A consistent read-only online backup at snapshot SHA256 `fd29d8a14145ab3622c70dab5c1d2c2dc6b3063e2a05afccf115640ac4d05ebf` supplied 53 logical tables,161,364 rows,42,350 records and1,202 referenced files totaling 705,310,589 bytes. Every table batch and every remote file byte hash reconciled independently. SQLite FTS shadow tables were reconstructed rather than copied as app tables. At final source readback, all business tables and all 1,202 local file hashes still match; only ordinary scheduled_jobs timestamps advanced.

Canonical saves use the installation's SQLite Durable Object; private R2 serves files. New file bytes stage durably, with exact-operation checksum readback and reader leases, before cleanup. No synchronous D1 mirror is involved. All 39 upstream RPC modules are bundled in original order. Managed file links are made relative at response time; stored source records and original uploaded bytes are preserved. Native WebSockets retain permission filtering and use hibernation. Persisted scheduler jobs run on alarms with recovery leases.

The local source remains running at https://litpage-trial.easyrentbali.com on unchanged image `sha256:54c9d834d8adf014ba15ea52864b05ee93a72e79548f11096864cfacf426d549`; final HTTP 200 and running-state readback passed. No source service restart, customer write, DNS replacement or data deletion occurred. Copies are independent after the stated snapshot; future edits do not synchronize.

## Acceptance and cleanup

TesterArmy `01a28ef6-e201-7a81-adbc-3730e3b59319` passed 14 cases on the permanent domain: existing password login, original record/file access and private denial, document edits/reload, status editing, Table/List/Board, full-text search, side preview, WebSocket presence, restart with 1 pending file,2 MiB file hash, private export, synthetic-only English AI and anonymous maintenance denial. A synthetic page became visible in445ms in one automation sample, including runner overhead; this is not cold-start or p95 evidence.

Broad server suite 562 cases and frontend 17 cases passed; root and Worker types, both production builds, Python compile and diff checks passed. Final focused native suite 16 cases plus 2 job-lease cases pass. Adapter coverage 96.19% lines / 91.11% branches covers runtime.ts/sqlite.ts only; whole-app/Worker coverage is not claimed. Production dependency audit reports 0 vulnerabilities after inherited advisory fixes. Parent repository layout retains 191 pre-existing findings and 0 owned findings; skip-auth passes.

Cleanup verified the exact creation transaction, creator, lineage and file allowlist: 9 synthetic records and 6 test files removed; no pending file publications/deletions/chunks. Normal session/audit/visit history remains. All named task browsers have zero owned survivors; unrelated browsers/processes were preserved. No local application server was started.

## Recovery and limits

Private state and source snapshot remain at `/home/it03/.local/state/litpage-cf/` (never committed). Source SQLite, files and original import-operation checkpoints remain on the original volume. Native migration parts and immutable originals remain in the dedicated private R2 bucket. Keep this recovery material; no workspace/storage cleanup is authorized by completion. For uncertain operations, inspect the exact identity/readback before further admission. Import seals after activation; do not overwrite acknowledged native edits with an older source copy. Further restore/migration work must use a reviewed destination and preserve the current instance.

Native in-memory import/AI/export processing is bounded to 32 MiB per attachment and 40 MiB per request; larger existing originals remain stream-downloadable. Optional SMTP, speech, external integrations, legacy Docker-based import/repair execution, passkey re-enrollment for the new hostname, and complete upstream/Notion parity are unqualified. No mobile acceptance is claimed. Original Notion export membership/filter limitations are preserved, not repaired by migration.

## Reviewable evidence

- [Hosted acceptance](../../cloudflare/evidence/hosted-acceptance.json) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/hosted-acceptance.json`.
- [Data reconciliation](../../cloudflare/evidence/data-reconciliation.json) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/data-reconciliation.json`.
- [Provider readback](../../cloudflare/evidence/provider-readback.json) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/provider-readback.json`.
- [Local verification](../../cloudflare/evidence/local-verification.json) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/local-verification.json`.
- [Cleanup and health](../../cloudflare/evidence/cleanup-and-health.json) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/cleanup-and-health.json`.
- [Sanitized synthetic page screenshot](../../cloudflare/evidence/native-acceptance.png) — full_path: `/home/it03/.paseo/worktrees/1b5kynja/admiring-walrus/tmp/litpage-cf/cloudflare/evidence/native-acceptance.png`.

Publication receipt is recorded in cloudflare/evidence/publication.json after remote SHA verification. Live runtime source IDs remain distinct from later evidence/documentation commits.

Evidence publication `7c2e7a1564e84642506959704b0504e9250e1233` was pushed without force to `origin/main`; remote SHA readback matched. Accepted runtime remains `df703875bb43cec196c37852bd24199ee6fde2d0` / `ada3ffea-2a8d-4c58-a3fc-8500a48d0ba6`. This final receipt changes no app bytes.
