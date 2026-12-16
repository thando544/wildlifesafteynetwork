# Milestone 002.1 security and consistency review

Status: **Proposed recommendations / unresolved approvals**. No live security controls are claimed. [Milestone 002 report](../database/reconciliation-report.md) remains the source of verified live facts, and its original text is preserved unchanged with an addendum.

## Requirement threat review

| Area | Proposed control | Residual risk / required test / decision |
| --- | --- | --- |
| Public vs staff | Separate restricted pools, live token-derived actor, assigned-case/location permission | Auth-process compromise can access its scoped credentials; prove role and cross-user denial (ADR001/002/004) |
| Passwords/sessions | Auth-only verifier function, Argon2id, opaque access tokens, strict refresh families | Race/lost response tradeoff needs F03; actual Argon2 and limiter load tests |
| Exact GPS | sensitive-only base storage and audited explicit read | Audit commit before response; no exact fields in logs/DTOs/events/offline; DBA remains privileged |
| Protected suppression | F01 Accepted. Community admission requires a human zone and loses to suppression on overlap. Rejected community GPS is not stored. Ranger exceptions need `report.submit_exception`, purpose, and audit, and they do not auto-publish | Missing or invalid geometry, or a geospatial outage, still closes ingest. Test that a staff token without the exception permission cannot store an outside point, and that an accepted ranger report has no public alert |
| Provisional publication | F02 Accepted. Automated checks can publish a labelled provisional warning. They are not professional assessment. Community votes do not verify. Expiration does not mean false | Repeated reports, thresholds, species and danger pairs, validity periods, mandatory review, disputes, and renewal remain Proposed. No number is approved |
| EXIF/privacy | Untrusted restricted evidence, no original public URL, stripped derivatives | Missing EXIF ≠ fraudulent; metadata match ≠ true; decode bombs/visual landmarks need tests |
| Media storage | Private quarantine/original buckets, scoped upload, current-state media resolution | Orphans, signed-link lifetime and CDN revocation; no blanket public-read originals |
| Comments/feedback | Pending review, location/link filters, one active vote, no auto-expiry extension | Encodings/landmarks/collusion evade simple regex; test abuse and escalation; Phase2 gate |
| Emergency contacts | Filtered published public directory | Review accuracy/freshness; private numbers never exposed via base grants |
| Roles/permissions | No public→staff membership; narrow execution owners; session_user+user scope | Search_path shadowing, grants drift and default PUBLIC EXECUTE tests |
| Audit | Minimal allowlisted append-only records; audited scoped read/export | Owner tampering and long-term archive integrity are operational risks; backup retention review |
| Retention | Purpose-specific TTLs, hold authorization, deletion markers and restore re-erasure | No guarantee of immediate backup erasure; F05/F11 legal/authority review |
| Offline | Approved guide/area/contact bundles, expiry/version/signature | No live safety guarantee or remotely guaranteed erasure; no staff data cached |
| Geospatial failure |503 before report accepted/publication; no stale policy fallback | Cached public guides may remain available but marked by validity; recovery fixtures |
| Multi-instance realtime | Transactional outbox, durable fan-out/replay, delivery reauthorization | Local rooms/counters and Pub/Sub alone insufficient; two-node replay tests F12 |
| Migrations/platform | Exact adoption fingerprint, backups/restore, pinned native candidate | Existing users and volume preserved; no fabricated timestamps; F06–08 |
| API evolution | Version-owned DTOs, event versions independent of DB | Consumer compatibility, removal windows and projection equivalence tests F13 |
| Emergency claims | Separate request/transmission/acknowledgement/dispatch proof | Failed network call never implies help coming; genuine provider/manual evidence tests F11 |

## Reconciliation conflict trace

D identifiers refer to the unchanged Milestone 002 report. “Proposed resolution” does not mean approved or implemented.

