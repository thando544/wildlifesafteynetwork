# 007 — Migration strategy

Milestone 001 · **Proposed** · 2026-12-17

Design only. No database was accessed, no SQL was executed, and no migration, runner, ledger, backup or role was created. All ADRs remain **Proposed**. [D21](../decisions/README.md#d21--database-privilege-separation) accepts privilege separation, not an implementation or permission to deploy.

## Target and starting state

The user reports an empty `wsn_dev` on native macOS Apple Silicon, PostgreSQL 17.12, owned by `wsn_owner`, with `wsn_app` as a restricted login. Emptiness, ownership, effective privileges and PostGIS availability/installation are unverified. The reported untracked `user.sql` draft describes `wsn_owner` with `LOGIN`; it proves neither execution nor current role attributes.

The [reconciliation report](../reconciliation-report.md) observed `identity.users` in a **different** database: Docker `wsn-dev`. This proposal departs from [ADR 007](../decisions/007-migration-adoption.md) on the empty path: build the approved design directly. Never recreate the legacy table as an intermediate baseline, replay drafts or invent history.

Before the first change, match the approved server/cluster and database identity, version, locale, owners, role memberships, effective grants, extensions and complete non-system object inventory against an explicit empty-target allowlist. Only reviewed platform objects are expected; separately approved bootstrap steps get their own expected state. **Stop on uncertainty or any unexpected object**, including an existing ledger or legacy table. Do not drop, skip or automatically adopt it. Legacy preservation, mapping and adoption require a separate task and approval.

## Release and history contract

Future migrations belong in `apps/backend/database/migrations/`. None are supplied now. Use reviewed plain SQL with a unique, increasing, zero-padded version and descriptive filename. Freeze released files byte-for-byte. Correct forward with a new version. No startup migrations, ORM synchronisation, implicit database creation, fake versions or automatic seeds.

Prefer a pinned, tested **dbmate** release in an explicitly authorised deployment job. Its version table alone cannot detect edits. Require proof of strict ordering, bounded locking, owner assumption, transactional history and checksum verification. If those controls cannot be enforced, consider a small, explicitly invoked runner with the same contract; it adds responsibility for connection handling, crash recovery and testing. Tool selection remains open in [009 — Open design decisions](009-open-design-decisions.md).

Use the external migration tool's private ledger as deployment infrastructure, outside the product ER model and inaccessible to runtime roles. If stored in PostgreSQL, reserve a private metadata schema outside the seven product schemas. The ledger and immutable release records together must provide:

- **Release manifest:** ordered version, filename, SHA-256 of exact file bytes, transaction mode and expected before/after schema fingerprints, bound to an immutable release ID.
- **Application record:** target identity, version, manifest reference, UTC completion time, deployment identity, tool version and run ID. Only successful versions count as applied. Keep failures, duration and sanitised diagnostics in separate deployment logs.
- **Verification:** require applied versions to be an exact prefix of the approved manifest. Compare stored release checksums against supplied files and the live catalog against the last expected fingerprint. Include definitions, constraints, index validity, triggers, owners, grants, defaults and extension versions. Reject missing, duplicate, reordered, altered or unknown entries and unexplained drift.

For a version-only ledger, retain the immutable version-to-checksum mapping and per-target run evidence externally. If a commit and its external evidence disagree, stop and reconcile before continuing. Never repair history by guessing.

## Ownership and dependency order

D21 prohibits backend connections as a superuser or database owner. PostgreSQL must enforce separate public and staff permissions independently of application checks. The reported `wsn_app` alone does not establish that separation. Clients never connect directly.

Under [004 — Security and RBAC](004-security-and-rbac.md), the proposed `wsn_owner` is a non-login object owner. A dedicated, non-inheriting `wsn_migrator` login explicitly assumes approved ownership privileges only for deployment. Migration credentials stay out of the backend. An administrator separately provisions roles and extensions. A login-capable owner would require explicit reconciliation, not a silent change.

1. Verify platform prerequisites. Follow [005 — Spatial architecture](005-spatial-architecture.md) for the native PostGIS installation decision. Distinguish available binaries from an installed, tested extension. Block spatial dependencies until version, schema, ownership and compatibility are approved and verified.
2. Establish private history, trusted schema ownership and creator-specific default privileges before exposing objects. Remove `PUBLIC` creation rights on trusted schemas and default routine execution for each creator. Runtime roles cannot create objects, assume privileged roles or access private base tables, sequences or migration metadata directly.
3. Build the [003 — Data dictionary](003-data-dictionary.md) in dependency order: `identity` (including RBAC) and `ref` (regions, zones, species and guides), then `reporting`, `sensitive`, `alerting` and `audit`. Resolve cross-schema keys after both sides exist. Complete constraints, indexes and audit safeguards before exposing operations.
4. Add `api` **views and functions only**. Review narrow execution owners, qualified references and trusted search paths with temporary objects last. Grant public and staff roles only required schema usage, view reads and execution of specific signatures. Verify both allowed and denied operations before enabling access.

## Execution and verification

Use one direct, session-pinned connection with a bounded, database-specific advisory lock spanning history checks through final verification. Recheck the target and expected starting fingerprint under the lock. Set finite lock and statement timeouts; stop on contention or connection loss. Keep each migration, its assertions and successful version write in one transaction by default. Verify the resulting catalog before advancing. Isolate any unavoidable nontransactional operation behind separate approval, explicit completion checks and a documented partial-state recovery plan.

Illustrative read-only catalog checks for a **future authorised inspection** follow. They sample identity, extension state and relations; they cannot establish cluster identity, emptiness or effective access by themselves.

```sql
-- Compare the exact database and owner against the approved target.
SELECT
    database_entry.datname AS database_name,
    pg_catalog.pg_get_userbyid(database_entry.datdba) AS database_owner,
    pg_catalog.current_setting('server_version') AS server_version
FROM pg_catalog.pg_database AS database_entry
WHERE database_entry.datname = pg_catalog.current_database();

-- Package availability and per-database activation are different facts.
SELECT
    available.name,
    available.default_version,
    available.installed_version
FROM pg_catalog.pg_available_extensions AS available
WHERE available.name = 'postgis';

-- Include indexes and sequences; classify extension-owned objects separately.
SELECT
    namespace.nspname AS schema_name,
    relation.relname AS relation_name,
    relation.relkind AS relation_kind,
    pg_catalog.pg_get_userbyid(relation.relowner) AS relation_owner
FROM pg_catalog.pg_class AS relation
JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.oid = relation.relnamespace
WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
ORDER BY namespace.nspname, relation.relname;
```

## Approval gates and recovery

1. **Design:** obtain founder approval for the fresh baseline, role matrix, platform, tooling, ledger contract and migration scope before authoring deployment artifacts.
2. **Rehearsal:** separately authorise a PostgreSQL 17-compatible native logical backup, encrypted with restricted access, plus protected role and ownership definitions without password verifiers. Verify integrity and restore into an isolated compatible instance. Compare ownership, grants, extensions and fingerprints. Rehearse fresh application, upgrades, repeat runs, drift refusal, lock contention, interrupted changes and recovery per [008 — Database testing strategy](008-database-testing-strategy.md). Never use `wsn_dev` as the test fixture.
3. **Execution:** require separate approval of the exact release, target, operator, change window, acceptable downtime and data loss, fresh verified backup and restore evidence. Pause writers as planned. On failure, halt the batch. Roll back uncommitted work; inspect actual catalog and ledger state before retrying. Prefer reviewed forward repair for committed or partial changes. If restore is necessary, validate it separately and reconcile later writes before cutover. No destructive down scripts or blind retries.
4. **Handover:** reconcile release evidence, catalog and real-role tests before opening access. No accounts, sample data or operational content are seeded. Provision the founding **Super Admin** only as a separately authorised, audited, one-time final setup after verifying prerequisites and absence of an existing founder. This is an application role, never a PostgreSQL superuser.
