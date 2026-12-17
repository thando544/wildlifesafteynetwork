# Wildlife Safety Network · Database architecture · Milestone 001

**Design proposal for review · 17 December 2026 · Victoria Falls, Zimbabwe.** No implementation authority. This directory is a parallel design for the reported native environment. It does not replace the Milestone 002/002.1 records or change an ADR. The milestone number is a project label, not a migration version.

**Recommendation:** start with a private report, not a public map entry. Admission permits storage; it does not permit distribution. A second, independently recorded decision can release a time-limited warning about a curated public area. Both the database and application must enforce those boundaries.

## Review map

1. This document: scope, evidence and boundaries.
2. [Entity relationships](002-entity-relationship-diagram.md) — four Mermaid views of one model.
3. [Data dictionary](003-data-dictionary.md) — authoritative proposed physical fields and constraints.
4. [Security and RBAC](004-security-and-rbac.md) — database capabilities, actor authority and founding setup.
5. [Spatial architecture](005-spatial-architecture.md) — native ARM64 options and admission policy.
6. [Functions and triggers](006-database-functions-and-triggers.md) — typed operation contracts, views and concurrency.
7. [Migration strategy](007-migration-strategy.md) — future approval and recovery gates.
8. [Testing strategy](008-database-testing-strategy.md) — isolated acceptance scenarios, not results.
9. [Open decisions](009-open-design-decisions.md) — alternatives, consequences and review owners.

## Evidence and conflicts

| Evidence | What it establishes | Design consequence |
| --- | --- | --- |
| Current founder brief | Native Apple Silicon macOS PostgreSQL 17.12, empty `wsn_dev`, database owner `wsn_owner`, restricted login `wsn_app` **as reported** | No connection was made. Server distribution, emptiness, effective grants, memberships and PostGIS availability/activation are not independently verified. Do not assume `public` is safe or application schemas exist. |
| [Historical reconciliation](../reconciliation-report.md), especially §§1–3 and the addendum, and [archived baseline](../baseline-002/README.md) | Earlier Docker/Alpine **`wsn-dev`** had legacy `identity.users`, a configured owner/superuser, no ledger and no PostGIS. | The similarly named targets are not interchangeable. Never point a fresh baseline at the legacy database. Preserve old data, including boolean flags, without inventing statuses, dates or past migrations. Docker is not a native prerequisite. |
| Untracked root `user.sql`, lines 1–7 | A role draft specifies `wsn_owner` with `LOGIN`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, `NOBYPASSRLS`. | This is neither a grant manifest nor evidence of execution. It differs from the non-login owner in [ADR 001](../decisions/001-database-roles.md). Never replay it or infer that `wsn_app` can access any table. |
| `apps/backend/package.json`, lockfile, `tsconfig.json`, `src/server.ts`, `src/routes/{index,health,users}.ts`, `src/server.js`, `src/server.d.ts` | Strict NodeNext TypeScript, Express and Postgres.js dependency. No current database adapter, entity models, application interfaces or migration tree. Router prefixes repeat; `/health/health` is static and `/users/users` is a stub. The generated source-side JS differs. | [Backend architecture](../../backend/architecture.md), [verification](../../backend/verification.md) and root README describe an earlier `pg` foundation, not proof of a working connection, readiness probe or current tests. `DB_*` keys and port exist as configuration names only; no values are used as evidence. |
| [Database architecture](../architecture.md), [catalog](../schema.md), [ERD](../erd.mmd), [dictionary](../data-dictionary.md) | Broader 002.1 design includes later ecosystems. Its ERD marks report assessed danger mandatory while its catalog makes it nullable; the catalog's two-state intake conflicts with its later combined status flow. | Make assessed danger optional until professional assessment. Separate intake, assessment, warning publication and warning expiry. No inferred legacy columns on a verified fresh target. |
| [Database/API mapping](../api-data-contracts.md), [HTTP](../../api/http-v1.md), [WebSocket](../../api/websocket-v1.md) | Contracts only. Older warning DTO/schema permit null expiry; the same catalog says no applicable policy means no publication. | Propose mandatory cutoff on any released alert; no approved lifetime means no release. Public DTOs can be narrower than storage. Keep internal, owner and public handles distinct. |

