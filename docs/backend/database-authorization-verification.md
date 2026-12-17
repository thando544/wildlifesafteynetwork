# Runtime database authorization rehearsal · 003.5

**Passed for the isolated design rehearsal, 2026-12-17. Not deployment approval.** PostgreSQL enforced distinct login privileges, a filtered view and a narrow IAM check over real Migration 002 data structures. The [proposed matrix](database-authorization-matrix.md) is broader than the executable fixture. See [architecture and approval sequence](database-authorization-architecture.md).

## Environment and repeatability

From `apps/backend` with dependencies installed, Node 24 and PostgreSQL 17 binaries available through `pg_config`, run as a non-root local operator with private Unix peer access:

```sh
npm run typecheck
node scripts/verify-scram.mjs --authorization
```

No connection settings, database URL, credentials or existing server are needed. Do not run the fixture SQL by itself or use the 003.3 shared-instance script. Without `--authorization` the SCRAM verifier does not provision the authorization lab or run migrations.

1. [The harness](../../apps/backend/scripts/verify-scram.mjs) initializes a new private cluster, checks data and HBA paths, port, cluster identifier, password encryption and ordered HBA. The private operator socket uses peer authentication; all other socket users are rejected. Only the test database and enumerated test logins are allowed on IPv4 loopback using SCRAM. Other host connections are rejected. Test-only credentials are freshly generated; the backend suite receives a process-only URL.
2. [The authorization runner](../../apps/backend/scripts/authorization-rehearsal.mjs) verifies the cluster ID, non-shared port, target name and owner, absence of `wsn_dev` and empty application namespace inventory. It renders copies of 001, 002 and their verifiers **in memory**, replacing only the single quoted database guard and asserting a lossless round trip. Only the private setup operator assumes `wsn_owner` for DDL. Neither backend nor candidate login is an owner. Source migrations remain unchanged.
3. The 001 verifier reported the correct owner and target and eight `ok` schemas. The 002 verifier passed with 11 private tables, eight invoker routines, 16 triggers and owner-only ACLs. Additional inspection found **0 of 11** tables with RLS enabled or forced. Only then does the [guarded fixture](../../apps/backend/database/tests/authorization_rehearsal.sql) add isolated candidate grants, synthetic records and test-only surfaces. These deliberately change the ACL baseline: the 002 verifier is **not** a post-grant verifier. An approved next migration needs its own exact manifest.
4. Each candidate connects directly via libpq using a separate SCRAM login. Tests assert `SYSTEM_USER`, `session_user`, `current_user`, target database and effective privileges. Each expected refusal runs on a fresh connection in a rollback transaction; only psql script failure with PostgreSQL **SQLSTATE 42501** counts. A missing object, bad password, timeout or syntax error fails the suite. No runtime test relies on the setup operator switching into a candidate.
5. Run the existing backend suite against the restricted synthetic `wsn_app`, check zero remaining sessions and stop only the new instance. Each run retains a private directory with PostgreSQL data and synthetic verifier records. It is not a reusable runtime database. No automatic deletion or reset.

### Execution record

Homebrew PostgreSQL 17.12, Node 24.22.1, Postgres.js 4.3.0. All runs used distinct `wsn_iam_test` databases created from `template0` with a test-only `NOLOGIN` owner. No source data was copied.

- Initial run `127.0.0.1:60461`, `/private/tmp/wsn-scram-FSy1So/data`: permission matrix and backend regression passed. Added stricter assertions for audit rollback, the exact projection, owners and fixed search paths.
- Intermediate run `127.0.0.1:60860`, `/private/tmp/wsn-scram-7wY8H6/data`: passed with the stricter assertions. Background completion was confirmed after the foreground repeat.
- **Final evidence** `127.0.0.1:61279`, `/private/tmp/wsn-scram-3HM1ww/data`, system identifier `7720226249542158422`: exit 0, zero remaining test connections. Independent `pg_ctl status` checks confirmed all three private servers stopped. Results below count the final run only.

## PostgreSQL evidence

Correct test login succeeded; incorrect and missing credentials and a separately provisioned unapproved identity were refused. Those four authentication cases are separate from authorization checks. The following names exist **only in the lab** and are not proposed production names.

