# Native Cloudflare Litpage

User authorizes official upstream fork `easyrentbali/litpage-cf`, our maintained fork modifications, native container-free Cloudflare deployment at `litpage-cf.intra.easyrentbali.com`, and matching current local Litpage data. Existing host stays available; copies are independent after snapshot.

- CF-01: Preserve official MIT history and all maintained app changes; Actions manual/disabled.
- CF-02: Preserve synchronous prepared SQL and atomic business transactions on durable SQLite. No network mirror in save path; no global request queue across external I/O.
- CF-03: Preserve file identifiers, bytes and access policies in private R2. Newly saved files remain durable before acknowledgment; interrupted R2 publication recovers.
- CF-04: Preserve session validation, origin checks, per-record permissions, presence and live updates on native WebSockets.
- CF-05: Run persisted jobs using alarms; retries survive object restarts. Preserve SMTP/provider settings; never send live test mail.
- CF-06: Capture source DB consistently with SQLite backup; copy and hash files and reconcile all application tables. Record snapshot boundary and later drift; never silently overwrite destination edits.
- CF-07: Existing tests plus platform regressions, build/types/audit; authenticated hosted document/database edit/save/reload, private-file denial, search, live update, AI synthetic prompt and restart readback. No private content to AI; no local servers.
- CF-08: Verify existing Cloudflare account, allocate only dedicated Litpage resources, preserve other routes, attach requested domain after hosted acceptance. Bound initial service use below $2; request approval if estimate exceeds it.
- CF-09: Scoped commits, non-force publication, sanitized exact-source evidence, recovery procedure and one handoff. Never commit credentials, database, imported content or browser profiles.

Success: all applicable requirements have exact-source evidence; core data hashes reconcile at a stated snapshot. No full upstream feature parity claim from sampled tests; explicitly inventory remaining unsupported features.
