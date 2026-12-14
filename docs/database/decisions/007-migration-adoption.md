# ADR 007 — Migration Tooling and Legacy Database Adoption

Status: **Proposed**. Date: 2026-12-14. Decision owner: Thando Mpofu. No founder acceptance recorded.

## Context

Only legacy identity.users exists; booleans is_active/is_email_verified and unknown migration history must be preserved. The foundation reserves apps/backend/database/migrations.

## Problem statement

Bootstrap SQL can destroy or mislabel existing state; a migration ledger cannot be fabricated to claim an unverified design exists.

## Options considered

Manual ad hoc SQL; ORM synchronization; node-pg-migrate; dbmate with reviewable SQL. Recommend dbmate, with a pinned tested version and independent schema fingerprint verification.

## Recommended decision

Use reviewed numbered plain SQL under apps/backend/database/migrations, applied only by a dedicated deployment job using wsn_migrator and explicit owner assumption. Use transactions by default, strict ordering, a bounded PostgreSQL migration lock and direct/session connection. The dbmate version ledger is not a content checksum: store immutable release checksums and canonical schema fingerprints, reject drift. Use a private migration metadata schema approved during bootstrap; no startup runner or implicit create-database mode.

Two independent adoption paths must be rehearsed. Empty approved target: create the exact documented legacy application baseline. Existing target: assert every expected legacy column/type/default/nullability, constraint/index definition and validity, trigger/function behavior, owner/grant profile and allowed extension state, preserving rows. An unexpected extra or partial application object fails adoption. Known approved platform/role bootstrap changes must have their own explicit expected fingerprint; never weaken comparison to accommodate unexplained drift.

Only successful execution of this new adoption migration enters the new ledger; it means verified adoption, not historical SQL execution. Do not mark previous drafts applied or use fake/skip flags. The live boolean-to-status and boolean-to-timestamp mapping remains unknown. Add nullable fields and approved transitional flags, validate separately, and retain legacy fields until founder-approved reconciliation. Never regenerate UUIDs or fabricate verification/login history.

Order: approved bootstrap/backup → compatible platform/extensions → owner/ACL defaults/private ledger → adoption → reference tables → identity changes → remaining feature tables/indexes/triggers → narrow functions/views → grants → reference data → reviewed operational polygons/content. Seed dependencies before dependent data. Separate genuinely nontransactional indexes into explicit isolated steps. Forward fixes are preferred; destructive down migrations are not recovery. Restore rehearsal and immutable backup identify the rollback boundary.

## Security implications

Migration credentials are unavailable to app/CI untrusted jobs. Treat function/grant changes as security code. Schema dumps must not include role passwords or data.

## Operational implications

Lock timeouts prevent indefinite deploy stalls. Dry review is not application; validate tool options in the pinned release and record job results/checksums.

## Database implications

Only the new private ledger is proposed; no history exists today. Future data preconditions require separate authorization without printing personal data.

## Migration implications

Backups and tested empty/legacy upgrade paths precede execution; expand/contract and explicit data mappings prevent irreversible assumptions.

## Testing requirements

Empty path; exact legacy path; extra/missing/index-invalid/function-drift states fail; migration concurrency; transactional rollback; checksum drift; permission-owner changes; restored data preserved.

## Rejected alternatives

Blind CREATE IF NOT EXISTS; replaying SQL drafts; marking design migrations applied from table name alone; deleting/recreating users; automatic startup migration.

## Open questions

F07 tool version, private ledger schema, fingerprint storage and role-bootstrap profile; F08 legacy status/profile/verification mappings.

## Approval requirements

Founder approves tool/baseline and separately approves execution after backups/rehearsal. No runner, migration SQL or ledger is created in this milestone. Reference: [dbmate](https://github.com/amacneil/dbmate).

Related: [decision register](README.md), [architecture](../architecture.md), [schema](../schema.md), [product requirements](../../product/requirements.md).
