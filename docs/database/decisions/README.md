# Database and backend decision register

Milestone 002.1, 2026-12-14. ADR 001–008 are **Proposed**. Thando Mpofu's explicit approval must be recorded with date, scope and supporting review before an ADR status changes. Status vocabulary: Proposed, Accepted, Rejected, Superseded. A recommendation or a request to document it is not acceptance.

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

## Accepted product and security decisions

These are not ADRs. Accepting one does not accept ADR 001–008.

| ID | Decision | Status |
| --- | --- | --- |
| F01 | Community human-zone admission and the separate ranger exceptional workflow | Accepted, Thando Mpofu, 2026-12-16 |
| F02 | Labelled provisional public warnings. Danger, verification, publication, and expiration stay separate | Accepted, Thando Mpofu, 2026-12-16 |
| F03 | [Community Comments and Moderation](../../product/requirements.md#f03--community-comments-and-moderation) | Accepted, Thando Mpofu, 2026-12-16 |
| D21 | Database privilege separation | Accepted, Thando Mpofu, 2026-12-16 |

### D21 — Database Privilege Separation

**Status:** Accepted. **Approved by:** Thando Mpofu. **Date:** 2026-12-16.

The WSN backend must not connect to PostgreSQL using a superuser or database-owner account.

Database access must be separated by responsibility:

1. Public application operations receive only the permissions needed for approved public operations.
2. Staff operations receive only the permissions explicitly authorised for their duties.
3. Database ownership and migration privileges stay separate from normal application access.
4. Application roles do not receive unrestricted direct access to sensitive or private base tables.
5. Public and staff access uses controlled database read and write surfaces.
6. Database permissions enforce that boundary even when an application check is missing or wrong.
7. Web and mobile clients never connect directly to PostgreSQL.

Where a view or function is used, its owner and execution rights must be reviewed. A security-invoker view does not hide rows from a caller who can already read the base tables.

D21 approves this principle only. It does not approve role names, schema or table grants, the choice of a view versus a function, `SECURITY DEFINER` ownership, row-level security, migration-login membership, or credential provisioning and rotation. Those remain open. [ADR 001](001-database-roles.md) and [ADR 004](004-data-access.md) are still Proposed recommendations, not the accepted implementation.

The verified live fact is unchanged: the configured application role is a superuser. D21 says that connection must not remain the application connection. It does not change the database.

[Founder decision queue](../../product/requirements.md#founder-decision-queue): F04–F13 and F02's thresholds and review rules remain open. F03 covers comments only; authentication and sessions remain proposals under ADR 002/003. [Security review](../../product/security-review.md) keeps the older findings D01–D20 as historical review items. No product or security decision accepts an ADR or authorizes deployment. These documents are design only. No HTTP or WebSocket API is implemented.

Read order: [verified reconciliation](../reconciliation-report.md) → [requirements](../../product/requirements.md) → [architecture](../architecture.md) → ADRs → [schema](../schema.md)/[dictionary](../data-dictionary.md)/[ERD](../erd.mmd) → [HTTP](../../api/http-v1.md)/[WebSockets](../../api/websocket-v1.md) → [roadmap](../../product/implementation-roadmap.md).

The [preserved baseline](../baseline-002/README.md) remains available for review. The current documents form one proposed design, not evidence that any new database object or endpoint works.
