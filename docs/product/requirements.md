# WSN product requirements — Milestone 002.1

Status: **Proposed integrated design**, 2026-12-14. Founder: Thando Mpofu. User-supplied product requirements are recorded below; policy resolutions and architecture remain subject to founder approval. No functionality is claimed. [Verified database state](../database/reconciliation-report.md) remains the Milestone 002 observation: PostgreSQL 17.12 ARM64, one legacy users table, no ledger/PostGIS and a configured superuser role.

## Requirements and acceptance criteria

| ID / phase | Requirement | Proposed acceptance criterion and boundary |
| --- | --- | --- |
| PR01 / 1 | Wildlife reports | Registered active users submit species or unknown-species note, reporter danger, behavioral note, exact device point, accuracy, observation/device-capture times and media provenance. Server stamps receipt/source. Reporter claims and assessed danger remain separate; no client can claim official verification |
| PR02 / 1 | Camera, gallery, delayed media | Camera/gallery/unknown provenance is a claim. Record server upload time, device time, EXIF time/offset and extractor status; classify live/delayed/historical/unknown using versioned policy. Missing metadata is not fraud; EXIF is not proof |
| PR03 / 1 | Human-zone admission | **F01 accepted 2026-12-16.** Community submissions are admitted only inside an approved active human reporting zone. Protected and other suppression coverage vetoes overlap, including the boundary. Rejected community coordinates are not stored. Authorised rangers have a separate exceptional workflow outside those zones: authenticated staff identity, `report.submit_exception`, a recorded purpose, and an audit row. That workflow does not publish an alert by itself. Place names such as Chinotimba, Mkhosana, Aerodrome, town centre, transit roads and lodge perimeters remain candidate labels, not seeded polygons. Mobile decisions have no authority |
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

**F01 is Accepted** (Thando Mpofu, 2026-12-16). Community users may submit sightings only inside approved human-occupied reporting zones. A submission outside those zones, including a protected or other suppression zone, is rejected and the rejected exact GPS is not retained. When polygons overlap, protected-zone suppression wins over permitted-zone inclusion, including on the boundary. The denial is a generic error and does not name the zone.

Authorised rangers have a separate restricted workflow for exceptional incidents that fail that community test. It requires an authenticated staff identity, permission `report.submit_exception`, a recorded reporting purpose, and an audit history row. A ranger role or a staff pool login is not enough by itself. The stored report is restricted. It does not automatically become a public alert and can be published only through the applicable publication and safety policy, which still rechecks suppression. This acceptance does not approve alert lifetimes, evidence retention periods, or ADR 005.

**F02 is Accepted** (Thando Mpofu, 2026-12-16). An eligible community sighting may become a clearly labelled provisional public warning after the automated admission, validation, privacy, and abuse checks pass. Those checks are safety controls. They are not a professional wildlife assessment and must not be described as verification by ZimParks, a ranger, or another wildlife authority.

Five facts stay in separate fields:

| Fact | Where it lives | Accepted values |
| --- | --- | --- |
| Reporter-selected danger | `reported_danger_code` | The reporter's claim |
| Professionally assessed danger | `assessed_danger_code` | Null until an authorised person records it |
| Report verification | `verification_status` | `provisional`, then `verified` |
| Public alert publication | `publication_status` | `published` or `withdrawn` |
| Public alert expiration | `expiration_status` | `active` or `expired` |

`provisional` means the report is eligible and is waiting for authorised assessment. `verified` means an authorised person has assessed it. `withdrawn` removes a report or warning from active public distribution because it is invalid, unsafe, duplicated, or otherwise unsuitable. `expired` means the public warning period ended. Expiration does not mean the report was false. A still-here or moved-away confirmation does not verify the sighting.

Automated provisional publication requires accepted F01 admission, protected-zone suppression, validated species and required fields, location privacy and public generalisation, media security checks when media is supplied, applicable abuse and rate-limit checks, and a recorded publication decision. Missing media does not skip those checks when media is present, and it is not by itself a reason to refuse a provisional warning.

These parameters stay **Proposed**. No number or wildlife-authority approval is implied: automated publication thresholds, eligible species and danger combinations, provisional validity periods, mandatory staff-review conditions, dispute and contradictory-report handling, provisional renewal, and rules for repeated reports and corroboration.

## Founder decision queue

**F01 and F02 are Accepted.** F03–F13 remain **Proposed / unapproved**. An approval record names Thando, the date, the chosen option, and the scope. Designing a feature is not acceptance of the other rows. Accepting F02 does not accept ADR 005.

