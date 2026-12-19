# Tasks

- T01 / CF-01: Create official fork, disable Actions, fast-forward maintained history; source provenance and publication.
- T02 / CF-02,03,04,05: Native SQL and transaction adapter, durable file staging/R2, WebSocket transport and alarms. Inspect dynamic callers and test failure/restart behavior.
- T03 / CF-06: Snapshot local SQLite and complete file inventory; private upload and resumable import; source/target table and file hash reconciliation.
- T04 / CF-07,08: Native types/build/tests/audit and authenticated hosted workflows; measure page load; verify provider resources and requested domain.
- T05 / CF-09: Cleanup synthetic fixtures/owned browsers, scoped commits/push/readback and handoff, update execution tracker.

Analysis: all nine requirements map to tasks; no dependency cycle. Main risks are cross-module global initialization, FTS tokenizer availability, synchronous file producers, alarm external side effects and live-source drift. Test those explicitly. Native SQL installation is one consistency domain, not a scalable per-workspace redesign. Inventory completeness remains pending until source surface audit.
