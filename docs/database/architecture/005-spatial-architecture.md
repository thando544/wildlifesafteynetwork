# 005 — Spatial architecture

**Milestone 001 · Proposed.** [Product requirements](../../product/requirements.md) F01, F02, F03 and D21 are Accepted. No ADR is Accepted. The [earlier architecture](../architecture.md), [ADR 005](../decisions/005-location-privacy.md) and [ADR 006](../decisions/006-postgis-platform.md) provide context. Design 004 owns roles, 006 owns function contracts and 007 owns migrations. This document authorises no installation or database change.

## Native platform decision

The reported target is native Apple Silicon ARM64 PostgreSQL 17.12 with an empty `wsn_dev`. Emptiness is unverified; the server distribution and PostGIS availability and activation are unknown. The [Alpine Docker reconciliation](../reconciliation-report.md) is historical, not an inventory of this Mac.

Prefer a supported PostGIS package from the **running server's distribution**. [PostGIS macOS guidance](https://postgis.net/documentation/getting_started/install_macos/) warns against mixing distributions. Package listings establish candidates, not local compatibility:

- [Postgres.app](https://postgresapp.com/downloads.html) lists Universal PostgreSQL 17.12 with PostGIS 3.5.6. This is a close bundled match if already in use, or a candidate for a separate cluster. Verify native execution and review patch support before selection.
- [MacPorts port details](https://ports.macports.org/port/pg17-postgis/details/) and [package archive](https://packages.macports.org/pg17-postgis/) show PG17 ARM64 packages. Prefer these for a matching MacPorts server after checking the macOS release, dependency versions and server patch.
- [Homebrew](https://formulae.brew.sh/formula/postgis) lists Apple Silicon support, but PostgreSQL 18/19 build dependencies do not prove PG17 support. Require explicit PG17 compatibility. A reproducible native source build against the exact server toolchain is an alternative only with verified sources, pinned dependencies and a named maintenance owner.

### Conditions for a later change

1. Identify the actual server, cluster, data directory, distribution, architecture and matching `pg_config`, not just the client on the search path. Inventory every database, ownership, objects, available extension files and per-database extension versions. Stop on unexpected state. F06 requires approval of the tested package or build and recovery plan.
2. Preserve the original cluster, binaries and configuration. Protect encrypted logical backups of databases and global roles with restricted access; take a consistent physical backup using database-aware tooling or a clean shutdown. Rehearse recovery in isolation and compare objects, data, ownership and permissions before changing even a reportedly empty target.
3. Reuse a verified compatible installation. If absent, provision matching server libraries first; separately approve database-level activation in `wsn_dev` under 007. A distribution change requires a separate cluster and tested logical transfer, never reuse of the live data directory. Do not silently upgrade an existing extension.
4. Before opening writes, verify native ARM64 execution, server and extension versions, loaded PostGIS/GEOS/PROJ versions and the spatial checks below. Before new writes, recover the preserved original if verification fails. After writes, use reviewed forward repair or reconciled restore with point-in-time recovery where available. Never revert to a stale copy or start an extension-dependent cluster without matching libraries. Reapply deletions and revalidate public eligibility before serving.

## Spatial data and integrity

- `ref.regions` defines policy scope. Each region requires exactly one active approved bundle in `ref.zone_policy_versions`. Enforce at most one active version and check existence at decision time. `ref.geographic_zones` holds stable identities. Immutable published `ref.zone_versions` carry classification (`human`, `protected`, `suppression`) and `boundary geography(MultiPolygon,4326)`.
- `ref.public_areas` contains independently reviewed `area geography(MultiPolygon,4326)`, `center geography(Point,4326)` and positive, finite `warning_radius_m`. The center must be covered by the area. The radius describes warning coverage, not location accuracy.
- `sensitive.report_locations.position` and `sensitive.media_evidence.exif_position` use `geography(Point,4326)`. Only admitted report positions are persisted. Optional EXIF is untrusted evidence, never a substitute for the submitted point. Missing EXIF alone is not a failure; disagreement or extraction failure blocks automatic release pending review.

Validate finite longitude then latitude and their ranges before conversion. Reject wrong types, wrong SRIDs, empty shapes and invalid polygons; check topology on the geometry representation. Require documented provenance and approval before activation. Use GiST indexes for coverage and proximity searches, exact `ST_Covers` for boundary-inclusive decisions and geography `ST_DWithin` for metres. Distance never overrides coverage.

## Admission and publication

**Consistent coverage.** The server derives all matches across all regions, never trusting a caller's region or stopping at the first human match. Initially evaluate every region: a missing bundle cannot safely establish non-coverage. Hold a shared policy lock from before region discovery through decision commit; region changes and bundle activation take the same lock exclusively. Read a fresh snapshot after acquiring the lock, then lock published bundles in stable region order. Switch complete bundles atomically. An empty region catalog, missing, ambiguous or invalid policy, or unavailable spatial evaluation means 503 and no admission or release.

**F01.** Community admission requires at least one human match. Any protected or suppression match anywhere vetoes it, including a shared border. A valid negative decision returns generic 422 `REPORT_NOT_PERMITTED`, without match details or retained GPS. Only authenticated, authorised rangers with `report.submit_exception` and a non-empty `reporting_purpose` may record a restricted `ranger_exception` with an atomic audit entry after a valid negative community decision. This is not an outage bypass and creates no alert.

**Jurisdiction.** Store the primary bundle on the admitted report and every matching version in `sensitive.report_zone_hits` until evidence deletion. For a community sighting, use the single matching human jurisdiction. Several human polygons in that region are fine. For an exceptional report, use the ranger's independently authorised operational jurisdiction, even if there are no hits. Do not guess between jurisdictions: unresolved assignment blocks admission. Keep immutable bundle activation intervals for historical review; the hit list is not evidence that every non-matching zone was checked.

**Fresh release decision.** Before every publication, including any future renewal or manual republication, repeat coverage under the same locking protocol using the original restricted point and current bundles. Historical or current suppression vetoes release. Missing evidence, changed jurisdiction or uncertain safety blocks release. Record the outcome in `alerting.publication_decisions`; only an eligible decision may create or refresh `alerting.public_alerts` in the same transaction. Initially withdraw all live warnings atomically on any regional coverage or bundle change, including newly added suppression elsewhere. Reopening requires separate policy approval. Reads and delivery must exclude withdrawn, expired or stale warnings even if background work is late.

**F02 and F03.** Eligible community warnings may be labelled provisional after field, species, privacy, applicable media and abuse/rate checks. Automation and comments cannot verify reports or assign professional assessments. Keep reported danger, assessed danger, verification, publication and expiration independent. Comments cannot change warning state or expose locations. Thresholds, lifetimes and retention remain open.

The server selects an approved fixed public area covering the point. Withhold release if no safe mapping exists. Use its generalised warning center and radius, reviewed text and coarse time. Group repeated observations; never derive a public center by rounding or jittering the report. No exact coordinates, EXIF, protected boundaries or tracking outputs in public surfaces or logs, including audit, error and query diagnostics.

**D21.** Separate public, staff and migration access. The backend runs as neither owner nor superuser. Clients never connect directly. Restrict and audit precise evidence reads by actor, purpose and outcome without recording the payload.

## Verification plan — not executed

Use isolated synthetic fixtures, never real sightings or invented production boundaries.

- Round-trip both geography types and SRID; test invalid inputs, holes, multipart shapes, boundary vertices, metre distances, local EPSG:32735 transformations and representative GiST query plans.
- Test inside, outside, shared edges, cross-region vetoes in either evaluation order, missing or duplicate active policies, outages and concurrent activation during admission and release. Assert one consistent decision, no partial writes and no rejected GPS.
- Exercise ranger permission and audit failures, changed suppression, missing retained evidence, EXIF mismatch, withdrawal and delayed expiry. Inspect HTTP, events, media derivatives, comments, caches and logs for leaks; repeat queries across time and neighbouring areas to test whether combined outputs reveal a point or movement trail.
