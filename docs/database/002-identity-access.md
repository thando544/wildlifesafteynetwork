# Milestone 002 · Identity and access management

**Implementation for review, not applied.** Migration 001 is reported complete on Homebrew PostgreSQL 17.12, `wsn_dev`. No database connection, SQL execution, authentication endpoint, role provisioning, release or approval is implied by this package.

Review the **[complete migration](../../apps/backend/database/migrations/002_identity_access.sql)** and **[complete read-only verifier](../../apps/backend/database/verification/002_identity_access.sql)** together. These files are the versioned source, not copies embedded in documentation. [001 architecture](architecture/001-database-architecture.md), [dictionary](architecture/003-data-dictionary.md), [security design](architecture/004-security-and-rbac.md) and [founder register](../product/requirements.md#founder-decision-queue) remain the reference proposals and decisions.

## Scope and intentional differences

One transaction creates 11 private tables, indexes, eight invoker functions (one permission query and seven trigger functions) and 16 triggers. No new schema, extension, `api` surface, PostgreSQL role, membership, role seed, founder account or sample data. In particular **no application pool should connect as `wsn_owner` to use these helpers**.

| Storage | Meaning and invariants |
| --- | --- |
| `identity.users` | UUID account, lower-case unique username, case-insensitive email index, pending/active/suspended/deactivated status, real verification/login instants and positive security version. No profile fields or password verifier. Structural email checks are not proof of ownership. |
| `identity.user_profiles` | Optional one-to-one private display name, phone, bio, locality, account kind. Account kind is descriptive only. |
| `identity.password_credentials` | Optional one-to-one encoded verifier, separate from users. `password_hash_phc_shape` checks a PHC-style envelope: algorithm, optional numeric version, comma-separated `key=value` parameters, nonempty salt and digest using unpadded Base64 characters. This accepts the standard Argon2id layout; it does not decode fields, validate algorithms or costs, hash passwords or verify credentials. |
| `identity.auth_sessions` | One account to many device/session families. Snapshot of the security version, creation, idle and absolute cutoffs, paired revocation timestamp and reason. No TTL defaults. Revocation cannot be undone by update. |
| `identity.session_tokens` | Unique 32-byte digests, separate access/refresh purpose and generation, one unconsumed unrevoked refresh slot per family. Retire an expired slot explicitly before replacing it. Consumption is terminal. |
| `identity.account_tokens` | Separate purpose-bound verification/reset challenge digests and single-use metadata. Future operations must check current version, matching purpose and clock and consume under lock. No reset process exists. |
| `identity.roles`, `identity.permissions` | UUID identifiers and unique case-sensitive codes instead of the proposal's text PKs. Disabled role by default. No wildcard or implicit administrator permission. No approved bundle contents yet. |
| `identity.user_roles`, `identity.role_permissions` | UUID-keyed grant episodes with one unrevoked episode per pair. Each grant and revocation requires a recorded account reference, time and reason. `granted_by` cannot equal the assigned `user_id`. Regrant creates a new row. These references do not authenticate the writer. |
| `audit.events` | `id` identifies one event. Exactly one of `actor_user_id` and `service_code` is required. `request_id` is null for `identity_storage` and required for other events; multiple events can share a request. `target_ref` identifies the affected record by operation, not a request or polymorphic FK. No raw payload, verifier or session reference. |

Times are `timestamptz`; use UTC in transport. Stored FKs restrict deletion and default to immediate NO ACTION on update. Avoid changing keys. The SQL files own the exact column names, defaults, indexes and checks; the earlier ERD is not the physical IAM manifest.

## Identity ERD

The first underscore separates schema and relation. Attribute blocks show keys. Separate edges to users distinguish the subject, grantor, revoker and audit actor. Non-key fields and partial uniqueness are specified above and in the migration.

```mermaid
erDiagram
    identity_users {
        uuid id PK
        text username UK
        text email
        text status
        bigint credential_version
    }
    identity_user_profiles {
        uuid user_id PK, FK
        text phone
    }
    identity_password_credentials {
        uuid user_id PK, FK
        text password_hash
    }
    identity_auth_sessions {
        uuid id PK
        uuid user_id FK
        bigint credential_version
        timestamptz revoked_at
    }
    identity_session_tokens {
        uuid id PK
        uuid session_id FK
        bytea token_hash UK
    }
    identity_account_tokens {
        uuid id PK
        uuid user_id FK
        bytea token_hash UK
    }
    identity_roles {
        uuid id PK
        text code UK
        boolean enabled
    }
    identity_permissions {
        uuid id PK
        text code UK
    }
    identity_role_permissions {
        uuid id PK
        uuid role_id FK
        uuid permission_id FK
        uuid granted_by FK
        uuid revoked_by FK
    }
    identity_user_roles {
        uuid id PK
        uuid user_id FK
        uuid role_id FK
        uuid granted_by FK
        uuid revoked_by FK
    }
    audit_events {
        uuid id PK
        uuid actor_user_id FK
        text service_code
        uuid request_id
    }
    identity_users ||--o| identity_user_profiles : user_id
    identity_users ||--o| identity_password_credentials : user_id
    identity_users ||..o{ identity_auth_sessions : user_id
    identity_auth_sessions ||..o{ identity_session_tokens : session_id
    identity_users ||..o{ identity_account_tokens : user_id
    identity_roles ||..o{ identity_role_permissions : role_id
    identity_permissions ||..o{ identity_role_permissions : permission_id
    identity_users ||..o{ identity_role_permissions : granted_by
    identity_users |o..o{ identity_role_permissions : revoked_by
    identity_users ||..o{ identity_user_roles : user_id
    identity_roles ||..o{ identity_user_roles : role_id
    identity_users ||..o{ identity_user_roles : granted_by
    identity_users |o..o{ identity_user_roles : revoked_by
    identity_users |o..o{ audit_events : actor_user_id
```

## Authorization and audit semantics

`identity.has_permission(access_proof bytea, requested_code text) → boolean` is a **private SQL invoker function**. It accepts a candidate 32-byte opaque access proof, not a UUID, actor assertion or role. It hashes the proof inside PostgreSQL using built-in SHA-256, checks purpose, timestamps, revocation, active account and current version, then looks for the requested code across effective assignments and enabled bundles. It returns only a boolean. No match means false. SHA-256 here is for high-entropy token lookup, never password hashing.

Statement-time reads see the current statement snapshot, not future commits. A future sensitive operation must reauthorize within its own transaction, serialize relevant grants and resource changes with revocation, verify current assignment/jurisdiction/purpose and require successful audit before delivery. A previous true check, an administrator title or an active session is insufficient. No sensitive read operation exists in 002.

- Status/email changes advance the security version; changing email clears verification. Adding, replacing or deleting a local credential also invalidates existing sessions by advancing that version. Version checks avoid restoring old sessions after reactivation. Future issuance must lock the account and use its **actual** version. Future verified account changes must supply reviewable reason and actor evidence.
- Grant changes and their audit inserts commit or roll back together. Row triggers reject changing the original grant or reversing a revocation. Statement triggers reject removal/truncation of grant history and mutation/removal/truncation of audit rows. Owners remain technically able to alter objects; independent archival custody is still needed.
- **Implemented storage evidence:** Both audit writers use `service_code = 'identity_storage'`, with no human actor or request ID. The generated UUID identifies only the event. For grants and revocations, `target_ref` points to the grant episode retaining the writer-supplied `granted_by` and `revoked_by`. Foreign keys establish account existence, not authentication. `allowed` here records a completed storage transition, not proof of a policy decision.
- **Required before administration:** No grant writer is exposed. A future controlled writer must derive the actor from independently authenticated, live execution context, never from client IDs, row fields, caller-set session variables or the database login. It must enforce delegation scope and prevent direct and indirect self-elevation, including modifying a bundle the actor holds. The row inequality check alone cannot establish this.
- **Required request audit, not implemented:** Authentication and administration must assign one trusted server correlation ID per request and reuse it across related decision events. Record the authenticated actor when known, otherwise the responsible service, with operation, target where appropriate, reason and outcome. Capture denied and failed attempts through a durable path that survives business transaction rollback. Storage triggers cannot do this. Never log bind values, hashes, bearer proofs, contact details or raw errors.
- **F01** still needs a separately authorised ranger action, purpose and audit. **F02** professional assessment is not implied by authentication. **F03** authenticated contribution, content ownership and moderation remain distinct. **D21** forbids base access by clients/application logins. No wildlife data or permission seeding in this milestone.

## Database privilege matrix

This describes the proposed migration's effect **if applied**, not observed live grants. All routines use invoker rights and fixed `pg_catalog, pg_temp` search paths. There is no `SECURITY DEFINER`, public view, RLS policy or client-accessible credential surface.

| Principal | Implemented by 002 | Proposed later, not granted |
| --- | --- | --- |
| `wsn_owner` | Required effective owner for DDL and verification; owns all new objects. No login attributes or memberships changed. | Separate non-login ownership from deployment login only after ADR 001 review. Never a runtime connection. |
| `wsn_app` | No new access. Reject unexpected membership, elevated attributes or existing identity/audit USAGE or CREATE. Explicitly revoke privileges on the new tables/functions. | Only selected `api` entry points after review. Never broad base access, verifier lookup or direct helper execution. |
| `PUBLIC` | No new table or routine rights; implicit function EXECUTE revoked in the same transaction. No existing schema ACL changes. | No implicit application rights. |
| Authentication execution identity | Not provisioned | Narrow verifier/session capabilities, no staff, location or general account listing. |
| Public/staff operation owners | Not provisioned | Separate NOLOGIN owners, only operation-required columns and internal helper execution. Distinct callers receive reviewed entry points, never owner membership. |
| Evidence broker / audit custodian | Not provisioned | Separate case-bound evidence and audit duties. No raw coordinate access through IAM. |
| Founding application administrator | No seed, login, role assignment or special branch | Controlled final provisioning after completion. Never a PostgreSQL owner/superuser, default GPS reader or first registrant promotion. |

The transaction aborts if additional non-owner ACLs survive on new relations/routines. It does not silently edit creator defaults, `public` or other schemas. An existing legitimate group membership or preconfigured schema privilege requires review, not a bypass. Review defaults and current cluster identity separately before deployment.

## Backend and verification

- [Domain boundary](../../apps/backend/src/modules/identity/index.ts): internal account/profile/session types, session eligibility pre-check, permission binding and sanitized unavailable error. Bind the operation in service code, not from a request. Treat unavailable as failure, never permission. No HTTP DTO contains a verifier.
- [Postgres.js adapter](../../apps/backend/src/modules/identity/postgres-permissions.ts): injected tagged query and strict boolean mapping. No connection factory or server mount. **Not usable by `wsn_app` as shipped.** It models the internal execution contract; switch to an approved controlled surface before runtime integration. Do not grant direct access or supply owner credentials to make it work.
- Offline: `npm test` from `apps/backend` on Node 24 runs [domain/adapter tests](../../apps/backend/tests/identity.test.mjs) and [SQL text checks](../../apps/backend/tests/identity-sql.test.mjs). The latter compare declarations with the verifier; they cannot prove PostgreSQL syntax, privileges or behavior. Strict type-check separately with `tsc --noEmit`.
- After explicit approval only: review both migrations against a **disposable independent PG17 cluster** with no developer environment fallback and synthetic logins. Use an isolated deployment harness to render test-only copies of 001 and 002 and their verifiers, changing only the exact database literal from `wsn_dev` to `wsn_iam_test`. Diff the copies against originals. Do not change, disable or run the original guards against a test database. Run 001 verification **before** 002; it expects empty schemas. Do not use `wsn_dev` for tests.
- Run [owner fixtures](../../apps/backend/database/tests/002_identity_access.sql) and [restricted-login fixtures](../../apps/backend/database/tests/002_runtime_boundary.sql) in separate authenticated test connections with the test-only session setting `wsn.test_suite` equal to `iam_002`. The sentinel is a second accident guard, not proof of cluster identity. Scripts require the test database, exact session/effective role and sentinel, and end in rollback. Stop on first error, roll back and discard the disposable instance. Test values are not policy or seeds.
- The [verifier](../../apps/backend/database/verification/002_identity_access.sql) checks relation inventory, ownership, ordered column signatures, default presence, PK and FK columns/actions, constraint counts/validation, credential and request guard bindings, unique keys/predicates, supporting indexes, trigger timing/events/level, routine configuration and effective runtime rights. It does not prove expression behavior. Confirm PostgreSQL 17 catalog formatting and run both fixtures in rehearsal. The synthetic PHC fixture borrows version and cost fields from RFC 9106 §5.3 solely to test encoding, not to set WSN policy.
- For later approved pgAdmin review, use a fresh connection and run each complete file separately. Confirm target, operator, backup and rollback plan first. Never run selected fragments or continue after a guard failure. No automated migration runner is introduced.

## Open decisions — approval required

The [ADR register](decisions/README.md) remains unchanged. Physical storage choices below are **review candidates**, not acceptance of ADR 001–008 or F04–F13.

| Decision | Recommendation and consequence | Gate |
| --- | --- | --- |
| Account identity and credentials · ADR 002 | Confirm email normalization, account lifecycle, optional local PHC-style encoded hashes and Node Argon2id after measured cost review. A format CHECK does not validate hashing. Require isolated verifier, rate limits, MFA/recovery policy and generic failures. | Approve storage before applying 002; no login, registration or recovery before policy approval. |
| Sessions · ADR 003 | Review opaque random access/refresh proofs, digest length, idle/absolute limits, credential invalidation and serialized one-use rotation. Strict reuse revocation helps containment but may log out racing clients. No lifetime defaults or issuer here. | Approve model before applying; approve TTLs, replay handling, shared limits and concurrency tests before issuing tokens. |
| Permission bundles · F04 | Approve named permissions, who can delegate which subset, qualifying staff, case and regional scope. Separate administration, evidence and recovery. Reject indirect self-grants and serialize changes. | No bundles, membership API or privileged reads before review. |
| Founder setup | Require supervised final setup with independent verified grantor, immutable completion evidence, one-time concurrency guard and recovery procedure. Current non-null non-self grantor cannot bootstrap a lone account. | Separate explicit bootstrap design and authorization; no nullable shortcut. |
| Execution identities · ADR 001/004 | Separate public/staff/auth credentials and minimal execution owners. Approve each signature, default ACL, grant, connection boundary, transport and any RLS policy. | Closed until reviewed; no execution grant or runtime wiring here. |
| Audit · D21, privacy review | Approve reason vocabularies, human attribution, external append-only archive, retention, legal holds, controlled purge and restore. Current local triggers cannot constrain owners or capture rolled-back attempts. | Before live identities, external audit delivery or purge. |
| Deployment and deferred domains · ADR 005–008 | Require isolated rehearsal, drift control and recovery review. Native PostGIS, anti-poaching evidence surfaces, migration tooling and HTTP/WS publication remain distinct. | No spatial, product, platform or deployment change authorized by IAM review. |
