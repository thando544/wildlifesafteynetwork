# WSN real-time contracts — proposed event version 1

Status: **Proposed design contract**, Milestone 002.1. None of the product events below is implemented. Nothing here registers an event or opens a room. [ADR 008](../database/decisions/008-http-realtime.md), [HTTP DTOs](http-v1.md) and [privacy ADR](../database/decisions/005-location-privacy.md) govern implementation.

## Authentication and commands

Transport proposal: same HTTP server, `/api/v1/ws`, subprotocol `wsn.events.v1`. Authenticate using a Secure/HttpOnly same-origin session cookie with strict Origin/CSRF controls, or a single-use 30-second upgrade ticket obtained from POST /api/v1/realtime/tickets and carried in an explicitly defined subprotocol credential slot. Strip that slot from handshake/proxy logs and do not echo the credential as negotiated protocol. Never put bearer tokens in URLs. Ticket binds session, permitted origin and protocol, not a client-asserted staff role. Upgrade consumes it atomically. Native origins need an explicit client policy; absence of Origin is not authentication. Anonymous users read HTTP; authenticated user sessions use public-safe rooms in Phase 2, visitor tickets only in Phase 3.

Commands are strict closed JSON, maximum4KiB; no arbitrary room SQL or unchecked string wildcard:

| Command | Schema | Authorization/result |
| --- | --- | --- |
| subscribe | {command_id:UUID,type:"subscribe",scope:{kind:"area",code:slug}|{kind:"own"}|{kind:"staff_case",case_id:UUID},cursor?:opaque} | Resolve area to approved published area; own binds actual session; staff_case requires current permission+assignment. Reply {command_id,accepted:boolean,cursor?:opaque,error_code?:string}. Never reflect internal room ids |
| unsubscribe | {command_id:UUID,type:"unsubscribe",subscription_id:opaque} | Only that connection's server-issued subscription; idempotent |
| proximity.check | {command_id:UUID,type:"proximity.check",position:{latitude:finite[-90,90],longitude:finite[-180,180],accuracy_meters?:finite[0,10000]},mode:walking/cycling/driving} | Foreground user/visitor opt-in only. Transient personal position, not wildlife report data; no storage/logging/replay. Compare approved public areas/corridor advisories; emit private safe warning or {command_id,status:"no_current_warning"}. This is not proof of safety |
| heartbeat | WebSocket protocol ping/pong | No business payload; bounded dead-peer cleanup |

Subscription acknowledgement includes subscription_id and a snapshot/replay watermark; this is transport metadata, not an event. Invalid schema400-equivalent error frame; unauthorized scope returns generic SUBSCRIPTION_DENIED. Rate abuse closes1008, authentication expiry/revocation1008, shutdown1001, temporary overload1013. Do not send coordinates or object-existence details in errors.

## Envelope and versions

Every business event uses this closed object:

```json
{
  "event_id": "00000000-0000-4000-8000-000000000001",
  "type": "alert.expired",
  "event_version": 1,
  "occurred_at": "2026-12-14T12:00:00Z",
  "cursor": "opaque-audience-bound-cursor",
  "resource_id": "00000000-0000-4000-8000-000000000002",
  "resource_revision": 3,
  "data": { "alert_id": "00000000-0000-4000-8000-000000000002", "expired_at": "2026-12-14T12:00:00Z" }
}
```

UUID event_id deduplicates redelivery. resource_revision is positive monotonic per resource. occurred_at is server event time, not exact animal-observation time. cursor is opaque, signed and audience/filter/version-bound; do not expose a globally enumerable internal sequence. `cursor:null` is allowed only for transient safety.proximity.warning, explicitly non-replayable. No arbitrary metadata bag, actor id, report row, storage key or raw EXIF is allowed. Payloads must match exact registered type+event_version+audience variants; unknown keys are rejected at production and delivery.

HTTP API version and event_version evolve independently. A new incompatible payload is event_version2; explicit subscription negotiation/adapter selection supports old clients during the approved window. Unknown future types are ignored/resynced by clients, not interpreted as a new security capability. Shared domain use cases do not import v1 DTOs. Outbox schema changes do not automatically change event schema.

## Event contracts

Named PublicAlert/PublicArea/CorridorAdvisory/FeedbackSummary/AssistanceReceipt types are the closed definitions in HTTP v1. They cannot be augmented with entity fields. Public means safe for public disclosure, not that a WebSocket is unauthenticated. Staff/private variants have explicit non-public destinations and cannot share a public outbox payload.

