# WSN product requirements — Milestone 002.1

Status: **Proposed integrated design**, 2026-12-14. Founder: Thando Mpofu. User-supplied product requirements are recorded below; policy resolutions and architecture remain subject to founder approval. No functionality is claimed. [Verified database state](../database/reconciliation-report.md) remains the Milestone 002 observation: PostgreSQL 17.12 ARM64, one legacy users table, no ledger/PostGIS and a configured superuser role.

## Requirements and acceptance criteria

| ID / phase | Requirement | Proposed acceptance criterion and boundary |
| --- | --- | --- |
| PR01 / 1 | Wildlife reports | Registered active users submit species or unknown-species note, reporter danger, behavioral note, exact device point, accuracy, observation/device-capture times and media provenance. Server stamps receipt/source. Reporter claims and assessed danger remain separate; no client can claim official verification |
| PR02 / 1 | Camera, gallery, delayed media | Camera/gallery/unknown provenance is a claim. Record server upload time, device time, EXIF time/offset and extractor status; classify live/delayed/historical/unknown using versioned policy. Missing metadata is not fraud; EXIF is not proof |
| PR03 / 1 | Human-zone admission | Server-side PostGIS checks approved active human-zone versions; examples Chinotimba, Mkhosana, Aerodrome, town centre, transit roads and lodge perimeters are candidates, not seeded surveyed polygons. Protected Zambezi/Victoria Falls parks and other suppression zones veto overlaps/boundaries. Mobile decisions have no authority |
| PR04 / 1 | Failure behavior and zone governance | Invalid/unapproved geometries cannot activate; published versions immutable. Missing policy/PostGIS outage rejects admission with 503; geometric denial uses generic 422 without identifying a park or nearest border. No report is accepted on failed spatial validation |
| PR05 / 1 | Dual-layer privacy | Restricted exact point/evidence and independent fixed public warning area, safe landmark, radius, assessed danger and expiry. No raw coordinates, EXIF, internal report/staff ids or movement paths in public responses/events. A generalized centroid is named warning_area.center, never original latitude/longitude |
| PR06 / 1 | Media and metadata | Quarantine originals privately; extract untrusted metadata, compare GPS/time with claimed evidence, decode/re-encode and strip derivatives, scan and moderate before release. No public original URLs. Review visual landmarks as well as EXIF. Public text is sanitized/generated |
| PR07 / 1–2 | Lifecycle/history | Persist append-only report status and official verification history; conditional state transitions under lock. Preserve expired alerts/history for restricted analytics; public access only active warnings. Phase 1 expiration must work without waiting for Phase 2 |
| PR08 / 2 | Community feedback/comments | Still-here/moved-away observations and moderation history; one current vote per user/alert, rate limits and abuse reports. Votes are not official confirmation and never automatically refresh a warning's lifetime. Comments require moderation before publication; block precise directions, movement tracking, links and coordinate variants |
| PR09 / 1–2 | Alert expiration | Versioned policy by species and danger, default fallback and deterministic precedence. Initial 2–4-hour research range is an unapproved candidate, not a safety guarantee. Compute from eligible observation time; already-expired historical reports do not create live alerts. Phase 2 adds lifecycle UX, not first enforcement |
| PR10 / 2 | Corridors and restrictions | Wildlife-corridor geometry is a classified zone version, distinct from permitted reporting area. Versioned rule supports mode, timezone, weekday/time window, date range, seasonal periods, permanent restrictions and risk. “No walking after 18:00” is a proposed scoped advisory, not an asserted law or a hardcoded condition |
| PR11 / 1 | Travel-mode safety cards | Walking/cycling/driving; species/danger-specific ordered steps, drafts/review/publication and content version. Only qualified wildlife-authority-reviewed guidance is official. Offline bundles have version/hash/validity and only public-safe content; expired bundle warns that it is stale |
| PR12 / 3 | Visitor/QR onboarding | Non-sensitive random public QR identifier resolves approved onboarding. Short-lived visitor session supports public reads/subscriptions only; no report/comment/verification writes until separately approved. No user, staff, database or bearer credentials encoded in QR |
| PR13 / 3 | Operators | Public operator profile, independently reviewed verification history, authorized membership and area/corridor alert subscriptions. Operator verification is not staff authorization. No access to exact wildlife positions |
| PR14 / 3 | Emergency response | Separate assistance_requested, transmission state, authority acknowledgement and confirmed dispatch. Retries use provider idempotency/deduplication. No acknowledgement or dispatch is claimed without authenticated provider evidence or an explicitly attributed authorized manual confirmation. Contact-only fallback must not imply help is coming |
| PR15 / 1–3 | API and real time | Version-owned DTOs and strict event projections; v2 can coexist with v1 without database-entity serialization. Phase 1 HTTP is authoritative; Phase 2 adds durable/recoverable events; dispatch events Phase 3 |
| PR16 / all | Governance/security | Least-privilege SQL roles; accountable sensitive reads; no migration until legacy adoption reviewed. Retention, publication, emergency integrations and geospatial boundaries require named approval and tests |

## Admission, danger and publication are separate decisions

