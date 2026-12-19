# Design

Use existing Vite SPA as static assets and Hono API in Workers. One durable SQLite object represents the imported Litpage installation's existing cross-workspace SQL consistency domain; splitting SQL across spaces would break current cross-space/account transactions. Static assets and slow external operations do not enter a global queue. Use request-local native SQL binding and synchronous storage transactions, preserving existing authorization and SQL schema. Future sharding needs an explicit data-model change.

Files move to private R2 preserving ids. Synchronous native file producers stage bounded chunks in durable SQL; alarms publish them to R2. Async file consumers read pending SQL or R2 after existing authorization. No process-local filesystem is authoritative. Scheduled jobs retain SQL state and execute on alarms. WebSockets reuse existing permission filtering through a Workers transport, closing on object restarts and resyncing by persisted LSN.

Snapshot uses read-only online SQLite backup and a file digest inventory. Import is authenticated, checkpointed and bounded; schema/rows sourced only from the trusted snapshot and integrity verified before activation. No live source writes other than ordinary test login/session use. The source service remains available. Data continues independently after snapshot; drift must be measured and disclosed.

Alternative rejected: synchronous D1/R2 journaling per save (Flowplan latency lesson); containers (explicit user exclusion); rebuilding domain logic (unnecessary regressions). D1 replica is optional and omitted initially: DO SQLite is durable authoritative storage and independent snapshots back it up.
