# ADR 005 — Exact GPS and Anti-Poaching Protection

Status: **Proposed**. Date: 2026-12-14. Decision owner: Thando Mpofu. No founder acceptance recorded.

## Context

The earlier design stored outside-zone reports, discarded EXIF, and used deterministic point snapping. New requirements limit admission to approved human areas, retain restricted evidence and demand stronger protection than rounding.

## Problem statement

Precise locations, repeated generalized warnings, timestamps, photographs and comments can enable wildlife tracking even when raw coordinate fields are omitted.

## Options considered

Client geofence/rounding; server grid snapping alone; authoritative admission plus controlled fixed-area publication and evidence isolation. Recommend the last; no policy here is Accepted.

## Recommended decision

Community submission is admitted only if the claimed position is covered by an active approved human-zone version and by no active protected/suppression version. ST_Covers includes boundaries: any protected boundary/overlap vetoes admission. No spatial service or valid policy bundle means 503 and no accepted report. Rejected coordinates are not persisted; return generic REPORT_NOT_PERMITTED without zone names or match reasons. Staff protected-zone operational ingest is disabled pending F01; it cannot become public by a staff override.

Store admitted exact device position only in sensitive.report_locations. Put original EXIF position/timestamp, device capture evidence and extractor provenance in sensitive.media_evidence; original bytes live in a private quarantined bucket. Evidence is untrusted, never a location proof. Disagreement creates review state, not silent coordinate replacement. Missing EXIF is allowed; failed extraction or mismatch blocks automatic publication until reviewed. Historical reports are accepted only within the proposed policy age limit but do not create live alerts once the observation-based alert window has elapsed.

The publication service/function chooses an approved fixed public area and safe landmark from a curated catalog, using versioned policy. Warning radius describes public area coverage, not sensor accuracy or a guaranteed animal position. Generalized centroid may be returned as explicitly named warning-area geometry; exact latitude/longitude never appears in public responses. No arbitrary coordinate override, no public report-to-report movement trail. Combine minimum area size (500 m width is a proposed lower bound, not a privacy proof), temporal coarsening, rate limits, area-level grouping and manual review for sensitive species. Repeated overlapping circles or accurate times must not narrow the original point.

Media release requires decoding/re-encoding a derivative, metadata removal, malware checks and visual/contextual location review. Original metadata/storage keys/URLs never reach public DTOs. Public text is generated or moderated; comments start pending, prohibit location instructions/paths and links, and cannot extend publication by themselves. Re-check protected policy before every publication/manual republish; historical and current suppression both veto public release.

## Security implications

Audit exact location and original-evidence access with actor/session, reason, object, request and outcome, but no coordinates in audit payload. Separate staff investigation from public map access. No restricted originals, historical alert trail or staff cache in offline packs.

## Operational implications

Proposed retention: community exact/evidence 90 days, restricted operational evidence 24 months only if F01 approved, audit at least 24 months; failed/unattached quarantine 24 hours. Legal holds need explicit reason/expiry and reviewed process. Deletion covers database evidence, objects, derived caches and backup expiry; restores reapply deletion markers before serving.

## Database implications

Versioned zones/rules, public areas, location-check results, restricted media evidence, audit and publication policy references. Reports may have zero location rows after retention. Public warning history remains restricted to analytics/staff.

## Migration implications

Do not seed invented park polygons. Retain verified legacy findings. All location tables are new proposals, not live. Expiration removes publication, not historical rows.

## Testing requirements

Park boundary/overlap precedence; invalid geometry; geospatial outage; EXIF disagreement/absence/spoofing; repeated-query triangulation; media GPS and visual leak tests; no exact fields in public HTTP/WS; retention and legal-hold behavior.

## Rejected alternatives

Client-authoritative zones; coordinate rounding as sufficient privacy; public originals; preserving denied GPS for analytics by default; staff unrestricted republish.

## Open questions

F01 staff exception/rejected evidence; F02 publication approval, grouping, minimum precision; F05 original retention and historical age limit; wildlife-authority approval for sensitive-species handling.

## Approval requirements

Founder approves policy conflicts with the old baseline; qualified wildlife/privacy reviewers approve release and retention rules before public launch.

Related: [decision register](README.md), [architecture](../architecture.md), [schema](../schema.md), [product requirements](../../product/requirements.md).