Proposed community behavior: deny outside-human and protected-zone submissions before persistence, with identical generic error shape. This intentionally differs from the old store-everything/suppress-publication design; approval F01 is required. Staff operational reporting outside human zones remains **disabled in the proposal** until an explicit exception is approved. Never interpret staff role as permission to publish park sightings.

A reporter selects `reported_danger_code`; `assessed_danger_code` is derived from species plus approved assessment rules and can be changed only by authorized review with history. Public `danger_code` is the assessment, labeled unverified/verified, not a direct reporter input. Whether severe self-reports trigger internal triage is F02; they must not suppress a higher assessed risk or automatically generate public emergencies.

Publication proposal: Phase 1 uses staff review for report/media release. Community ingest success does not promise immediate publication. A historical upload can be retained for investigation but cannot reset freshness. Returning a generic submission receipt rather than a park-specific publication outcome reduces boundary probing. Abuse budgets apply equally to rejected points.

## Founder decision queue

All rows are **Proposed / unapproved**. Approval records must name Thando, date, chosen option and scope. “Design the feature” is not acceptance of these choices.

| ID | Conflict or decision | Recommended option / alternative | Gate |
| --- | --- | --- | --- |
| F01 | Human-only admission vs old store-and-suppress; staff exceptions | Reject inadmissible community submissions without retaining GPS; no staff outside-zone exception yet / separately authorized restricted operational route | Phase 1 ingest |
| F02 | Reporter danger, public danger and immediate old publication | Separate claimed/assessed danger; staff-reviewed Phase 1 publication, area grouping/privacy review / instant unverified release after a separate threat review | Public alerts |
| F03 | Hash verification and JWT/session boundary; refresh races | Dedicated auth pool, Node Argon2id, DB-verifiable opaque access sessions; strict rotation; proposed 5-minute access, 7-day inactivity, 30-day absolute refresh / signed-token verification in DB or replay grace only by separate design | Auth |
| F04 | Role privileges and administrative GPS access | Operation-specific permission matrix; no automatic admin GPS privilege; named scoped investigation and reason | Staff functions |
| F05 | Restricted EXIF retention, upload age, time evidence | 90-day community evidence; quarantine 24h; proposed historical admission cap 30 days; 24-month restricted evidence only if staff exception approved / shorter retention or no originals | Media/location |
| F06 | Native PostgreSQL 17/PostGIS 3.5 | Maintained pinned native ARM64 build and restore rehearsal / approved alternative platform/version | Platform |
| F07 | Migration tool and baseline | Pinned dbmate, private ledger, immutable checksums and exact adoption assertions / node-pg-migrate with same safeguards | Migrations |
| F08 | Legacy inactive/verified booleans and missing profile data | Preserve legacy fields pending approved data review; no fabricated statuses/timestamps/profile labels | Identity conversion |
| F09 | 12-hour old expiry vs 2–4-hour candidate | Versioned species/danger policy, observation-based and no historical republish; choose actual TTLs with wildlife authority | Alerts |
| F10 | Corridor “after 18:00” rule and seasonal periods | Scoped advisory per corridor/mode, approved calendar, Africa/Harare; no claim of law; choose end time, start inclusivity, seasons and approved issuer | Corridors |
| F11 | Visitor contribution scope / emergency authority claims | Read-only visitors initially; verified operators get no ranger powers; emergency UI reports only evidenced provider states | Phase 3 |
| F12 | Rate/replay/retention/consented subscription budgets | Shared atomic limiter; proposed replay 24h and public-area subscriptions; exact request location transient, no background location history | Distributed services |
| F13 | Public identifier, versions and offline policy | Own submission_ref vs public alert-id feedback target; versioned HTTP/events; explicit deprecation window and offline TTL approved before clients ship | API clients |

## Retention and offline handling

Proposed, requiring F05/F12 review: community precise point and original media/evidence 90 days; rejected coordinates not persisted; unlinked/quarantine uploads 24 hours; approved restricted operational evidence 24 months with review; report/official status history retained subject to reviewed personal-data minimization; audit at least 24 months; delivery notifications 180 days; expired session/token rows 30 days after family expiry (retain consumed refresh generations through the family's lifetime); public-event replay 24 hours; expired visitor credentials removed after 30 days; draft visitor session TTL 24 hours. Public comment retention/moderation evidence and emergency legal holds need jurisdiction/authority review before those phases launch.

Deletion removes exact/evidence rows and private objects, records non-sensitive deletion markers, invalidates URLs/caches and expires encrypted backups according to a documented schedule. A legal hold is scoped, authorized, audited and reviewed; it is not a universal indefinite-retention flag. Restore workflows reapply deletions before serving data. No immediate erasure promise is made while backups retain copies.

Offline packs include approved safety cards, safe public area/corridor advisories, public contacts and their expiry/version signatures. No original media, exact point, staff investigation, session tokens, protected polygon details or historical alert feed. Live warnings always expire locally even without connectivity; offline data must not claim current safety or confirmed emergency response.

## Traceability

[Architecture](../database/architecture.md) defines boundaries; [schema](../database/schema.md) defines proposed persistence; [dictionary](../database/data-dictionary.md) defines semantics; [HTTP](../api/http-v1.md) and [WebSockets](../api/websocket-v1.md) define delivery; [roadmap](implementation-roadmap.md) supplies phase gates. [Security review](security-review.md) preserves conflicts and test obligations.
