# 004 · Security and RBAC — Milestone 001

**D21 is Accepted.** The matrix, role names beyond the reported identities, token design, grants and implementation techniques below are proposals. No current privileges are asserted. See [decision register](../decisions/README.md), [security review](../../product/security-review.md) and [open choices](009-open-design-decisions.md).

## Separate three forms of authority

1. A PostgreSQL login limits which database operations a backend component can invoke. A mobile or web client never receives database credentials.
2. An authenticated application principal identifies the person. Proposed opaque session proof is resolved inside each protected database operation. Resolve the digest to an unexpired, unrevoked access token, its live session and an active user with the current credential version. Check absolute and idle deadlines at time of use. A submitted actor ID, application profile, request header, pool name or caller-set configuration variable is not proof.
3. A permission and resource check limits **what this person may do to this object now**. Verify again inside the controlled operation even if middleware already checked it. Missing proof, disabled role, stale version, unknown operation or ambiguous scope means deny. A worker has a separately authenticated service identity, never a pretend human reviewer.

An anonymous projection is explicitly allowlisted. All other capabilities default to denial. Service approval of content is not identity proof; a privileged SQL connection does not substitute for an end-user session.

## Proposed database access matrix

`wsn_owner` and `wsn_app` are reported names only. Other labels describe capabilities, not existing logins. Split runtime credentials by responsibility; do not let the public connection switch to a staff role.

| Principal | Intended privileges | Explicit exclusions |
| --- | --- | --- |
| `wsn_owner` | Database and product schema/base-object owner, preferably NOLOGIN after separate reconciliation | Never a backend credential. `user.sql` says LOGIN; confirm actual state before proposing a change. |
| `wsn_migrator` | Deployment-only login, no automatic owner inheritance; explicit controlled owner assumption during reviewed changes | No runtime use, public traffic, general role management or implicit extension provisioning |
| `wsn_app` | Candidate for public application path only: CONNECT, `api` USAGE, SELECT on named public views, EXECUTE on named community signatures | No staff, verifier, evidence, automation, administrative or base-table grants |
| Staff login | Separate CONNECT and `api` USAGE; only approved staff read/action signatures | No direct reports, raw evidence, token tables or automatic administrator access |
| Authentication login | Named verifier, account and session operations only | No wildlife privileges, general identity listing or blanket table grants |
| Safety/content services | Distinct logins for release evaluation, community screening and staff moderation. Each executes only its named operations, with human proof wherever required. | Cannot assert official assessment, human role or direct table access; no generic verdict writer |
| Evidence broker | Separate restricted connection for each approved evidence class; only its single-object read signature, plus scoped human proof | No generic staff pool, listing, export or direct base access |
| Maintenance worker | Bounded expiration and approved retention operations only | Cannot publish, impersonate a human or browse evidence |
| Projection and function owners | Separate NOLOGIN, non-superuser, non-table-owner principals. Only necessary schema USAGE and column-level reads, writes, sequence USAGE and helper execution for their individual operation | No membership for app logins, no BYPASSRLS, broad ownership, untrusted CREATE or grant options |
| Founding setup operator | Temporary, separately authorised final-setup capability | Not a running app pool, migration seed, permanent HTTP route or database superuser |

Use independently protected credentials, separate connection pools, verified transport appropriate to the host and explicit pool budgets. Never share an owner URL as a fallback. A process holding multiple credentials remains a common trust boundary: privilege separation limits each connection but cannot fully isolate a compromised process. Consider separating sensitive workers operationally before wider rollout.

### Object and grant rules

- Inventory effective grants first, including database CONNECT/TEMP, schema CREATE/USAGE, ownership, default privileges, extension objects, role inheritance, SET and ADMIN options. Restrict defaults to approved principals only. No runtime superuser, owner, database/role creation, replication, bypass or membership chain to a privileged identity. `NOINHERIT` alone does not prevent assuming another role.
- For `identity`, `ref`, `reporting`, `sensitive`, `alerting` and `audit`, give runtime logins neither schema access nor direct table, column, sequence or helper rights. In `api`, grant **USAGE, never CREATE**, and enumerate exact signatures or view SELECT. Never grant all future routines. Include schema-qualified extension types/functions only for the execution identities needing them; ordinary DTOs use built-in types.
- Remove implicit `PUBLIC` routine EXECUTE for every creating identity at the appropriate **global default** scope; a schema-specific default cannot undo a global grant. Revoke existing unintended grants explicitly. Create, assign ownership, revoke and grant in one transaction before exposure. Secure database and `public` schema defaults, including untrusted object creation. Recheck after upgrades. No product installer may alter extension internals.
- A view runs base privilege checks as its restricted owner by default. Use explicit column lists, non-updatable read projections, a security barrier where filtering matters and SELECT only. Security barriers do not repair base grants. A `security_invoker` view requires caller privileges and cannot conceal rows the caller can access independently. Do not depend on caller-supplied WHERE clauses.
- Prefer invoker logic inside trusted scopes. For necessary `SECURITY DEFINER` operations use a distinct minimally privileged owner, schema-qualified relations, operators and functions, fixed trusted `search_path` with `pg_catalog` first and `pg_temp` explicitly last, no writable intermediate namespace, no unbounded dynamic SQL, no overload ambiguity. Validate inputs and permissions before accessing restricted resources. Use `session_user` for the authenticated connection, not the changed `current_user`, and separately resolve the human. Require dedicated backend logins rather than a shared proxy identity. Do not return base row types.
- RLS can supplement, not replace, scoped operations. Initially avoid policies depending on request-local actor variables or one shared database username. Consider RLS for regional assignments only after a trusted, transaction-bound context exists. Test actual view/function owner semantics, policy composition, `FORCE ROW LEVEL SECURITY` where justified and owner/BYPASSRLS exceptions. Nothing here approves an RLS policy.

