# Runtime database authorization · 003.5

**Proposed for review, 2026-12-17.** Recommend separate database logins per trust boundary **and** a small, explicitly enumerated interface for each. No product login, permission bundle, grant, migration or endpoint is approved here. See the [operation matrix](database-authorization-matrix.md) and [isolated evidence](database-authorization-verification.md).

## Decision boundary

[F01, F02, F03 and D21](../product/requirements.md) are Accepted. Admission is not verification, verification is not publication, and publication is not permanent. Anonymous browsing does not grant contribution rights. A service login is not a person. Database permissions must still hold when a service omits a check. Application Super Admin is neither a PostgreSQL superuser nor an implicit location reader.

[ADR 001–008](../database/decisions/README.md) and F04–F13 remain Proposed. In particular, the [proposed API data contracts](../database/api-data-contracts.md) sometimes put public reads and authenticated writes on one pool. Split them. Also separate original evidence and precise location reads from ordinary staff access. These are recommendations for review, not changes to those contracts.

## What exists

- [001](../../apps/backend/database/migrations/001_database_foundation.sql) creates `identity`, `ref`, `reporting`, `sensitive`, `alerting`, `audit` and `api`, owned by `wsn_owner`. `public` is not an eighth WSN schema. Both migrations guard the database and effective owner. No product access surface is installed by 001.
- [002](../../apps/backend/database/migrations/002_identity_access.sql) adds `identity.users`, `user_profiles`, `password_credentials`, `auth_sessions`, `session_tokens`, `account_tokens`, `roles`, `permissions`, `role_permissions`, `user_roles` and `audit.events`. The effective owner creates 11 tables, eight invoker functions and 16 triggers. No reporting, alert, location, view, role seed or public API function exists in these migrations. Neither migration enables RLS or creates policies. The [002 verifier](../../apps/backend/database/verification/002_identity_access.sql) expects owner-only relation and routine ACLs. 002 revokes table and function privileges from `PUBLIC` and `wsn_app`; it does not remove PostgreSQL's database-level defaults such as CONNECT or TEMP.
- `identity.has_permission(bytea,text)` hashes a 32-byte proof and checks an access token, live session, active and version-matched account, unrevoked effective assignments, enabled roles and exact permission. It is **not** a session issuer, assignment-to-case check, audit writer or protection against a concurrent revocation. `SECURITY INVOKER` requires the caller's rights on all seven joined tables as well as schema access and EXECUTE. Granting those reads to a pool is unacceptable. A new private execution owner could use selected columns and the helper behind a fixed operation; do not convert the existing helper into an owner-powered definer.
- `identity.guard_session_change`, `guard_token_change`, `guard_account_version` and `invalidate_credentials` constrain changes and propagate credential version updates. `audit.record_grant_change` and `record_identity_change` write storage events. `audit.reject_mutation` blocks event updates/deletes/truncation and removal of grant history. The trigger functions also run as invokers: future writers need reviewed **transitive** rights for trigger work, including audit inserts and version updates. A trigger is not proof of the authorizing person.
- [Current runtime](architecture.md): optional, disabled, literal `wsn_app`, SCRAM required, verified TLS by default. One lazy pool and only read-only transactions. [The session probe](../../apps/backend/src/infrastructure/database/health.ts) checks the configured database, login/effective user, elevated flags, memberships, target ownership, CREATE and private schema/base access. It does not attest the exact `api` signatures, view definitions, defaults or owner graph. [The permission adapter](../../apps/backend/src/modules/identity/postgres-permissions.ts) parameterizes the private helper but is not mounted or authorized. No product authentication, write path or trusted human request context exists. This inventory describes source and the isolated rehearsal, not an inspection of protected environments.

### Application authorization boundary · 003.6

**Implemented, not mounted:** [the authorization module](../../apps/backend/src/modules/authorization/index.ts) exposes `bindAuthorization(source, requirements, now?)`. A service binds its own nonempty list of exact permissions and one resource mode: `none`, `owned`, `scoped` or `owned-and-scoped`. The only per-decision inputs are a 32-byte proof and, when required, a UUID target reference. Neither is authority on its own. No Express object, client actor, role, permission list, owner or scope is an input to the decision.