| Prior issue | Proposed resolution / approval |
| --- | --- |
| D01–D03 existing table, volume and migration path | Verified findings preserved; ADR006/007 require exact adoption, original-volume preservation and database/migrations |
| D04–D07 invoker grants, missing geography/join keys, caller-only filters | ADR004; owner-context filtered views and bounded functions; public area DTO replaces exposed base geography. All public reads enforce current expiry/withdrawal |
| D08 password boundary | ADR002 recommends Node Argon2id and dedicated auth pool; F03 explicitly replaces database bcrypt/public hash function alternatives |
| D09 caller actor context | Opaque token bound to live session, verified inside DB operation; never actor GUC; dedicated auth pool is documented trust boundary |
| D10 missing permissions/operations | Explicit schema capability matrix adds user.manage, media evidence, moderation, policy/dispatch operations; grants manifest required before DDL |
| D11 rotation/family and registration session mismatch | ADR003 family/generation rows; registration uniform202 and verification workflow, no implicit session. JWT→opaque change F03 |
| D12 ERD nullability/lifecycle | Rebuilt ERD follows FK nullability and uniqueness; report-location/profile/preferences child existence is0..1 unless use case enforces otherwise |
| D13 old observation vs expiry | Already elapsed observation window yields no live alert; configurable expiry policy F09 |
| D14 suppression precedence | F01 Accepted. Community denials stay generic and store no GPS. Suppression wins on overlap. Ranger exceptional reports are a separate audited write and are not public alerts |
| D15 width vs radius | PublicArea.warning_radius_m is reviewed coverage radius; old precision_meters grid-width meaning archived |
| D16 proximity without location storage | Chosen safe-area subscriptions and transient foreground checks; no invented home GPS; F12 |
| D17 coordinate text/key filters | Allowlisted evidence projections and moderation/visual review; regex alone not a privacy guarantee |
| D18 internal report IDs/cursors | Owner submission_ref and public alert feedback id separated; composite cursor indexes and signed scoped cursors |
| D19 insert-only protection/owner audit control | Conditional update/publication recheck, protected veto, narrowed execution owners; owner/DBA risks remain explicit |
| D20 retention action ambiguity | Delete sensitive rows/objects through approved audited operation, retain non-sensitive history; use location.expired action consistently, not a forced system prefix |

## Additional product conflicts recorded

| Old baseline | New requirement | Proposed treatment / gate |
| --- | --- | --- |
| Store park/outside reports then suppress | Reporting only within human areas | F01 Accepted 2026-12-16. Community rejection stores no GPS. Ranger exceptional reports are restricted, audited, and not automatic public alerts. ADR 005 remains Proposed |
| Ignore reporter risk | Reporter-selected danger | F02 Accepted. reported_danger_code and assessed_danger_code stay separate. Assessed danger is null until an authorised person sets it |
| Immediate unverified public release | Strong anti-tracking controls | F02 Accepted as a labelled provisional warning after the safeguard list. It is not authority verification. Open review and threshold rules are not accepted |
| Only device point, EXIF discarded | Retain original EXIF GPS/time as restricted evidence | Sensitive media_evidence + private original store; retention F05 |
| Fixed12h and seven-day window | Configurable2–4h research range and historical uploads | TTLs remain unapproved policy data; proposed30-day historical admission cap F05/F09 |
| Walking/driving/general safety text | Cycling plus ordered approved versions/offline | Versioned ref guidance and steps; old baseline retained, new reviewer gate |
| Fixed zone policies/no schedules | Time/season/corridor policies | Versioned bundle, corridor calendar and safe published geometry F10 |
| No outbox | Durable reconnect/recovery across instances | Phase2 outbox proposal explicitly changes prior deferral ADR008/F12 |
| No visitor/operator/emergency model | Ecosystem integrations | Phase3 scoped entities and genuinely separate emergency state evidence; F11 |
| Sensitive schema contains only locations | Original metadata and emergency response point | Add only sensitive evidence entities, retaining one restricted boundary ADR005 |

## Evidence limits and founder approval

No application tests, database queries, backup, image build, manifest refresh, migrations or live privilege tests were performed for this milestone. PostGIS source documentation was consulted; no runnable native image was certified. Existing legacy findings are historical evidence, not newly measured state.

The documents describe contracts only. No HTTP route, WebSocket server, table, or application behavior exists because of them. F01 and F02 are Accepted. F02 still leaves thresholds, species and danger combinations, validity periods, mandatory review, disputes, renewal, and corroboration Proposed. F03–F13 remain open. ADR 001–008 stay Proposed. A separate authorization is required before any migration or platform change. Recording F02 does not authorize either.
