# WSN database architecture — integrated Milestone 002.1 proposal

Status: **Proposed**, 2026-12-14. None of ADR 001–008 is Accepted. This is documentation, not authority to migrate or change production behavior. The [Milestone 002 baseline](baseline-002/README.md) preserves prior text; [reconciliation](reconciliation-report.md) preserves verified live findings. Current proposed terminology below is consistent across [schema](schema.md), [dictionary](data-dictionary.md), [contracts](api-data-contracts.md) and [product requirements](../product/requirements.md). Conflicts have named founder gates, not silent resolutions.

## Verified state versus target

Milestone 002 observed PostgreSQL 17.12 ARM64 Alpine with only legacy identity.users, its eight columns/three indexes/update trigger, no ledger/PostGIS and a configured superuser role. No live inspection or platform change is repeated here. The other designed schemas are **proposals**, not existing relations. Strict TypeScript/Express/pg/ws foundation exists; current product endpoints and events do not. Exact build/volume/role findings remain in the report rather than being overwritten by a target diagram.

## Ownership and schemas

| Schema | Proposed responsibility | Decision |
| --- | --- | --- |
| ref | Species/risk/role catalog, versioned zone and corridor policies, public areas, versioned safety guidance, contacts | Extend existing entities; do not duplicate zones across geospatial/safety schemas |
| identity | Accounts, sessions/token families, visitor credentials, profile and preference data | Dedicated auth boundary; no public base-table grants |
| reporting | Admitted report headers, status/verification/comment/media processing history and moderation | No exact GPS columns or raw metadata JSON |
| sensitive | Exact report points, original media evidence and future emergency locations | Expands prior single-table rule for a clear sensitive-data boundary; ADR 005 |
| alerting | Safe warning projections, expiry policies, notifications, subscriptions and durable event delivery | Separate claimed report from published warning; outbox is new Phase 2 proposal |
| audit | Append-only operational/security evidence, including sensitive reads | No coordinate payload or bearer secret; audited retention exceptions |
| api | Explicit safe views and bounded operations | No tables-as-HTTP-entities; ADR 004 |
| tourism | Phase 3 operator/verification/member/QR ownership | Justified by organization review and membership lifecycle; not a copy of identity users |
| emergency | Phase 3 requests, transmissions, acknowledgements, dispatch/history | Different trust, integration and access lifecycle; precise response location still sensitive |

No separate geospatial or safety schema is proposed: versioned ref.geographic_zones and ref.safety_instructions cover current needs. No schema is created now. wsn_owner is a NOLOGIN base-object owner; runtime pools are restricted public/staff/auth and, when needed, worker/ingest roles. Narrow NOLOGIN API execution owners mediate base access. [ADR 001](decisions/001-database-roles.md) defines sequence/schema/function rights and credentials.

## Identity and authorization

Propose Node Argon2id with a dedicated wsn_auth pool; ordinary pools cannot retrieve verifiers or mint user sessions. Opaque access tokens map to live database sessions, so each protected operation derives its actor from a verified bearer credential, never an actor parameter or custom GUC. Staff requires both the SQL capability and a current scoped user permission. Admin does not imply exact-location access. Visitor tokens never resolve to staff identity. Auth credential compromise is a trust-boundary failure, not something a function hides. [ADR 002](decisions/002-authentication-boundary.md), [ADR 003](decisions/003-session-security.md) and F03 explicitly propose replacing the old JWT/database-password-comparison design.

Use filtered owner-context public views and narrow definer operations, not invoker views plus raw table permissions. Predicate enforcement includes publication state and expires_at; no caller can omit them. Each definer has trusted pinned search_path, qualified names, minimal owner privilege and explicit EXECUTE grants. [ADR 004](decisions/004-data-access.md) covers the audited path and residual risks.

## Report lifecycle and geospatial authority