`AuthorizationSource` is a trusted internal dependency. Its static `knownPermissions` catalog limits which requirements can be bound; it does not grant access. Its `resolve` operation must authenticate the access proof **on every call**, check token type, lifetime and revocation, and return one consistent `AuthorizationContext` for that proof and target: account, session, current explicit grants and authoritative resource facts. Return `null` for absence or invalid proof; **throw** for an unavailable dependency. Never construct the context from a request DTO. The existing boolean-only PostgreSQL adapter cannot supply these facts.

The boundary deduplicates requirements at binding, denies malformed or unknown requirements, and calls the resolver at most once per decision. Since [003.7](../database/002-identity-access.md#authentication-and-session-lifecycle--0037), `AuthorizationContext` extends `AuthenticationEvidence`. `authenticateSession` validates the account and session before the authorization module checks the grants and resource from that same lookup. All permissions are required. The resolved target must match the requested one. Ownership compares against the authenticated subject ID. Each scoped grant must match the resource's own scope; `null` means explicitly unscoped, not a wildcard. A scoped resource cannot fall back to an unscoped check. Grant matching is linear in returned grants plus requirements. No actor, proof or decision is cached.

Denial returns `false`. Authentication dependency failures raise `AuthenticationUnavailable` within identity and become the existing sanitized `PermissionCheckUnavailable` at the authorization boundary, never a denial or a permission to continue. Future transport adapters must stop work and distinguish unavailable from forbidden. No new HTTP mapping or protected route is installed.

**Tested:** [ten injected-source tests](../../apps/backend/tests/authorization.test.mjs) cover unknown and missing inputs, forged claims, ownership, cross-scope grants, independent permissions, batching, revocation, invalidation and sanitized outages. The 003.6 suite passed 54 tests with zero failures. Three existing live tests were skipped automatically because no `WSN_TEST_DATABASE_URL` was supplied. This is not a new database rehearsal.

**Still proposed:** the concrete proof resolver, permission catalog, deployment roles, SQL interfaces and operation policies require approval. A positive precheck is not a durable grant. The protected operation must recheck current authority and enforce its own safety conditions atomically under D21. Feedback cannot imply verification, ownership cannot imply moderation, and verification cannot imply publication or sensitive access. `report.submit_exception` alone cannot authorize a ranger submission: staff identity, eligibility, purpose and committed audit remain mandatory. Anonymous reads belong on approved public projections, not an actor-check bypass.

## Alternatives

| Concern | Separate logins with direct limited grants | Single restricted login, controlled functions | Hybrid — recommended |
|---|---|---|---|
| Least privilege | Separates services; table/column rights alone cannot express “my case now” | Hides tables but every connection can reach the union of entry points; no independent public/staff login boundary | Login selects the possible operations; each operation narrows by actor, purpose and object |
| Pooling and scale | Per-login budgets; add replicas carefully | One queue, easy to budget; noisy clients share capacity | Bound each class plus a global budget; scale public reads independently, reserve protected writes |
| Transaction consistency | One lease within a role; cross-role changes risk partial commit | Simple single-lease calls | One root operation per lease, private helpers inside the same transaction, never hop pools |
| Express integration | Multiple dependencies and more row filters in services | Easiest wiring; misrouting can reach stronger functions | Typed capability injection; more setup, smaller repository contracts |
| Ownership, invoker/definer and path | Invoker SQL needs underlying privileges; protect schema resolution | Heavy dependence on safe function owners, paths and signatures | Read projections with restricted owners; invoker helpers inside narrowly owned definers only where necessary |
| RLS | Usually needed for row isolation on direct access; shared service login is not a person | Policies see execution context, possibly a definer, not the human | Optional extra restriction after testing actual execution owners, never the only boundary |
| Audit | Login identifies service, not human; direct writes easy to misattribute | All calls share service identity; each function must prove the actor | Separate service identity plus operation-derived actor and committed event |
| Rotation and operations | More credentials and ACL reviews; rotate independently | Simple inventory but every rotation or leak affects all services | Most operational work: secrets, signatures, transitive grants and drift tests; smaller per-credential impact |

The hybrid costs more to operate. It provides two independently testable denials: the public login cannot invoke a staff action, and even a staff call must prove authority for that resource. One process holding every secret remains one compromise boundary. Separate deployment and secret custody for IAM, disclosure and release workers where that distinction matters.

## Proposed execution flow

```mermaid
flowchart TD
    Client[Web or mobile] --> HTTP[Express v1 validation and request ID]
    HTTP --> Use[Service: proof, purpose, scope and limits]
    Use --> Public[Public read repository]
    Use --> Community[Community repository]
    Use --> Staff[Staff repository]
    Use --> IAM[Isolated IAM service]
    Use --> Broker[Restricted disclosure broker]
    Public --> View[Public pool: filtered projections]
    Community --> Command[Community pool: own commands]
    Staff --> Review[Staff pool: assigned actions]
    IAM --> Check[IAM pool: fixed checks]
    Broker --> Disclose[Broker pool: one case and purpose]
    Worker[Release or expiry service] --> Lifecycle[Separate service operations]
    View --> Safe[Approved public fields only]
    Command --> Gate[Per-operation database checks]
    Review --> Gate
    Check --> Gate
    Disclose --> Gate
    Lifecycle --> Gate
    Gate --> Data[Scoped private data and history]
    Gate --> Event[Atomic audit append]
    Auditor[Independent audit reader] --> Slice[Scoped event projection]
    Event --> Slice
    Deploy[Reviewed migration job only] -. DDL .-> Owner[Schema and base object ownership]
```

The shared gate in the diagram denotes repeated checks in different operations, **not** a common privileged role or SQL dispatcher. Map each logical class to exact signatures only after approval. No HTTP input selects a database identity, SQL name, tenant, grant, trusted policy result or permission code.

### Database enforcement

1. **Deployment:** separate reviewed operator and non-login ownership of base objects where approved. Never distribute migration, owner or superuser credentials to services. Inventory database CONNECT/TEMP, public schema CREATE, default ACLs, memberships including SET/ADMIN, function ownership, extension privileges and sequences. Deny unnecessary rights. `NOINHERIT` alone does not bar `SET ROLE`. No runtime may grant rights, own objects, create persistent objects, bypass RLS or assume another executor.
2. **Public projection:** only schema USAGE and SELECT on explicit read surfaces, not base access. Use a non-login, non-table-owner projection owner with the minimum source columns; enforce visibility, suppression, publication and time predicates inside a `security_barrier` view where appropriate. Grant no DML even on updatable views. Avoid wildcards. `security_invoker` views require underlying caller rights; they do not hide rows from someone with those rights. Bound expensive or parameterized lookups separately.
3. **Commands:** prefer `SECURITY INVOKER` where the execution context already has the required rights. For any justified `SECURITY DEFINER`, use a distinct non-login non-superuser owner with no BYPASSRLS, table ownership, grant options, untrusted schema CREATE or runtime membership. Give only required column, helper, sequence and trigger-path rights. Use fixed `search_path = pg_catalog, pg_temp` (temporary last), schema-qualified trusted references and explicit types. No caller SQL, dynamic identifiers, ambiguous overloads or arbitrary object/actor IDs as proof. Validate size, nulls, state, purpose and target before access. Return closed scalar/DTO fields, never private row types or raw errors.
4. **Exposure:** revoke implicit `PUBLIC` function EXECUTE at the global default level for every creator and explicitly for existing objects. Create, assign final owner, revoke and allow only named signatures in one transaction. Review direct and indirect access, including replacement rights. `session_user` identifies the authenticated connection, `current_user` changes in a definer. Require both the approved connection class and independently resolved actor/service. No privilege decisions from caller-set session variables.
5. **RLS:** not presently enabled. Consider only as defense in depth with reviewed policy composition, immutable scope evidence and `USING`/`WITH CHECK` tests. Test under the actual view/definer owner. Table owners normally bypass policies unless forced; superusers and BYPASSRLS bypass them. A pooled SQL username cannot discriminate human accounts.

### Backend integration and transactions

- The composition root would create only approved capability-specific Postgres.js pools; preserve the disabled default. Extend [config](../../apps/backend/src/infrastructure/database/config.ts) by a closed mapping, not a free-form username. Separate secret references and rotation per class, no shared fallback. Require SCRAM and verified TLS; drain and invalidate old sessions during rotation. Size the sum of replica counts × per-class pool maxima plus workers, deployment and emergency headroom below the server limit. Keep bounded queues, deadlines, cancellation, idle limits and shutdown. Require separate approval before using any existing account.
- Preserve the current restrictive probe. Add a versioned ACL and ownership manifest per class, with deployment checks for drift and direct privilege tests. Fail closed on missing or extra access. Keep `/health/live` independent; readiness must not infer authorization from a successful connection.
- Controllers validate data and use the [server-generated request ID](../../apps/backend/src/core/middleware/http.ts). Services choose an injected operation, resolve policy and pass typed proof, correlation, reason, expected revision and resource reference. Repositories bind values, return typed projections and never accept Express objects. Do not log request proofs. Keep `isSessionCurrent` a precheck only. `bindPermissionCheck` binds a fixed code, rejects malformed proofs and distinguishes unavailable from false. Replace the unmounted direct helper call with a reviewed controlled check. A successful precheck is never a reusable grant.
- [Transactions](../../apps/backend/src/infrastructure/database/transaction.ts) currently use `begin("read only")` and invalidate the scoped tag. Keep that for reads; design a separate command-only lease for writes including audited reads. On one connection lock the policy/grant set and target in consistent order, re-resolve session, permissions and revision after locking, enforce state transition, append history and audit, commit together. Revocation must serialize against the same locks. No nested transactions, cross-pool “atomicity” or public write switch. Use idempotency and a transactional outbox for later notifications; reconcile external objects separately.

### Audit and threat model

`audit.events` requires exactly one actor or service. `identity_storage` events have no request ID; other events require one. Preserve those events as storage facts. For a human operation resolve the actor inside the trusted operation, never from submitted attribution. Use a separate correlated service event if both identities are needed. Record request, operation, target reference, controlled reason, time and outcome. Do not include proofs, GPS, matched zones, raw purpose text, narrative, EXIF or provider keys. Restrict the purpose record itself.

| Failure or threat | Required control | Residual risk / review test |
|---|---|---|
| Wrong repository, missing middleware or forged authority | Distinct logins, explicit entry points, proof and ownership checked again in SQL | Test wrong subject, purpose, case and expired session with actual logins |
| Stale approval or concurrent revocation | Lock, reread and compare revision; no cached allows | Race tests for grants, publication, retries and revocation |
| Excess owner rights or future ACL drift | Small non-login owners, trusted path, exact manifests and default ACL review | Inspect every new signature, trigger dependency and pool after upgrades |
| Location disclosure via text, comments, images or historical joins | Curated fixed areas, coarse times, moderation, sanitized derivatives, no internal identifiers; recheck caches/events | Review visual landmarks, repeated observations and sensitive species with authorities |
| Audit failure or caller rollback | Atomic append; commit expected denials using safe result codes; sanitized independent sink for rolled-back failures | SQL can return a value before commit. Isolate broker, buffer until confirmed commit, discard on uncertainty. Require prior committed authorization if even broker access needs prior evidence |
| Insider or database owner edits history | No ordinary DML or trigger control, append-only trigger, audited reader and separate custody | Owner can change triggers; define external integrity checks, export review, retention, recovery and break-glass supervision |

## Approval and sequence

1. Review the [matrix](database-authorization-matrix.md) with founder, security and wildlife authorities. Decide login partitioning, service isolation, owner graph, approved signature/column manifests, public projection policy, RLS and migration operator model. No proposed role name or bundle is binding.
2. Decide credential remediation, authenticated transport, secret rotation, budgets, session proof and revocation, authentication verifier custody, delegation, audit attribution/retention and founder provisioning. Keep bootstrap supervised, out of HTTP and migrations; no automatic first-user elevation.
3. After approval, first implement **one** controlled IAM evaluation and its new verifier in isolation. Keep the 002 owner-only baseline check before the new step. Prove default denial, wrong identity, revocation races, TLS and failure handling before any deployment request.
4. Review zone governance/PostGIS, ranger evidence, disclosure, moderation, dispute handling, approved species/thresholds and expiration policies separately. Then implement and test each approved operation against its own matrix row, including DTO, concurrency and rollback tests. No rollout or runtime activation follows automatically.
