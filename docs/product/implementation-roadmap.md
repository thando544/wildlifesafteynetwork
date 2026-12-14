# WSN implementation roadmap — proposed gates

Status: **Proposed**, Milestone 002.1. No work below is authorized merely by appearing here. All ADRs remain Proposed; [founder decisions](requirements.md#founder-decision-queue) and [security review](security-review.md) precede implementation. Documentation is not deployed functionality.

## Foundation prerequisites (before Phase 1)

1. Founder reviews ADR001–008, F01–F09/F12–F13 and unresolved legacy mappings; assign wildlife-policy/security/operations reviewers.
2. Select an exact maintainable native ARM64 PostgreSQL17/PostGIS3.5 candidate, verify source/image provenance, back up and rehearse restore while preserving the original volume. No platform change and schema conversion in one blind step.
3. Approve dedicated migration/owner/runtime identities and verified baseline fingerprint. Build and test separate empty and legacy adoption paths. No fabricated historical ledger or boolean mappings.
4. Implement controlled migrations only after separate execution authorization. Tests must reject partial/mismatched legacy state, preserve UUIDs/timestamps and deny app superuser/owner privileges.
5. Implement approved auth/session/shared limiter boundary and actual-role privilege tests. A functional login is not permission to enable sensitive location publication.

## Phase 1 — Core Safety MVP

Requirements PR01–07, PR09, PR11, PR15–16. Human-zone geofencing; protected-zone veto; community reporting; camera/gallery upload and delayed evidence classification; restricted exact/EXIF storage and safe derivatives; separate reported/assessed danger; independently approved public warning areas; configurable expiration; reviewed walking/cycling/driving safety cards; essential public/staff boundaries.

Persistence: ref catalogs/zone-policy versions/public areas/guides/expiry policies; approved identity/session tables; reports/locations/media/evidence/checks/status/official verification; basic report/media moderation cases and assignments; active alerts; audit. No need for comments, operator, emergency or sensor tables to ship Phase1. Phase1 moderation cases omit the later comment-target FK until Phase2; visitor/operator recipient columns/FKs wait for Phase3. Preserve named referential dependencies rather than creating later tables only to satisfy placeholders.

HTTP: reports/own receipts/media; active alerts/public zones/safety guides/public contacts; auth/session operations; scoped staff reports/review/publication/location reads; basic moderation/audit. Public realtime wildlife events are not a Phase1 requirement; existing system.status scaffold remains distinct. Expiration filtering and a reliable state transition job are required now, even if the lifecycle UI comes later.

Tests/gates: outside-human/protected boundary overlap fixtures, holes/invalid polygons and geospatial outage; spoofed device/EXIF/capture clocks; missing EXIF and historical age; public exact-field denial; derivative GPS/visual leak review; report/media idempotency and rollback; review concurrency; role/actor spoofing; audit-commit failure; old observation cannot renew TTL; expiry at read time when scheduler delayed; approved guide offline expiry; restore and least-privilege tests. No real protected polygon is invented; wildlife authority provides/reviews sources. Release needs F01/F02/F05/F09 and qualified guidance approval.

## Phase 2 — Community and Corridors

Requirements PR08, PR10, PR15 and full lifecycle UX for PR07/09. Still-here/moved-away history, comments/moderation/abuse controls, corridor overlays, local-time/seasonal restrictions, consented public-area subscriptions or foreground proximity, and recoverable real-time updates. Comments/votes do not auto-publish locations or extend warning life.

Persistence: community_verifications, comments, comment-target moderation, corridor_rules/warning_instances, user subscriptions/notifications and event_outbox. Add outbox atomically to relevant operations; design durable per-consumer/replay progress before multi-instance delivery. Approve shared rate-limit storage and quotas. No raw user-location history is necessary for foreground proximity; background area subscriptions contain only a chosen safe area.

HTTP: community verification/comment/abuse, corridors, subscriptions, staff corridor publication and realtime tickets. Events: report.created, alert.published/expired, report.verification.updated, corridor.warning.activated/deactivated, safety.proximity.warning.

Tests/gates: one current vote under race, self-vote denial, coordinate/landmark/encoded-location abuse, pending-after-edit, moderation assignment/appeal policy, overnight/weekday/season endpoints in Africa/Harare, policy-version retirement, stale offline advisories, consent revocation, replay/snapshot race and cursor binding, duplicate/out-of-order/outbox failure and two-instance fan-out, no public movement history. F10/F12 approval is mandatory; “no walking after18:00” remains an advisory proposal until an authority approves scope/content.

## Phase 3 — Tourism and Ecosystem Integration

Requirements PR12–14. Public QR onboarding, lightweight visitors, operator profiles/verification/membership/subscriptions, emergency authority integrations and ranger dispatch workflows.

Persistence: tourism entities, visitor sessions and optional Phase3 recipient/FK extensions to subscriptions/notifications; emergency requests/transmission attempts/dispatch/history and sensitive emergency locations. Separate emergency transport from acknowledgement/dispatch, with idempotency and authenticated callback proof. Device push registration and provider credentials require a scoped integration design, not arbitrary JSON columns or imagined providers.

HTTP: QR/visitor sessions/operators/operator subscriptions, assistance requests and own state, staff dispatch. Event: dispatch.status.updated, private only. No visitor staff permission or unverified-operator ranger authority. Staff GPS read scope for emergency remains distinct from wildlife investigation.

Tests/gates: QR tampering/retirement and no secrets, visitor expiration/scope isolation, operator verification expiry/revocation, membership IDOR, recipient authorization, provider duplicate/reordered callbacks and retries, transmission failure not acknowledged, acknowledgement not dispatch, manual confirmation attribution, consented emergency location protection, revocation/audit/retention, operator/public offline-safe content. F11 approval and actual authority agreements/confirmed integrations are required before claiming any response service exists.

## Cross-phase delivery and acceptance

Each phase requires approved migration diffs/grants, rollback/restore rehearsal, actual-role integration tests, HTTP/WS DTO compatibility checks, operational dashboards without sensitive data, failure recovery runbooks and explicit founder acceptance. Acceptance records distinguish tested functionality, deployment, and documented proposals. No automatic commit, image substitution, role provisioning or migration is authorized by this roadmap.
