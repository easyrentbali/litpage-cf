# Active Litpage CF learnings

## LRN-20261219-CF-01 — Native runtime boundaries (verified)
Use an application-owned SQL prefix; Cloudflare reserves `_cf_`. Resolve upstream RPC filesystem discovery at build time, retaining sorted order and all 39 modules. Evidence: cloudflare/module-inventory.json and cloudflare/evidence/hosted-acceptance.json. No full optional-integration parity claim.

## LRN-20261219-CF-02 — Fixture provenance (verified)
Upstream collection/view creation omits created_time. Validate their exact creation transaction, creator and parent allowlist rather than requiring a fabricated timestamp. The permanent-host cleanup removed only 9 owned records and 6 owned files. Evidence: cloudflare/evidence/cleanup-and-health.json; runtime fixtureCreationMatches tests.

## LRN-20261219-CF-03 — Publication and readers (verified)
Acknowledged file chunks remain durable until R2 checksum/readback succeeds. Reconcile a lost response before retrying; reader leases prevent concurrent cleanup from truncating a pending download. Evidence: native-focused failure tests and hosted restart with one pending file.