## Application permission resolution

Join `identity.user_roles` (unrevoked) to enabled `identity.roles`, `identity.role_permissions` and `identity.permissions`. A person can have several bundles; use the union of explicit allows, then **intersect** with account state, connection capability, ownership, approved region, assignment, purpose and resource lifecycle. No matching allow means deny; a safety veto always wins. Do not infer power from the highest rank, a name like “administrator”, an organization or a public profile.

| Operation | Required boundary; capability names are candidates unless mandated |
| --- | --- |
| Browse | Only current warning, approved area/guide/species and published-comment projections; anonymous permitted |
| Community write | Live account, allowed authenticated action, eligible parent or own resource; authors cannot moderate or change assessment |
| Ranger exception | Authenticated authorised ranger, staff path, `report.submit_exception`, operational jurisdiction, valid negative community test, purpose and committed audit; never automatic release |
| Assessment and publication | Professional `report.verify` with assigned case is separate from `alert.publish_manual` and from the automated safety service |
| Comment moderation | Explicit `moderation.review`, current case assignment and revision; no implicit investigation access |
| Sensitive investigation | Independent `report.read_sensitive_location` or `report.read_media_evidence`, assigned matching open investigation, fresh proof, controlled purpose and successful audit. No list or bulk mode. |
| Account administration | Account management, role delegation, permission-catalog changes and audit reading are different powers. Require an explicit grantable subset and conflict-of-interest checks. No self-grant or implicit evidence access. |

The proposed first jurisdiction is Victoria Falls. Case assignments bind to their actual target; a comment case cannot authorize reading the parent GPS. Require separately reviewed region-scoped grants before enabling additional jurisdictions; an unscoped permission must never mean worldwide authority.

**Revocation:** lock the grant set and its policy version consistently with each privileged operation, or serialize policy changes using a shared/exclusive authorization lock. Re-read after acquiring the lock. End a grant episode, record actor, reason and time, evict cached decisions, invalidate affected sessions where required and reauthorize active subscriptions. No long-lived token entitlement snapshot is authoritative. Already committed deliveries cannot be recalled. For database credential revocation also withdraw membership paths and drain existing connections; disabling new logins alone is insufficient.

## Sensitive evidence and audit

1. Resolve connection and verified session, current operation permission, target assignment and justification. Validate retention/hold and whether the case still permits this use. A hold does not confer access.
2. Use a single-object routine, append the audit in the transaction and buffer the result in a restricted service. No streaming. Release only after confirmed commit; on failure or unknown outcome discard the result. SQL cannot force a caller to commit after seeing a result. **Do not grant that routine to the ordinary staff pool**: use a separately isolated, audited evidence broker. If the threat model requires independent proof before even the broker receives data, require a prior committed authorization receipt and separately reviewed single-use redemption design before enabling reads.
3. Denials use generic responses. Expected denials return a safe status that permits the denial record to commit; exception rollback also rolls back in-transaction audit. Record failed attempts separately through a protected, sanitized operational channel. No credentials, query binds, device points, EXIF, raw narratives or storage links in logs, audit, traces or error telemetry.
4. Record grants, assessment, case assignment, moderation, sensitive reads, release/withdrawal, evidence deletion and audit exports. Human actions include the actual actor; services include a stable service identity. Require reason, target, outcome, request and UTC time. Audit readers are scoped and audited. Separate archival custody and tamper-evident exports require review; append-only grants cannot constrain the database owner.

The contact number belongs to the private profile. Keep originals in private storage with lifecycle controls matching database evidence. Purge object, EXIF, point and inferred zone matches under approved policy; reconcile retries and backups. Never treat soft deletion or a hidden public comment as proof of complete erasure.

## Administrative separation and final setup

- **Normal administrators:** explicit application capabilities; no owner rights or implicit exact-GPS privilege.
- **Engineering:** source, sanitized diagnostics and isolated synthetic test data. No routine production data browsing. Deployment duties use the separate migration identity.
- **Evidence custodians:** limited case-bound investigation, independent of account administration.
- **Emergency recovery:** separately approved, time-bounded operator access under independent oversight with reason, external audit and post-event review. It is not a permanent application permission or a shortcut for customer support.
- **Founding Super Admin:** only after the system is complete, approved permission catalog exists, recovery is tested and named founder identity is verified out of band. Propose a supervised one-time setup outside public HTTP, serialize concurrent attempts, require no previous completed bootstrap (including revoked founder history), bind one verified account to an explicitly approved bundle and commit grant and audit together. Disable the setup capability immediately. Failure leaves no active partial grant. Reassignment and lost access follow recovery review, not bootstrap replay. No default password, first-registrant promotion, migration seed, PostgreSQL superuser or unrestricted GPS grant. Bundle, witnesses, durable completion marker and recovery procedure remain open.

References: PostgreSQL 17 [privileges](https://www.postgresql.org/docs/17/ddl-priv.html), [role membership](https://www.postgresql.org/docs/17/role-membership.html), [default privileges](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html), [view semantics](https://www.postgresql.org/docs/17/sql-createview.html), [safe definer functions](https://www.postgresql.org/docs/17/sql-createfunction.html), [row security](https://www.postgresql.org/docs/17/ddl-rowsecurity.html).