The approved [founder register](../../product/requirements.md#founder-decision-queue) and [decision index](../decisions/README.md) take precedence over obsolete drafts. **Only F01, F02, F03 and D21 are Accepted here.** ADR 001–008 and F04–F13 remain Proposed. Permission-based default denial and controlled final founder provisioning are explicit project requirements; this proposal does not approve role bundles, an administrator wildcard or a setup mechanism.

## Seven proposed boundaries

Data ownership below means responsibility for changes, not a login grant. Database ownership and execution identities are separate, as described in [004](004-security-and-rbac.md).

| Schema | Steward and owned facts | Dependencies and disclosure |
| --- | --- | --- |
| `identity` | Identity service: accounts, private profiles, session credentials, permission catalog, grants and revocations | User keys anchor reports, approvals and audit. Isolate verifier operations. Unlike the old `ref.roles` proposal, one authority owns RBAC rules and assignments; never infer authority from a profile. |
| `ref` | Wildlife and regional policy reviewers: regions, taxonomy, danger vocabulary, versioned perimeters, safe display areas, reviewed guides | Approvers reference identity. Reporting and alerting pin exact versions. Reference data is **not** generally public: authoritative perimeters are restricted. |
| `reporting` | Reporting and moderation teams: admitted claims, attachment status, assessment history, comments, cases and feedback | Depends on identity/ref; community children reference public alerts. All narratives private until separately approved. Base incident IDs stay internal. |
| `sensitive` | Evidence custodian: exact report locations, matched perimeters and original media metadata | References reporting and ref. Restricted reads require explicit scope and audit. Evidence can expire before the report without dropping the report. |
| `alerting` | Publication service: immutable evaluations, duration policy, current warning and transition history | Links one report to an approved area via its decision. No exact position, original object key or route history in public projections. |
| `audit` | Independent accountability: actor, request, operation, justification, resource and outcome | Human actor references identity. Controlled append only; no raw parameters, media, GPS or secrets. Business histories remain in their domains. |
| `api` | Access-policy owners: bounded database operations and approved read projections, **no tables** | Only application-facing database schema. Not the HTTP namespace. No client connection, arbitrary dispatcher or implicit export of future columns. |

This proposal contains **35 product tables**. One PostgreSQL database preserves transactional consistency. Module services in the Node.js monolith call explicit SQL through repositories; HTTP and future WebSocket adapters share policy and map to independent, versioned response types. No service may publish a database row directly.

## End-to-end invariants

1. **F01 — storage.** Resolve a live account. Evaluate human coverage and suppression across relevant policy bundles before any persistence. Suppression wins even on edges. A rejected community fix must not enter staging, request logs, retry records, caches or analytics. An authorised ranger exception requires the separate staff path, permission, purpose and atomic audit. It stays restricted. Neither path creates a warning.
2. **F02 — meaning and release.** Store `reported_danger_code` as a claim. Only a professional assessment changes `assessed_danger_code` and `verification_status`. A successful community safety evaluation can authorize clearly labelled provisional distribution; automation is not ZimParks, ranger or other official verification. Record the outcomes of required checks, including failures. `publication_status` and `expiration_status` belong to the warning. Withdrawal can precede expiry, and expiry never declares a report false.
3. **F03 — participation.** Anonymous users see only eligible public sightings, published comments and approved public reference content. Authenticated users may contribute. Revalidate edits, withhold uncertainty, audit interventions and leave a flagged comment visible unless an independent safety or moderator decision changes it. Community activity never performs assessment, publication or renewal.
4. **D21 — enforcement.** Independent application and PostgreSQL authorization, with separate public/staff capabilities. A verified account is not a database owner, and neither a database connection nor a client-supplied actor ID establishes end-user authority.

## Deliberate scope and operations

- The model covers the brief's core reporting, guidance, moderation and access paths. [Roadmap](../../product/implementation-roadmap.md) features such as corridors, notification delivery, replay/outbox, follows, QR visitors, tourism and emergency dispatch retain their prior proposal status. They are **not** hidden extra relations here. Anonymous browsing needs no visitor row. Do not enable later contracts until separately modelled and tested.
- Store event instants in UTC; local schedules use reviewed IANA region names. Start with ordinary tables and bounded keyset reads. Measure lock contention, p95 latency, actual GiST plans, growth and purge lag before adding partitioning or replicas. Do not serve permission, suppression or withdrawal decisions from stale replicas. Use privacy-safe counters, not raw request samples.
- Regional expansion adds approved policy versions and local guidance, not one schema per town. A new region needs complete overlapping-boundary review, explicit privacy/retention authority and an isolated rehearsal. Regional staff assignments and data residency remain review gates; adding a row does not confer cross-region powers.
- No retention clock, automatic publication threshold, official safety text or exact privilege bundle is authorized. Missing approved prerequisites disable the affected operation. Approving this design would still not authorize a connection, role change, extension install, migration or bootstrap.
