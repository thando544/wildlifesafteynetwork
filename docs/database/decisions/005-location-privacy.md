# ADR 005 — Exact GPS and Anti-Poaching Protection

Status: **Proposed**. Date: 2026-12-14. Decision owner: Thando Mpofu. No founder acceptance of this ADR is recorded. F01 and F02 were accepted on 2026-12-16. Neither acceptance accepts the rest of this ADR.

## Context

The earlier design stored outside-zone reports, discarded EXIF, and used deterministic point snapping. New requirements limit admission to approved human areas, retain restricted evidence and demand stronger protection than rounding.

## Problem statement

Precise locations, repeated generalized warnings, timestamps, photographs and comments can enable wildlife tracking even when raw coordinate fields are omitted.

## Options considered

Client geofence/rounding; server grid snapping alone; authoritative admission plus controlled fixed-area publication and evidence isolation. The last remains the recommendation. The F01 admission rules and the F02 provisional-warning rule are Accepted. Retention, grouping thresholds, and the rest of this ADR stay Proposed.

## Recommended decision

**Accepted as F01 (Thando Mpofu, 2026-12-16).** A community submission is admitted only when the claimed position is covered by an active approved human reporting zone and by no active protected or suppression zone. `ST_Covers` includes the boundary, so any protected overlap vetoes community admission. A missing spatial service or policy bundle still means 503 and no accepted report. A rejected community coordinate is not persisted. The client receives generic `REPORT_NOT_PERMITTED` without a zone name or match reason.

The same acceptance requires a separate ranger workflow for exceptional incidents that fail the community test, including protected zones. The caller must be an authenticated staff user holding `report.submit_exception`. The report stores `admission_path = ranger_exception` and a non-empty `reporting_purpose`, and the insert writes an audit row. Visibility is restricted. Insert does not create a public alert. Later publication still has to pass the current publication and safety policy, including protected-zone suppression. A staff session without that permission cannot use this path.

Store admitted exact device position only in sensitive.report_locations. Put original EXIF position/timestamp, device capture evidence and extractor provenance in sensitive.media_evidence; original bytes live in a private quarantined bucket. Evidence is untrusted, never a location proof. Disagreement creates review state, not silent coordinate replacement. Missing EXIF is allowed; failed extraction or mismatch blocks automatic publication until reviewed. Historical reports are accepted only within the proposed policy age limit but do not create live alerts once the observation-based alert window has elapsed.

The publication service/function chooses an approved fixed public area and safe landmark from a curated catalog, using versioned policy. Warning radius describes public area coverage, not sensor accuracy or a guaranteed animal position. Generalized centroid may be returned as explicitly named warning-area geometry; exact latitude/longitude never appears in public responses. No arbitrary coordinate override, no public report-to-report movement trail. Combine minimum area size (500 m width is a proposed lower bound, not a privacy proof), temporal coarsening, rate limits, area-level grouping and manual review for sensitive species. Repeated overlapping circles or accurate times must not narrow the original point.

Media release requires decoding/re-encoding a derivative, metadata removal, malware checks and visual/contextual location review. Original metadata/storage keys/URLs never reach public DTOs. Public text is generated or moderated; comments follow [F03](../../product/requirements.md#f03--community-comments-and-moderation), prohibit location instructions/paths and links, and cannot extend publication by themselves. Re-check protected policy before every publication/manual republish; historical and current suppression both veto public release.

## Security implications

Audit exact location and original-evidence access with actor/session, reason, object, request and outcome, but no coordinates in audit payload. Separate staff investigation from public map access. No restricted originals, historical alert trail or staff cache in offline packs.

## Operational implications

Retention periods remain Proposed under F05. F01 authorizes storing an accepted ranger exceptional point. It does not approve how long that point is kept. The current proposal is still community exact evidence for 90 days, restricted operational evidence for 24 months, audit for at least 24 months, and failed or unattached quarantine for 24 hours. Legal holds need an explicit reason, expiry, and a reviewed process. Deletion covers database evidence, objects, derived caches, and backup expiry. Restores reapply deletion markers before serving.

## Database implications

Versioned zones/rules, public areas, location-check results, restricted media evidence, audit and publication policy references. Reports may have zero location rows after retention. Public warning history remains restricted to analytics/staff.

## Migration implications

Do not seed invented park polygons. Retain verified legacy findings. All location tables are new proposals, not live. Expiration removes publication, not historical rows.

## Testing requirements

Park boundary/overlap precedence; invalid geometry; geospatial outage; EXIF disagreement/absence/spoofing; repeated-query triangulation; media GPS and visual leak tests; no exact fields in public HTTP/WS; retention and legal-hold behavior.

## Rejected alternatives

Client-authoritative zones; coordinate rounding as sufficient privacy; public originals; preserving denied GPS for analytics by default; staff unrestricted republish.

## Open questions

F01 is Accepted for community rejection without retained GPS, suppression-over-inclusion, and the audited ranger exceptional workflow. F02 is Accepted for labelled provisional publication after automated safety checks, with official assessment kept separate. Still open inside F02, and not accepted here: publication thresholds, eligible species and danger combinations, provisional validity periods, mandatory staff-review conditions, disputes, renewal, and repeated-report rules. Also still open: F05 retention and historical age, and wildlife-authority approval for sensitive-species handling. No numerical threshold is set by F02.

## Approval requirements

F01 and the F02 provisional-warning policy are accepted product decisions. They do not accept this ADR. Qualified wildlife and privacy reviewers still have to approve retention, thresholds, and sensitive-species handling before those open parameters are treated as approved.

Related: [decision register](README.md), [architecture](../architecture.md), [schema](../schema.md), [product requirements](../../product/requirements.md).
