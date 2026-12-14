# Migration boundary

Place future reviewed, numbered SQL migrations here. No migration runner applies files automatically.

Existing drafts remain untouched at `src/database/migrations/`. Do not copy or execute those drafts: they contain invalid SQL and a nonconforming seed insert. The live database has `identity.users`, but the repository has no migration ledger to establish which SQL was applied.

Before the next schema change: inspect the deployed schema read-only, reconcile it with reviewed SQL, agree on a baseline and checksum ledger, then add a migration runner with a database advisory lock and transactional application. Run migrations as a separate deployment step with a migration role. Never replay drafts, run destructive synchronization, or use application startup to modify schema.