| ID | Status | Decision | Approved or still proposed option | Gate |
| --- | --- | --- | --- | --- |
| F01 | **Accepted** 2026-12-16 by Thando Mpofu | Community admission versus store-and-suppress, and ranger exceptions | Community sightings only inside approved human reporting zones. Outside points, including protected and suppression zones, are rejected and the rejected GPS is not stored. Suppression wins on overlap. Rangers may file a separate restricted exceptional report outside those zones with authenticated staff identity, `report.submit_exception`, a recorded purpose, and audit history. No automatic public alert. Scope is admission and that ranger workflow only | Phase 1 ingest |
| F02 | **Accepted** 2026-12-16 by Thando Mpofu | Provisional public warnings versus official assessment | Eligible community sightings may publish a labelled provisional warning after automated admission, validation, privacy, and abuse checks. Official assessment stays separate. The warning must not imply ZimParks, ranger, or other authority verification. Danger, verification, publication, and expiration stay separate. Thresholds, species and danger combinations, validity periods, mandatory review, disputes, renewal, and corroboration remain Proposed | Public alerts |
| F03 | Proposed | Hash verification and JWT/session boundary; refresh races | Dedicated auth pool, Node Argon2id, DB-verifiable opaque access sessions; strict rotation; proposed 5-minute access, 7-day inactivity, 30-day absolute refresh / signed-token verification in DB or replay grace only by separate design | Auth |
| F04 | Proposed | Role privileges and administrative GPS access | Operation-specific permission matrix; no automatic admin GPS privilege; named scoped investigation and reason | Staff functions |
| F05 | Proposed | Restricted EXIF retention, upload age, time evidence | 90-day community evidence; quarantine 24h; proposed historical admission cap 30 days; 24-month restricted evidence is still unapproved. F01 allows the ranger path to exist and does not set its retention | Media/location |
| F06 | Proposed | Native PostgreSQL 17/PostGIS 3.5 | Maintained pinned native ARM64 build and restore rehearsal / approved alternative platform/version | Platform |
| F07 | Proposed | Migration tool and baseline | Pinned dbmate, private ledger, immutable checksums and exact adoption assertions / node-pg-migrate with same safeguards | Migrations |
| F08 | Proposed | Legacy inactive/verified booleans and missing profile data | Preserve legacy fields pending approved data review; no fabricated statuses/timestamps/profile labels | Identity conversion |
| F09 | Proposed | 12-hour old expiry vs 2–4-hour candidate | Versioned species/danger policy, observation-based and no historical republish; choose actual TTLs with wildlife authority | Alerts |
| F10 | Proposed | Corridor “after 18:00” rule and seasonal periods | Scoped advisory per corridor/mode, approved calendar, Africa/Harare; no claim of law; choose end time, start inclusivity, seasons and approved issuer | Corridors |
| F11 | Proposed | Visitor contribution scope / emergency authority claims | Read-only visitors initially; verified operators get no ranger powers; emergency UI reports only evidenced provider states | Phase 3 |
| F12 | Proposed | Rate/replay/retention/consented subscription budgets | Shared atomic limiter; proposed replay 24h and public-area subscriptions; exact request location transient, no background location history | Distributed services |
| F13 | Proposed | Public identifier, versions and offline policy | Own submission_ref vs public alert-id feedback target; versioned HTTP/events; explicit deprecation window and offline TTL approved before clients ship | API clients |

## Retention and offline handling

Proposed, requiring F05/F12 review: community precise point and original media/evidence 90 days; rejected coordinates not persisted; unlinked/quarantine uploads 24 hours; approved restricted operational evidence 24 months with review; report/official status history retained subject to reviewed personal-data minimization; audit at least 24 months; delivery notifications 180 days; expired session/token rows 30 days after family expiry (retain consumed refresh generations through the family's lifetime); public-event replay 24 hours; expired visitor credentials removed after 30 days; draft visitor session TTL 24 hours. Public comment retention/moderation evidence and emergency legal holds need jurisdiction/authority review before those phases launch.

Deletion removes exact/evidence rows and private objects, records non-sensitive deletion markers, invalidates URLs/caches and expires encrypted backups according to a documented schedule. A legal hold is scoped, authorized, audited and reviewed; it is not a universal indefinite-retention flag. Restore workflows reapply deletions before serving data. No immediate erasure promise is made while backups retain copies.

Offline packs include approved safety cards, safe public area/corridor advisories, public contacts and their expiry/version signatures. No original media, exact point, staff investigation, session tokens, protected polygon details or historical alert feed. Live warnings always expire locally even without connectivity; offline data must not claim current safety or confirmed emergency response.

## Traceability

[Architecture](../database/architecture.md) defines boundaries; [schema](../database/schema.md) defines proposed persistence; [dictionary](../database/data-dictionary.md) defines semantics; [HTTP](../api/http-v1.md) and [WebSockets](../api/websocket-v1.md) define delivery; [roadmap](implementation-roadmap.md) supplies phase gates. [Security review](security-review.md) preserves conflicts and test obligations.