1. Authenticate and reserve shared abuse budget; validate DTO without logging location/body. Source is derived from authenticated capability; camera/gallery is a separate untrusted provenance claim.
2. Use one approved immutable zone-policy bundle. Active valid human-area coverage is mandatory; protected/suppression coverage vetoes, including boundaries. Rule activation is serialized; submissions pin a bundle, and publication rechecks current suppression. A corridor is not automatically a permitted reporting area. Invalid geometry, missing rules or unavailable PostGIS fails closed. Return a generic denial, without a nearest-boundary oracle.
3. Persist an accepted header, exact point, matched version evidence, status history, and audit row atomically. **F01 is Accepted.** A community point outside an approved human reporting zone, or inside a protected or suppression zone, is rejected before insert and the rejected GPS is not stored. Overlap uses suppression. A ranger exceptional report is the only outside-zone write: authenticated staff identity, `report.submit_exception`, `reporting_purpose`, `admission_path = ranger_exception`, restricted visibility, and an audit row. That insert does not create a public alert. Publication later still follows the current safety policy.
4. Upload objects to private quarantine using scoped grants; inspect/strip/re-encode asynchronously, compare untrusted EXIF/device evidence and mark review result. Missing metadata alone is not rejection. Neither public nor staff header list contains exact fields.
5. Keep reported_danger_code distinct from assessed_danger_code. Review creates an immutable verification result and conditional lifecycle transition. Phase 1 proposed publication is staff-reviewed (F02); successful ingest is not publication.
6. Publish only an active safe projection with independent alert id, fixed approved public-area geometry/landmark, warning radius, approved text and policy-derived expiry. Group/review correlated reports to avoid movement reconstruction. Never publish protected/suppressed evidence or coordinate overrides. Historical reports with expired observation windows have no live alert.
7. Read path hides inactive/expired/withdrawn warnings even if a scheduler is delayed. Lifecycle jobs persist state/history and later emit post-commit events. Retention can remove a sensitive location while preserving report history, so report→location is 0..1 in the ERD.

Use geography(Point,4326) for exact positions and geography(MultiPolygon,4326) for zone/public-area boundaries; validate via geometry validity/SRID checks. ST_Covers includes boundaries; GiST supports zone/position queries. Projection to EPSG:32735 can support area construction, but coordinate rounding alone is not privacy. Public output is a curated area, not each report's independently snapped point. No real zone coordinates or named-location boundaries are fabricated in seeds.

## Time, corridors and safety content

Store event instants in UTC timestamptz. Treat EXIF local time without offset as uncertain, not UTC by assumption. Operational schedules explicitly use Africa/Harare, local weekday/time and effective date ranges; cross-midnight intervals belong to the start weekday and end next day. Seasonal rules are versioned date intervals, not implicit month arithmetic. No walking after 18:00 is an unapproved scoped advisory requiring an end time, authority and policy version (F10). Public corridor shapes are separately reviewed, never wildlife-tracking overlays.

Safety instruction identity is stable; immutable published versions have ordered steps, language, walking/cycling/driving mode, review/approval identity and valid dates. Only approved versions enter offline bundles. Warning lifetime is configurable by species/danger (F09); it is not a hardcoded 12-hour or 2-hour constant. [Dictionary](data-dictionary.md) defines time/provenance fields.

## Delivery, failure and deployment

Version-owned HTTP/WS DTOs call shared domain module interfaces. Database schema versions, HTTP versions and event versions are independent. Durable outbox/replay is proposed before Phase 2 delivery claims; cross-instance publication needs shared authorization/rate limits and durable fan-out, not local rooms or Redis Pub/Sub alone. Clients deduplicate and reconcile current state; no public historical wildlife replay. [ADR 008](decisions/008-http-realtime.md) and the dedicated specs define this.

PostGIS remains a required target, not an installed capability. [ADR 006](decisions/006-postgis-platform.md) investigates a pinned native ARM64 build without claiming a verified image. [ADR 007](decisions/007-migration-adoption.md) specifies empty/existing adoption paths, database/migrations location, checksums and deployment jobs. Preserve the original volume and legacy timestamps/status booleans; backup and restore rehearsal precede execution.

## Approval and acceptance

**F01 is Accepted** (Thando Mpofu, 2026-12-16) for community human-zone admission and the ranger exceptional workflow. [F02–F13](../product/requirements.md#founder-decision-queue) remain open. ADR 001–008 stay Proposed, including [ADR 005](decisions/005-location-privacy.md). [Security review](../product/security-review.md) and the [phase roadmap](../product/implementation-roadmap.md) still gate implementation. Accepting F01 does not authorize a migration, a role, or a running ingest path.