| SCRAM login | Permitted `api` surfaces exercised | Expected 42501 denials observed |
|---|---|---:|
| `lab_public` | `lab_warnings` projection only | 33 |
| `lab_community` | `lab_submit()` | 33 |
| `lab_staff` | `lab_verify()`, `lab_ranger()`, `lab_withdraw()` | 31 |
| `lab_release` | `lab_publish()` | 33 |
| `lab_iam` | `lab_check(bytea)` | 33 |
| `lab_location` | `lab_location()` | 33 |
| `lab_audit` | `lab_audit_count()` | 33 |
| `wsn_app` (fresh control) | None; existing restricted-login SQL fixture also passed | 34 |
| **Total** | **9 permitted interfaces** | **263** |

The 263 refusals are 18 common prohibited statements × 8 logins, 7 attempted switches to peer identities × 8, and 63 cross-interface denials (72 login/interface pairs minus 9 permitted). These are repeated role-specific checks, not 263 distinct business operations.

- Every login lacked database ownership, membership, elevated attributes, persistent schema creation and direct effective table or column rights over the private IAM/audit and synthetic alert/location tables. All denied owner and three execution-owner switches. `NOINHERIT` was not treated as sufficient. Default database CONNECT/TEMP rights were not presented as zero privileges.
- Public could not select IAM users, run the private permission helper, read exact points or raw candidates, change verification/publication, or use staff, release or disclosure signatures. Community could not verify, publish, withdraw or take the ranger path. Staff could not create a role or schema, change schema ownership, alter IAM tables, publish through the separate release identity or read a point.
- Every login was denied direct audit insert, update, delete and truncate. Only the audit test identity received a bounded count of one exception event. The event was still present after testing. **This tests SQL privileges**, not resistance to owner tampering.
- The permission wrapper runs as a distinct non-login owner with only the required IAM join columns and helper execution. It fixes the permission and checks the authenticated database login. Null proof returned false; the generated proof for an active synthetic grant returned true; after session revocation the same proof returned false. No direct runtime helper or IAM table grant was needed. The two test definers had fixed `pg_catalog, pg_temp` paths and restricted owners.
- The six submit, verify, ranger, withdraw, publish and location functions are **inert invoker markers**. They prove allowed and denied `EXECUTE`, not successful wildlife workflows. Even the location marker returns no point. The other three surfaces are the actual synthetic warning projection, IAM permission check and audit count.

### Safety cases

**F01:** 11 synthetic input vectors used trusted boolean outcomes rather than geography. Only the eligible community case and the separately authorized restricted exception produced placeholder points. Outside, overlap/boundary, missing policy, unknown veto, missing staff/permission/purpose, non-exceptional and unavailable cases did not. The exception paired with a synthetic attributed request event. An invalid audit insert caused the paired point to roll back. Final count: two synthetic points and one exception event. No exception automatically created a release. These fixtures do not authenticate a real ranger or prove that network, logs or backups retain no rejected input.

**F02:** a restricted-owner security-barrier view applied to 14 independent synthetic candidates returned exactly one safe area, `provisional`, reporter claim preserved, assessed danger null. The four projected columns were checked explicitly. It excluded restricted, suppressed, unsafe, invalid, abuse-blocked, unchecked supplied media, undecided, withdrawn, expired, unapproved-policy, elapsed-deadline, missing-deadline and professionally assessed but undecided cases. Publication required both a decision and an approved finite future deadline. The test clock offset is not a product TTL. No public read ran with a caller-provided filter.

## Regression and limits

- `npm run typecheck`: passed, including module boundaries. Production TypeScript compilation passed with `npm_config_ignore_scripts=true npm run build -- --outDir dist/verification-0035-$(uuidgen)` on macOS to preserve existing outputs.
- `npm test` inside the harness: **47 passed, 0 failed, 0 skipped**, including all three live integration tests. Existing tests were not changed. The permission counts are additional SQL assertions, not Node test counts.
- Not proved: live TLS, shared-server hardening, actual GIS boundaries, real policy approval, simultaneous revocation, end-user case assignment, full audit delivery or retention, application integration of multiple pools, F03 moderation workflows, broker disclosure, DTO/cache safety or deployment. These require separate reviewed implementation and tests.
- No connections to `wsn_dev`, production or the existing shared rehearsal database. No changes to shared roles, grants, authentication, credentials or server lifecycle. No grant to `wsn_app`, even in the disposable fixture. Normal backend database activation remains disabled. No ADR or product decision changed.
