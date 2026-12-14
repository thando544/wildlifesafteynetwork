# ADR 008 — HTTP API and Real-Time Event Security

Status: **Proposed**. Date: 2026-12-14. Decision owner: Thando Mpofu. No founder acceptance recorded.

## Context

Current runtime has health/index routes and a system.status-only WebSocket scaffold; no product endpoint/event is implemented.

## Problem statement

HTTP and WebSocket projections must preserve the same authorization/privacy policy across retries, reconnects, versions and multiple instances.

## Options considered

Broadcast database rows; separate per-version business logic; shared use cases with version-owned DTOs and delivery authorization. Recommend shared use cases and explicit projections.

## Recommended decision

HTTP v1 controllers/request/response schemas live in api/v1; future v2 has independent contracts/adapters, calls the same module interfaces and coexists at /api/v2. Database column changes never automatically change JSON. Breaking semantics require a new version; additive optional fields require compatibility tests. Deprecation needs published support/sunset policy and consumer review.

Events use independent event_version per type, event_id, occurred_at, stream cursor, public resource id and revision. Validate strict allowlisted payloads at publish and delivery. Only post-commit events may leave the database transaction: propose a durable outbox and replay retention before promising missed-event recovery. Public payloads derive solely from active public projections, not report rows. Staff/private events carry status/reference changes, never exact coordinates; sensitive details require fresh audited HTTP reads.

Authenticate WebSocket upgrades using a same-origin secure session cookie with CSRF/origin controls or a short-lived single-use upgrade ticket obtained via authenticated HTTP. Tickets are not query-string bearer tokens. Subscribe to server-resolved public-area, own-session or authorized staff scopes; client room strings do not grant membership. Revalidate session/permissions at subscribe and delivery; expiry/revocation closes or removes subscriptions.

At-least-once delivery; clients deduplicate event_id and ignore stale resource revisions. Cursors are scoped and opaque, not globally enumerable. Reconnect with backoff/jitter and bounded cursor replay; expired or invalid cursor requires a current HTTP snapshot. Snapshot watermark and event replay must close the snapshot/subscription race. Do not replay withdrawn historical wildlife payloads to public clients: current-state validation, tombstones and resync replace historical tracking.

Multi-instance deployment needs shared session/rate-limit state and outbox distribution with durable acknowledgments; Redis Pub/Sub alone is not replay storage. A PostgreSQL outbox is sufficient initially, with a broker adapter later. Backpressure, heartbeat, message/connection limits and duplicate delivery remain explicit transport behavior.

## Security implications

No raw GPS, EXIF, storage keys, internal actor ids or protected-zone match results in public events. Events cannot authorize a read. Public expiration/tombstones reveal only previously public warning ids, never protected reports.

## Operational implications

Document replay retention, lag, outbox poison-message handling, quotas and recovery. Delivery may be delayed; clients use expires_at and must not treat a missing event as safety assurance.

## Database implications

Propose alerting.event_outbox and delivery/replay metadata; use separate public-safe payloads and minimal private references. Do not serialize arbitrary entities or exact fields into JSON.

## Migration implications

Outbox is new, contradicting earlier deliberate deferral; enable only when durable real-time delivery is implemented in Phase 2. v1 and v2 projections may read shared domain tables.

## Testing requirements

Strict schemas, authorization across subscribe/delivery, revocation, cross-user rooms, replay cursor tampering, snapshot race, duplicate/out-of-order events, commit/rollback, broker loss and two-instance delivery.

## Rejected alternatives

Arbitrary room subscription; database row broadcast; bearer tokens in URL; exactly-once promises; Pub/Sub as durable replay; frontend filtering of sensitive fields.

## Open questions

F12 replay retention/quota budgets and shared storage; F13 API support windows and client compatibility policy.

## Approval requirements

Founder approves contracts, delivery guarantees and data classification before event implementation. See [HTTP specification](../../api/http-v1.md) and [WebSocket specification](../../api/websocket-v1.md).

Related: [decision register](README.md), [architecture](../architecture.md), [schema](../schema.md), [product requirements](../../product/requirements.md).
