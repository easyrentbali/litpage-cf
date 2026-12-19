# Findings

- Official upstream litmers-dev/litpage; maintained fork easyrentbali/litpage at 3c51264693eec2fca59a6d2a56915185594c911a. Native app Hono/Node SQLite, Vite/React, ws, filesystem files, persisted job scheduler.
- GitHub default credentials invalid; existing scoped registry-publisher credential authenticates provider API. No credential/global config changed.
- Official fork created and GitHub confirmed parent litmers-dev/litpage.
- No Cloudflare provider MCP exposed; use installed official CLI/API with existing account credentials. No ripwire executable in current PATH; use bounded direct source and native AST fallback.

- Live read-only inventory: 42,350 records; 1,202 file rows totaling 705,310,589 bytes; largest file 218,231,373 bytes. SQLite ~181.7 MiB, 59 tables. Existing scheduled jobs include digests and retention; preserve them in clone but suppress external effects until explicit activation.
- Isolated initial online SQLite backup captured privately; source app untouched. Native dependencies installed locked pnpm 10.32.1 (219 packages), no source runtime copied.

- c00696d48fe0a1c64a322e9b40e475d2082113f9 published to litpage-cf/main and native Workers version 7712df9e-c2a6-400d-8e8d-5b2d1a98a019 deployed at https://litpage-cf.vonzbern.workers.dev; import not active. All 550 server and17 web tests pass; web/server/Worker types and SPA/worker builds pass.
- Native control import accepted the complete source schema including trigram FTS5. Default urllib UA was rejected by Cloudflare1010; use named migration UA without changing WAF/security settings.
- Audit found inherited Hono/ws/DOMPurify advisories; patching owning dependencies and safe transitive overrides before final acceptance.

- Hosted initialization stack identified `_cf_` table prefix as platform-reserved; all new app-owned native storage uses `_litpage_cf_`. Initial startup failure happened before application imports, leaving all reconciled source records unchanged. Forward correction only, no data replay.

Final inventory correction: 39 upstream RPC modules, as listed and hashed in cloudflare/module-inventory.json. Core runtime is independent of the source Litpage service; AI retains the configured external-provider dependency.
