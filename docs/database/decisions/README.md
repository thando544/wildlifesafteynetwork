# Database and backend decision register

Milestone 002.1, 2026-12-14. All decisions are **Proposed**; none is Accepted. Thando Mpofu's explicit approval must be recorded with date, scope and supporting review before a status changes. Status vocabulary: Proposed, Accepted, Rejected, Superseded. A recommendation or request to document it is not acceptance.

| ADR | Decision | Status |
| --- | --- | --- |
| [001](001-database-roles.md) | Database Ownership and Application Roles | Proposed |
| [002](002-authentication-boundary.md) | Password Storage and Authentication Boundary | Proposed |
| [003](003-session-security.md) | Refresh Token Rotation and Session Security | Proposed |
| [004](004-data-access.md) | Public and Staff Data Access Boundaries | Proposed |
| [005](005-location-privacy.md) | Exact GPS and Anti-Poaching Protection | Proposed |
| [006](006-postgis-platform.md) | PostgreSQL and PostGIS Platform Compatibility | Proposed |
| [007](007-migration-adoption.md) | Migration Tooling and Legacy Database Adoption | Proposed |
| [008](008-http-realtime.md) | HTTP API and Real-Time Event Security | Proposed |

[Founder decision queue](../../product/requirements.md#founder-decision-queue): **F01 is Accepted** (Thando Mpofu, 2026-12-16) for community human-zone admission and the separate ranger exceptional workflow. F02–F13 stay unresolved. [Security review](../../product/security-review.md) maps the older reconciliation findings D01–D20. Accepting F01 does not accept ADR 005 or any other ADR, and it does not authorize deployment.

Read order: [verified reconciliation](../reconciliation-report.md) → [requirements](../../product/requirements.md) → [architecture](../architecture.md) → ADRs → [schema](../schema.md)/[dictionary](../data-dictionary.md)/[ERD](../erd.mmd) → [HTTP](../../api/http-v1.md)/[WebSockets](../../api/websocket-v1.md) → [roadmap](../../product/implementation-roadmap.md).

The [preserved baseline](../baseline-002/README.md) remains available for review. The current documents form one proposed design, not evidence that any new database object or endpoint works.
