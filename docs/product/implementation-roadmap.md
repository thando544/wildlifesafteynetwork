# WSN implementation roadmap — proposed gates

Status: **Proposed**, Milestone 002.1. No work below is authorized merely by appearing here. **F01, F02, F03 and D21 are Accepted.** F01 is community human-zone admission and the ranger exceptional workflow. F02 is labelled provisional publication and separate danger, verification, publication, and expiration fields. F03 covers Phase 2 comments and moderation. D21 is database privilege separation: the application must not connect as a superuser or database owner. All ADRs remain Proposed. [F04–F13](requirements.md#founder-decision-queue), F02's unresolved thresholds, and the still-unapproved role names and grants still precede implementation. Documentation is not an API and not deployed functionality.

## Foundation prerequisites (before Phase 1)

1. Founder reviews ADR 001–008 and the still-open decisions F04–F09 and F12–F13, plus the unresolved F02 parameters and legacy mappings. F01 and the accepted part of F02 are not substitutes for those reviews. Assign wildlife-policy, security, and operations reviewers.
2. Select an exact maintainable native ARM64 PostgreSQL17/PostGIS3.5 candidate, verify source/image provenance, back up and rehearse restore while preserving the original volume. No platform change and schema conversion in one blind step.
3. D21 is already Accepted as a principle. Still approve the exact migration, owner, and runtime identities, their grants, and the verified baseline fingerprint. Build and test separate empty and legacy adoption paths. No fabricated historical ledger or boolean mappings.
4. Implement controlled migrations only after separate execution authorization. Tests must reject partial or mismatched legacy state, preserve UUIDs and timestamps, and prove the application connection is not a superuser or database owner.
5. Implement approved auth/session/shared limiter boundary and actual-role privilege tests. A functional login is not permission to enable sensitive location publication.

## Phase 1 — Core Safety MVP

Requirements PR01–07, PR09, PR11, PR15–16. F01 Accepted: community reports only inside approved human zones; suppression wins on overlap; rejected community GPS is not stored. Ranger exceptional reports outside those zones require `report.submit_exception`, a purpose, and audit, and they do not automatically publish. F02 Accepted: an eligible community sighting may publish a provisional warning after the automated safeguards, labelled so it does not imply authority verification. Reported danger, assessed danger, verification, publication, and expiration stay separate. Also in this phase: camera and gallery upload, delayed evidence classification, restricted exact and EXIF storage, safe derivatives, public warning areas, and reviewed walking, cycling, and driving cards. Validity periods are not approved yet.

Persistence: ref catalogs/zone-policy versions/public areas/guides/expiry policies; approved identity/session tables; reports/locations/media/evidence/checks/status/official verification; basic report/media moderation cases and assignments; active alerts; audit. No need for comments, operator, emergency or sensor tables to ship Phase1. Phase1 moderation cases omit the later comment-target FK until Phase2; visitor/operator recipient columns/FKs wait for Phase3. Preserve named referential dependencies rather than creating later tables only to satisfy placeholders.

HTTP: reports/own receipts/media; active alerts/public zones/safety guides/public contacts; auth/session operations; scoped staff reports/review/publication/location reads; basic moderation/audit. Public realtime wildlife events are not a Phase1 requirement; existing system.status scaffold remains distinct. Expiration filtering and a reliable state transition job are required now, even if the lifecycle UI comes later.

Tests and gates: outside-human and protected overlap fixtures, including a point that sits in both and must be rejected for a community caller with no stored GPS; holes, invalid polygons, and geospatial outage; a ranger exception that persists only with permission, purpose, and an audit row and that creates no public alert; a staff caller without `report.submit_exception` who is refused; spoofed device, EXIF, and capture clocks; missing EXIF and historical age; public exact-field denial; derivative GPS and visual leak review; report and media idempotency and rollback; review concurrency; role and actor spoofing; audit-commit failure; an old observation that cannot renew TTL; expiry at read time when the scheduler is delayed; approved guide offline expiry; restore and least-privilege tests. No real protected polygon is invented; the wildlife authority supplies and reviews sources. Release still needs the unresolved F02 parameters, F05, F09, and qualified guidance approval. F01 and the accepted provisional-warning rule do not by themselves authorize the release. No API is implemented by this roadmap.

## Phase 2 — Community and Corridors

Requirements PR08, PR10, PR15 and full lifecycle UX for PR07/09. Still-here/moved-away history, comments/moderation/abuse controls, corridor overlays, local-time/seasonal restrictions, consented public-area subscriptions or foreground proximity, and recoverable real-time updates. Comments/votes do not auto-publish locations or extend warning life.

Persistence: community_verifications, comments, comment-target moderation, corridor_rules/warning_instances, user subscriptions/notifications and event_outbox. Add outbox atomically to relevant operations; design durable per-consumer/replay progress before multi-instance delivery. Approve shared rate-limit storage and quotas. No raw user-location history is necessary for foreground proximity; background area subscriptions contain only a chosen safe area.

Backend [F03](requirements.md#f03--community-comments-and-moderation): implement public comment reads, authenticated posting and author edits/deletion, automated checks, flag cases and audited moderator actions. Other HTTP work: community verification, corridors, subscriptions, staff corridor publication and realtime tickets. Events: report.created, alert.published/expired, report.verification.updated, corridor.warning.activated/deactivated, safety.proximity.warning.

Tests/gates: one current vote under race, self-vote denial, coordinate/landmark/encoded-location abuse, immediate publication versus `pending_review` on creation and edit, moderation assignment/appeal policy, overnight/weekday/season endpoints in Africa/Harare, policy-version retirement, stale offline advisories, consent revocation, replay/snapshot race and cursor binding, duplicate/out-of-order/outbox failure and two-instance fan-out, no public movement history. F10/F12 approval is mandatory; “no walking after18:00” remains an advisory proposal until an authority approves scope/content.

## Phase 3 — Tourism and Ecosystem Integration

Requirements PR12–14. Public QR onboarding, lightweight visitors, operator profiles/verification/membership/subscriptions, emergency authority integrations and ranger dispatch workflows.

Persistence: tourism entities, visitor sessions and optional Phase3 recipient/FK extensions to subscriptions/notifications; emergency requests/transmission attempts/dispatch/history and sensitive emergency locations. Separate emergency transport from acknowledgement/dispatch, with idempotency and authenticated callback proof. Device push registration and provider credentials require a scoped integration design, not arbitrary JSON columns or imagined providers.

HTTP: QR/visitor sessions/operators/operator subscriptions, assistance requests and own state, staff dispatch. Event: dispatch.status.updated, private only. No visitor staff permission or unverified-operator ranger authority. Staff GPS read scope for emergency remains distinct from wildlife investigation.

Tests/gates: QR tampering/retirement and no secrets, visitor expiration/scope isolation, operator verification expiry/revocation, membership IDOR, recipient authorization, provider duplicate/reordered callbacks and retries, transmission failure not acknowledged, acknowledgement not dispatch, manual confirmation attribution, consented emergency location protection, revocation/audit/retention, operator/public offline-safe content. F11 approval and actual authority agreements/confirmed integrations are required before claiming any response service exists.

## Cross-phase delivery and acceptance

Each phase requires approved migration diffs/grants, rollback/restore rehearsal, actual-role integration tests, HTTP/WS DTO compatibility checks, operational dashboards without sensitive data, failure recovery runbooks and explicit founder acceptance. Acceptance records distinguish tested functionality, deployment, and documented proposals. No automatic commit, image substitution, role provisioning or migration is authorized by this roadmap.