| Type / version | Exact data fields | Audience and permission | Trigger / phase |
| --- | --- | --- | --- |
| report.created /1 | Own: {submission_ref:UUID,status:"submitted"}; staff: {report_ref:UUID,status:"submitted"} | Own submitting session only, or staff assigned/authorized triage scope. No public broadcast; staff report_ref is internal and R-classified | After admitted report transaction commits; Phase2 |
| alert.published /1 | {alert:PublicAlert} | Subscribed approved public-area room; public-safe projection only | After approved publication commit; Phase2. Replay only while still active and unexpired |
| alert.expired /1 | {alert_id:UUID,expiration_status:"expired",expired_at:Time} | Public-area subscribers previously eligible for that warning. Tombstone only. No location or history | Natural expiry only. Does not set verification and does not mean the report was false. Phase 2. Contract only; no socket server exists |
| alert.withdrawn /1 | {alert_id:UUID,publication_status:"withdrawn"} | Same safe audience. No reason text, zone name, or coordinate | Publication withdrawal. Does not change expiration_status or assessment_state. Phase 2. Contract only |
| report.verification.updated /1 | Public official: {alert_id:UUID,assessment_state:provisional/verified}; own: {submission_ref:UUID,verification_status:provisional/verified} | Public variant only for a published alert. Own copy only for the reporter. No verifier identity, agency name, notes, or internal report id | Authorised assessment only. Community feedback must not be emitted as this type. Phase 2. Contract only |
| corridor.warning.activated /1 | {warning_id:UUID,advisory:CorridorAdvisory,expires_at:Time} | Approved public-area/corridor subscription | Active evaluated interval from approved rule version; Phase2 |
| corridor.warning.deactivated /1 | {warning_id:UUID,deactivated_at:Time,reason:ended/withdrawn} | Same safe audience; no policy internals | Interval end/retirement; Phase2 |
| safety.proximity.warning /1 | {warning_id:UUID,area:PublicArea,mode:Mode,guide_code:string,message:string,expires_at:Time} | Private originating authenticated/visitor connection only; no device position or detailed route | Foreground opted-in check against public-safe warnings. Transient, cursor null, no replay persistence; Phase2 (visitor Phase3) |
| dispatch.status.updated /1 | Requester: {assistance:AssistanceReceipt}; staff: {dispatch_ref:UUID,status:proposed/confirmed/en_route/arrived/completed/cancelled,revision:integer} | Request owner's session/visitor only, or current staff emergency.dispatch+assignment. Never public-area rooms | Proven committed transition only; Phase3; no assumption of provider receipt |

`resource_id` for own report events is submission_ref; for public report-verification it is alert_id; for private dispatch it is the request public_ref or staff dispatch_ref matching the variant. No mixed audience event may contain both. `report.created` does not imply a public alert. `safety.proximity.warning` cannot reveal that a protected report exists; it operates only on already approved public advisory state.

## Transaction, deduplication and replay

Persist durable events in a transactional outbox with domain change. Dispatcher publishes only committed rows, retries with the same event_id and records progress; at-least-once delivery, never exactly-once. Event registration must validate allowable source and audience, not merely JSON shape. Staff content is reauthorized on each delivery. Public replay resolves against current publication state and privacy policy, discarding stale payloads; do not expose expired/withdrawn wildlife history as a tracking feed.

Clients deduplicate event_id, ignore lower/equal resource revisions, and treat gaps as a need for current HTTP state. Proposed replay retention24h is a transport upper bound, not permission to expose24h wildlife history. Stream cursor proves position only, not authorization. Replay expires with session or role change. Unknown/expired cursor returns RESYNC_REQUIRED with a safe snapshot route, never silently misses events.

Snapshot race protocol: server establishes an audience-bound watermark, buffers subsequent eligible events, returns/references an HTTP snapshot evaluated at that watermark, then drains events newer than the watermark. The implementation must supply a consistent database read/cursor ordering strategy (e.g. snapshot transaction plus commit-ordered stream sequence); timestamp ordering alone is insufficient. Test updates that commit during snapshot. On connection loss client reconnects with exponential backoff/jitter and last cursor; any ambiguity falls back to a new current snapshot.

Withdrawal/media removal must not wait for TTL: proposed transport control `resync_required` with {reason:"state_changed"} invalidates the affected public subscription without leaking a private cause. The client clears cached warnings for that subscription and fetches current active state; explicit alert.withdrawn can be added only as a separately versioned contract. Public GET/media proxy enforce current state regardless of client behavior. Offline clients expire by expires_at and mark data stale; previously delivered data cannot be remotely guaranteed erased.

## Quotas, lifecycle and cross-instance delivery

Proposed configurable budgets: upgrade10/min/IP+subject, max3 concurrent connections/subject, 20 commands/10seconds/connection, subscribe10/min/subject, max10 public-area subscriptions/connection, proximity check1/10seconds/session, outbound queue64KiB before backpressure/1013. Staff scopes have separately reviewed budgets. Count invalid subscriptions and denied probes. Shared atomic per-user/IP quotas across instances are required; local socket caps are resource protection only.

Heartbeat every30seconds, terminate after missed pong; shutdown closes1001 then terminates within a bounded grace period. Authenticate again on reconnect, reauthorize scope at delivery and invalidate on session/role revocation; no long-lived unchecked permissions. No Redis deployment is introduced now.

One instance can dispatch a PostgreSQL outbox. Multiple instances need shared fan-out with per-consumer acknowledgement or a durable broker, shared authorization revocation and room scope mapping. Do not have workers mark one event globally delivered after only one node receives it. Redis Pub/Sub alone loses disconnected consumers and cannot implement replay. Select durable distribution and persist consumer/replay progress before enabling multiple instances; schema/job details are an implementation gate under F12.

## Required verification

Strict payload negative tests (GPS, EXIF, actor ids, storage keys, unapproved nested fields); publish versus rollback; duplicate/out-of-order messages; authorization before replay and after revocation; private audience isolation; malicious scopes/cursors; snapshot race; lost acknowledgments; two-node fan-out; no historical wildlife replay; slow-consumer/resource limits; delayed scheduler still hides expired alerts; dispatch event requires actual evidence. No WebSocket test was executed for these proposed events in this documentation milestone.
