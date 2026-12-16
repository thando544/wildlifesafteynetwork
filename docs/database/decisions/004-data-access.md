# ADR 004 — Public and Staff Data Access Boundaries

Status: **Proposed**. Date: 2026-12-14. Decision owner: Thando Mpofu. No founder acceptance recorded.

## Context

The baseline combines security_invoker views with withheld join columns and claims view filtering prevents private-row access. Reconciliation D04–D10 identified the contradictions.

## Problem statement

Public reads must remain safe if HTTP code omits a WHERE clause; user identity must not be an arbitrary parameter.

## Options considered

Invoker views plus base grants; RLS with request GUC; filtered owner-context views and narrow definer functions with verified sessions. Recommend the last; evaluate RLS later as defense in depth.

## Recommended decision

Public read projections use security_invoker=false and security_barrier=true where predicate protection is needed, owned by a NOLOGIN projection role with minimal underlying privileges. Public pool has only api schema USAGE and SELECT on explicit views, never base table/column grants. Views enforce active/published/not-withdrawn/not-expired predicates and safe column lists themselves. Column grants alone are not row isolation.

Prefer bounded read functions for nearby alerts, media resolution and sensitive joins; do not expose the base geography or report_id simply to make an invoker join work. No dynamic identifier SQL from clients. Every definer has a fixed trusted search_path (pg_catalog plus approved schemas, pg_temp last), qualified references, explicit EXECUTE grants and no PUBLIC default EXECUTE. Owner privileges are limited to its operation; application roles cannot replace functions or create shadow objects.

| Caller | Authorized data path |
| --- | --- |
| Anonymous / visitor | Published warning areas, safe zones/corridors/guides, public contacts/operators; no user tables |
| Authenticated community | Same plus own submission receipts, moderated community actions and own session/profile functions |
| Staff | Separate SQL pool plus live permission check derived from opaque access token; scoped header/moderation functions |
| Sensitive-location investigator | Staff pool + report.read_sensitive_location + case/report scope + reason; audited location read; no broad GPS list |
| Administrator | Explicit user/role/policy/audit permissions; not automatically a GPS investigator or DBA |
| DBA/migrator | Separate operational access; not an end-user HTTP route |

Each protected function derives user/session from the presented access-token digest matched internally and checks account/session expiry/revocation and current role grants. It never accepts actor identity from HTTP fields or GUC as authority. Visitor tokens bind only to visitor_sessions and cannot resolve to a staff user. Functions also check session_user capability/role membership because current_user is the function execution owner. Auth pool alone can mint user sessions after verification (ADR 002). Require transaction-local context only for trusted correlation, not authorization.

## Security implications

Filters are inside the DB access surface. A compromised staff credential alone cannot name an arbitrary actor; it still needs an active scoped bearer session, though a compromised entire process can steal both. Deny before lookup details; use non-disclosing 404 for inaccessible objects.

## Operational implications

Maintain a versioned function-signature/permission manifest and explicit worker operations. Sensitive reads buffer their result until the audit transaction successfully commits; audit failure returns no coordinates.

## Database implications

No direct public access to password hashes, refresh hashes, original media, sensitive positions, private contacts or audit tables. Append-only audit writes via a narrow appender. No row policy is assumed to exist.

## Migration implications

Install schema defaults and narrow execution owners before callable functions; grant explicit signatures last in the same transaction. Preserve legacy ownership until baseline reconciliation is approved.

## Testing requirements

Role-specific SQL tests, malicious query predicates, cross-user IDOR, forged GUC/actor ids, session revocation, search_path shadowing, unauthorized signatures, protected media joins and audit-commit failure.

## Rejected alternatives

security_invoker with base grants as a confidentiality boundary; caller filters as sole control; owner/superuser execution of every function; custom actor setting as authentication.

## Open questions

ADR 002 opaque token approval; F04 exact operation permissions and scoped investigation assignment; retain RLS as an optional separate review.

## Approval requirements

Founder and security reviewer approve role/function manifest before migrations. PostgreSQL [view semantics](https://www.postgresql.org/docs/17/sql-createview.html) and [definer precautions](https://www.postgresql.org/docs/17/sql-createfunction.html) underpin this recommendation.

Related: [decision register](README.md), [architecture](../architecture.md), [schema](../schema.md), [product requirements](../../product/requirements.md).
