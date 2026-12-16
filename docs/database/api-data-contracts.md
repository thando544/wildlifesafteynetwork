# Database-to-API contracts — Milestone 002.1 proposal

Status: **Proposed**. This document connects database operations to [HTTP v1](../api/http-v1.md) and [WebSocket contracts](../api/websocket-v1.md); those specifications own external DTOs. The [older API baseline](baseline-002/api-data-contracts.md) is preserved for comparison and is not the current proposal. No product route is implemented by this document.

## Layer ownership

Versioned controllers and request schemas belong to a future API. Shared use cases own policy. Repositories may call only database operations that a restricted login is allowed to run. HTTP v2 can reuse those use cases with different response shapes. Table names are not serialized to clients. Product module names do not require matching PostgreSQL schemas.

**D21 is Accepted.** The backend must not connect as a PostgreSQL superuser or database owner. Public and staff operations use separate, limited permissions. Clients never connect to PostgreSQL. Words such as "public pool" and "staff pool" in the table below describe that separation. They do not accept a role name, a grant list, a view, or a `SECURITY DEFINER` function. Those choices remain in Proposed ADR 001 and ADR 004. A security-invoker view does not protect rows when the caller can read the base table.

## Operation boundary

| Use case | SQL identity / surface | Atomic invariant | External projection |
| --- | --- | --- | --- |
| Public catalogs/active warnings | public pool, filtered owner-context views/bounded reads | Active/published/expiry filters cannot be omitted | PublicArea, PublicAlert, SafetyGuide, PublicContact |
| Registration/login/reset | auth-only functions, Node Argon2id | Credentials/version/session/token/audit updates as ADR002/003; no plaintext password in SQL | Generic acceptance or Session DTO; no hash |
| Own report submission | public pool, verified access token | F01 Accepted. Community admission requires a human zone and no suppression overlap. Rejected GPS is not inserted. Accepted community path writes report, exact point, hits, history, and audit, or rolls all of them back. verification_status starts provisional. assessed_danger_code stays null | SubmissionReceipt. No zone-match reason and no authority-verified claim |
| Provisional public warning | public pool after the publication decision commits | F02 Accepted. publish_provisional only when F01, suppression, fields, generalisation, media-if-supplied, and abuse checks passed. Inserts the decision and the alert together. Does not set verified | PublicAlert with assessment_state provisional and a notice that no wildlife authority has verified it |
| Ranger exceptional report | staff pool, `report.submit_exception` | F01 Accepted. Only a point that fails community admission. Requires purpose, restricted visibility, and audit in the same transaction. Does not insert a public alert | StaffReport. Publication remains a later policy decision |
| Attach media | scoped upload grant then media operation | Object upload outside SQL transaction; ownership/immutable hash + processing state; orphan cleanup | MediaReceipt; no original key/EXIF |
| Inspect original evidence / exact point | staff pool, permission+assigned case+reason | Buffer result; append audit and commit before releasing data | RestrictedLocation / RestrictedEvidence via HTTP only |
| Official review/publication | staff operation, verified session | Lock report; verify expected revision; history + assessed danger + eligibility/public area/expiry + audit | StaffReport or PublicAlert; no raw DB row |
| Community feedback | Verified account for writes | Active public warning lookup, no self-vote, one active vote | Aggregate/receipt; no internal report id |
| [F03 comments](../product/requirements.md#f03--community-comments-and-moderation) | Controlled public reads and authenticated writes | Require eligible public parent. Check author on edits/deletion; validate each new or edited body before release. Flags create cases without changing visibility. No writes to sighting verification, publication or expiration. | Anonymous reads: `published` only. Author receipt: `CommentReceipt` |
| Comment moderation | Separate staff access with explicit permission, enforced independently by database permissions under D21 | Commit action and audit (actor, timestamp, reason) together. Account ownership cannot authorise hide, remove or restore. | Restricted `ModerationCase` |
| Expiry/fan-out | worker identity | Conditional expiry/notification deduplication; Phase2 outbox in same transaction | Current-state event projection |
| Corridor/safety policy | authorized staff operations | Approval and immutable version activation + audit | Safe published advisory/version only |
| Visitor/QR/operator | visitor auth and bounded operations | Scope cannot resolve to user staff permissions; operator changes require membership/review | PublicVisitor/PublicOperator |
| Emergency request/dispatch | requester or scoped staff/provider operation | Durable request; independent transmission/ack/dispatch proof + history/audit | State/provenance receipt, no claimed dispatch absent evidence |

## Identifier and disclosure contracts

- Public warning IDs are distinct from internal report IDs. `/reports/:id/media` resolves an owner submission_ref; `/reports/:id/verifications` and `/comments` resolve a public alert ID. Routes document these namespaces explicitly. No public route accepts an internal report UUID as proof of ownership.
- Functions derive identity from a live opaque token/session, not from caller actor id, role flags, username or a custom setting. Anonymous reads cannot become authenticated writes. Session_user SQL capability is checked alongside end-user permission.
- Public warning geometry is independently curated and named warning_area; exact device/EXIF coordinates are input-only for community routes. Internal report/staff identifiers, private contacts, raw narrative, evidence, storage keys and precise history are absent from public DTOs.
- Database token hashes and verifiers never leave the trusted auth path. Auth errors and request/registration acceptance do not disclose account existence.

## Reviewed implementation requirements

Function signatures, execution owners and narrow grants must be reviewed before migration. Do not create a blanket dynamic api dispatcher. Private functions perform scoped lookup and return non-disclosing errors; public views own their filters. Audit insertion failure prevents sensitive output. Database logs/APM must suppress auth tokens and GPS parameters; do not log complete SQL argument values. All media access is rechecked against current eligibility; cached signed URLs need bounded lifetime/revocation handling.

Unit tests alone are insufficient: require actual-role SQL tests, transactional concurrency tests, DTO field-denial tests and v1/v2 compatibility fixtures. See [security review](../product/security-review.md). Original reconciliation findings are unchanged; nothing here maps legacy booleans to invented statuses or timestamps.
