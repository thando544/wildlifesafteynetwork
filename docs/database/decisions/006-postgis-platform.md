# ADR 006 — PostgreSQL and PostGIS Platform Compatibility

Status: **Proposed**. Date: 2026-12-14. Decision owner: Thando Mpofu. No founder acceptance recorded.

## Context

Milestone 002 verified PostgreSQL 17.12 ARM64 Alpine, existing backend_postgres_data, no PostGIS, and AMD64-only manifests for both inspected 17-3.5 tags. This milestone does not reconnect to the DB or change Docker.

## Problem statement

A tag name is not evidence of native ARM64 compatibility, PostgreSQL patch compatibility or safe reuse of a populated data directory.

## Options considered

1. Existing postgis/postgis:17-3.5 tags: rejected as native replacements based on the recorded manifests.
2. Build a WSN-maintained native linux/arm64 image from a pinned PostgreSQL 17 Alpine ARM64 base and a released, checksum-verified PostGIS 3.5 source tree: recommended candidate.
3. A maintained third-party ARM64 image: possible only after provenance/manifest/library/security review; none verified here.
4. Logical restore to a separately approved AMD64 environment or change target PostGIS version: requires founder decision, not an implicit fallback.

## Recommended decision

Investigated upstream PostGIS 3.5 installation documentation and the release catalog: a source-build route exists; it is a candidate build specification, not a tested image. The official [source release catalog](https://postgis.net/development/source_code/) currently lists **3.5.7**; use that released patch as the candidate for review, never the manual's 3.5.8dev example. Verify artifact provenance and a recorded SHA-256 before building; an MD5 link alone is not sufficient authenticity evidence. Pin the exact ARM64 PostgreSQL 17 base digest, source archive hash, build recipe commit, package repository snapshot and GEOS/PROJ/libxml/json-c/protobuf/runtime dependency versions. Match required PostgreSQL pg_config and architecture; disable unneeded raster/topology components only after scope review. Compile/test on native ARM64 CI and publish a signed immutable WSN image digest and SBOM.

Candidate pin record (not a deployable image): linux/arm64; PostgreSQL17.12 base candidate `postgres@sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32` from the recorded running image; PostGIS source release3.5.7. The source SHA-256, upstream recipe commit, locked dependency repository and produced WSN image digest remain **unverified and blocking**. The base is existing-image evidence, not proof that the source build will pass. The old upstream17-3.5 Alpine Dockerfile URL appeared in indexed search results but could not be retrieved directly in this investigation; no build recipe contents are asserted from that page. Do not invent an output digest before a build. Confirm actual PostgreSQL >=17.12 within major 17, PostGIS 3.5.x, PGDATA, uid/gid, libc/locale and extension loading. Reject architecture mismatches and unreviewed patch downgrades. The approval gate remains blocked until a concrete candidate digest passes rehearsal.

Before any later cutover: encrypted logical database and role/ownership backup, consistent physical snapshot with writers safely stopped or database-aware tooling, and restore rehearsal on isolated approved storage. Preserve the original volume and image. Existing populated directories skip image init scripts; extension installation must be a separately approved explicit migration. No initdb, down -v, volume replacement or automatic image substitution.

Verify installed extension versions/full version, geography point/multipolygon SRID 4326, geometry validity, ST_Covers boundary overlap, ST_DWithin meter distances, GiST plans and EPSG:32735 transformations. On failure before writes reopen, recover the original preserved cluster. After new writes, use approved forward repair or reconciled restore/PITR; a stale-volume switch loses data. Do not boot an extension-dependent cluster under the old image without PostGIS libraries.

## Security implications

Image provenance, patch review and restricted backup access matter as much as SQL grants; backups contain credentials and future sensitive evidence.

## Operational implications

Source builds require an owner for maintenance, rebuilds and CVEs. No compatible runnable native image was built or certified in this milestone; registry evidence remains the dated Milestone 002 observation.

## Database implications

Target remains PostgreSQL 17/PostGIS 3.5 with citext separately provisioned. No extension is installed now.

## Migration implications

Inventory every database before a cluster-level transition, test restore/index collation behavior, and separate platform change from identity schema conversion.

## Testing requirements

Native platform manifest/build tests, extension smoke tests, logical restore and catalog/ACL comparison, geospatial fixtures, backup recovery rehearsal and application read-only readiness.

## Rejected alternatives

Mounting the sole ARM64 volume under an AMD64 image; latest tags; relying on empty-directory scripts; claiming a source recipe proves binary compatibility.

## Open questions

F06: who maintains the ARM64 build, released patch/source hashes, resulting image digest, CI runner and downtime/RPO. These are deliberately unresolved, not placeholder production values.

## Approval requirements

Founder and operator must approve an exact tested candidate and recovery plan before any Docker change. Sources: [PostGIS 3.5 installation](https://postgis.net/docs/manual-3.5/en/postgis_installation.html), [image initialization behavior](https://github.com/postgis/docker-postgis).

Related: [decision register](README.md), [architecture](../architecture.md), [schema](../schema.md), [product requirements](../../product/requirements.md).
