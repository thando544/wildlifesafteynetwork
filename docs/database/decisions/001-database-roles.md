# ADR 001 — Database Ownership and Application Roles

Status: **Proposed**. Date: 2026-12-14. Decision owner: Thando Mpofu. No founder acceptance recorded.

## Context

The verified configured role is a PostgreSQL superuser; only identity.users exists. SQL ownership, application authority and end-user identity must be separated.

## Problem statement

A SQL injection or mistaken query on the current pool has database-owner power. Naming an endpoint staff-only does not constrain the database credential.

## Options considered

One superuser pool; per-user PostgreSQL logins; restricted service pools with narrow operations. Recommend the last for a modular monolith.

## Recommended decision

Use the following proposed role matrix. All login roles are NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOREPLICATION/NOBYPASSRLS. NOINHERIT alone is insufficient: also prohibit membership and SET ROLE paths to privileged roles.

| Role | Login and connection | Allowed surface |
| --- | --- | --- |
| wsn_owner | NOLOGIN; object owner | Own application schemas/tables/sequences; never a runtime pool |
| wsn_migrator | Dedicated deployment LOGIN, NOINHERIT | Explicit SET ROLE wsn_owner for approved jobs; no app membership; administrator separately provisions extensions/roles |
| wsn_app_public | Public/community pool LOGIN | USAGE api; SELECT approved filtered public views; EXECUTE enumerated public/self-service functions; no base tables or sequences |
| wsn_app_staff | Separate staff pool LOGIN | USAGE api; explicit public read grants plus enumerated staff functions; no owner/public role membership; no raw table/sequence access |
| wsn_auth | Additional narrowly scoped LOGIN proposed by ADR 002 | Only auth lookup/session/account-token operations; no staff/sensitive-location access |
| wsn_worker | Future restricted worker LOGIN | Only outbox claim/ack, expiry and notification functions; no arbitrary user or location reads |
| wsn_ingest | Future disabled/unprovisioned identity | Only explicitly approved ingest function; no sensor exception to suppression |

API read views and definer functions should use separate NOLOGIN execution owners scoped by capability (public projection reader, identity operations, report operations, sensitive read, audit append). They receive only required base DML/column/sequence privileges; cannot own base tables, log in, grant roles, or disable triggers. Migrator can maintain them through separately approved role provisioning. Do not use wsn_owner as every definer's execution owner.

Revoke PUBLIC schema CREATE and routine EXECUTE defaults for each actual creator. Grant schema USAGE only where a role's approved surface requires it; no application USAGE on sensitive/identity base schemas. Function signatures get explicit EXECUTE, never blanket all-functions grants. Application roles get no sequence USAGE; an audit appender's definer owner gets only its required sequence access. Views are SELECT-only. See ADR 004 for identity checks.

## Security implications

No public-to-staff membership, SET ROLE, grant option or owner inheritance. Administrative users are end users with permissions, not database superusers. Runtime credential compromise still compromises its allowed surface; separate pools within one process do not isolate a fully compromised Node process.

## Operational implications

Budget each pool against max_connections. Fetch credentials from an approved secret store, rotate independently, use verified TLS outside local Docker, and never log passwords/connection URLs. Break-glass DBA access is separate, time-bound and audited. Preserve current .env now.

## Database implications

Owners, default ACLs, schema/table/column/sequence/function ACLs and role memberships become part of the baseline fingerprint. RLS, if later added, is defense in depth, not permission to grant app-wide base access.

## Migration implications

Provision role bootstrap separately; transfer legacy ownership only after validated adoption and grants tests. Do not blindly recreate users or assume underscore role names match live hyphenated names.

## Testing requirements

Connect as each real role in an isolated fixture; prove public cannot SET ROLE staff/owner, select password hashes/GPS, use sequences, invoke staff functions, create objects or alter audit rows. Prove approved functions still work and newly created functions are not PUBLIC-executable.

## Rejected alternatives

Superuser application access; inherited staff membership; schema-wide EXECUTE grants; owner credentials in application .env.

## Open questions

Approve additional wsn_auth/wsn_worker and the number of NOLOGIN execution owners; select production secret store and pool budgets.

## Approval requirements

Thando Mpofu must explicitly approve the matrix, bootstrap ownership and runtime credential separation before any role or grant SQL is authored for deployment.

Related: [decision register](README.md), [architecture](../architecture.md), [schema](../schema.md), [product requirements](../../product/requirements.md).
