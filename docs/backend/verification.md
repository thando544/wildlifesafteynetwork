# Backend verification

## Milestone 003.4 — 2026-12-17

**Passed for isolated SCRAM authentication.** Normal database connectivity remains disabled. The shared installation has not been hardened by this test.

### Shared server — read-only inspection

Homebrew PostgreSQL 17.12, cluster `7712772258158762624`, listens on localhost port 5432 and the `/tmp` socket. The active file is `/opt/homebrew/var/postgresql@17/pg_hba.conf`. The first matching rules for all databases and users are `trust` on the socket (line 117), IPv4 loopback (119) and IPv6 loopback (121). Replication has separate trust rules (124–126). All parsed without errors. The file predates the last configuration load. These rules cover both WSN databases and unrelated local databases; editing them could affect all local clients.

`password_encryption` is `scram-sha-256`. This sets how **new passwords are stored**, not whether logins require one. `wsn_app` and `wsn_owner` have passwords set and are not expired; no verifier was retrieved or existing credential tested. Matching `trust` rules skip the password challenge. The shared server start time, configuration load time, HBA modification time and WSN database OIDs/owners matched the preflight after testing. No shared restart, reload, role change, migration, grant, credential change or write to `wsn_dev` occurred.

### Isolated run

The [standalone verifier](../../apps/backend/scripts/verify-scram.mjs) initialized PostgreSQL 17.12 cluster `7720223718853505560` at `/private/tmp/wsn-scram-upEr5T/data`, bound only to `127.0.0.1:60066`. Its `wsn_iam_test` came from `template0`, owned by a test-only `NOLOGIN` `wsn_owner`. It shares no database files, users, grants or application data with port 5432. No migrations were required.

The verifier checked the new data and HBA paths, port, SCRAM password encryption and all four ordered rules. Rule 1 allows only the local operator via peer on the private Unix socket; rule 2 rejects all other socket users. Rule 3 requires SCRAM for `wsn_app` on `wsn_iam_test` from `127.0.0.1/32`. Rule 4 rejects other IPv4 loopback connections. There is no `trust` rule.

- Fresh test credential: accepted. Both libpq and Postgres.js observed `SYSTEM_USER = scram-sha-256:wsn_app`; session and effective users were `wsn_app`.
- Different generated credential: password authentication failed. Missing credential: the server required a password and noninteractive libpq could supply none.
- A separate, provisioned test login with its own correct credential was rejected by HBA.
- The isolated runtime login had no elevated attributes, memberships, database ownership, ability to assume the owner, database CREATE or public schema CREATE. Zero test connections remained after the suite. The private server was stopped and `pg_ctl status` independently confirmed it was down. The directory was retained, not deleted.

**Authorization is separate.** The fresh cluster has no IAM tables. Read-only catalog checks on the populated 003.3 rehearsal schema on port 5432 confirmed the existing `wsn_app` owns no databases or relations there, cannot assume `wsn_owner`, has no memberships, superuser, CREATEDB, CREATEROLE, replication or BYPASSRLS attributes, and lacks USAGE/CREATE on all seven WSN schemas. It has no effective table or column rights on the 11 IAM/audit tables or EXECUTE on the eight routines. Public schema USAGE remains available. No application rights were added.

### Regression and reproduction

From `apps/backend`, use Node 24 with dependencies installed and a non-root local account with PostgreSQL 17 `pg_config` on PATH. The verifier needs a writable `/tmp`, local peer authentication support and a free loopback port. No URL, password, existing server or application `.env` is needed.

1. Run `npm run typecheck` for strict TypeScript and module boundaries.
2. Run `node scripts/verify-scram.mjs`. Each run creates a **new** private cluster and random port, provisions fresh credentials through psql's password prompt over a pipe, runs the authentication cases and invokes `npm test` with a process-only test URL. Failure or skipped live tests fail verification. The script stops its instance after the checks and retains its directory, including PostgreSQL's private catalog. Do not reuse the directory as an application database. Plain `npm test` without a test URL skips the three live checks.
3. To preserve existing build output, run `npm_config_ignore_scripts=true npm run build -- --outDir dist/verification-0034-$(uuidgen)` on macOS. For a loopback smoke test, start the emitted `server.js` with only `NODE_ENV=test` and an unused `PORT` in its environment. Repeat with a fresh process for each shutdown signal.

Node 24.22.1 and Postgres.js 4.3.0: **47 passed, 0 failed, 0 skipped**, including all three live tests. The existing pool and identity tests now assert the required method and server-reported identity. The four authentication cases above run separately. Pool limits, acquisition and query timeouts, transaction reuse, rollback, nested rejection, error handling and shutdown passed. Typecheck, boundaries and production compilation passed. With the isolated database injected, liveness and readiness returned 200. With no database settings the compiled API returned 200 for `/health/live` and `/api/v1`, 503 for `/api/v1/health`, and 404 for `/api/v1/users`. SIGTERM and SIGINT each logged a clean stop and exited 0.

Loopback tests used no TLS. TLS configuration validation passed, but a live certificate chain and hostname were not tested. Review shared authentication and remediate the previously exposed credential separately before any rollout. See the [unapproved runtime access proposal](architecture.md#runtime-access-proposal--not-approved-or-implemented) for remaining decisions.

## Milestone 003.3 — 2026-12-17

**Passed for isolated migration and runtime verification.** Homebrew PostgreSQL 17.12 on Apple Silicon, data directory `/opt/homebrew/var/postgresql@17`, socket `/tmp`, loopback `127.0.0.1:5432`, cluster ID `7712772258158762624`. Node 24.22.1 and Postgres.js 4.3.0. Preflight found `postgres`, `template0`, `template1`, `learning_psql` and `wsn_dev`, but no `wsn_iam_test`. The local administrative operator created **only** `wsn_iam_test` (OID 16466, owner `wsn_owner`) from `template0`. It initially contained an empty `public` schema and only `plpgsql`. No database was dropped or reset.

Read-only checks before and after found `wsn_dev` (OID 16458) unchanged: seven WSN schemas owned by `wsn_owner`, `public`, no application relations, only `plpgsql`, no PostGIS. No migrations, writes or changes to privileges, roles, credentials or settings were performed on `wsn_dev`. Normal application connectivity was not enabled.

### Migration verification

| Check | Result | Evidence |
| --- | --- | --- |
| Migration 001 | Passed | First normal apply committed; duplicate rejected with `42P06` at `CREATE SCHEMA identity`. |
| Migration 002 | Passed | First normal apply committed; duplicate rejected with `P0001` by the empty-schema guard. |
| Schema verification | Passed | 001 reported the target and role correct and eight `ok` rows before 002. Final inventory: 10 identity tables and one audit table. |
| Constraint verification | Passed | 77 validated constraints: 46 checks, 14 foreign keys, 11 primary keys, six unique constraints. |
| Function verification | Passed | Eight owner-controlled invoker functions, zero definer functions. Function settings, signatures and runtime privileges checked. |
| Trigger verification | Passed | 16 enabled non-internal triggers; catalog bindings and rollback-only behavior fixtures passed. |
| Index verification | Passed | 37 valid, ready, live indexes, including 21 unique indexes. |

For each migration, an intentional `SELECT 1 / 0` immediately before `COMMIT` first raised `22012` in a separate in-memory test copy. After 001 failed intentionally, no WSN schema remained. After the 002 failure, the full 001 empty-schema verifier passed. Each normal run then passed its verifier before and after duplicate rejection. These are **one-time migrations**, not idempotent scripts. No unplanned failure, migration edit or verification bypass was needed.

### Authorization and backend evidence

- `wsn_app` logged in directly, owned zero databases and had no memberships, elevated attributes or ability to assume `wsn_owner`. PostgreSQL denied persistent schema creation. All seven WSN schemas denied USAGE and CREATE. No effective table or column rights on the 11 IAM/audit tables and no EXECUTE on the eight routines. `public` USAGE, database CONNECT and TEMP remain available; `public` CREATE is denied. This is not a claim of zero effective privileges.
- Both rollback fixtures passed, including actual denials of private reads, permission changes, audit writes and helper calls. The owner fixture exercised permission resolution, revocation, credential invalidation and audit behavior. All 11 tables contained zero rows after the fixtures. No test client sessions remained after the backend run.
- The original live integration test passed before extension. Final `npm test`: **47 passed, 0 failed, 0 skipped**. The prior 43 passing tests were preserved. Three tests ran against real PostgreSQL, covering session identity, read-only transactions, commit/rollback via session state and PID, nested rejection, SQL error propagation, queue saturation, cancellation and recovery, HTTP readiness and shutdown. The third new Node test checks exact IAM target selection offline.
- `npm run typecheck` passed including module boundaries. `npm_config_ignore_scripts=true npm run build` ran production `tsc` without deleting `dist/` via the prebuild hook. The compiled API with database settings absent returned 200 for liveness and v1 discovery, 503 for readiness and 404 for users. Both SIGTERM and SIGINT exited 0. With the isolated database injected, HTTP liveness and readiness both returned 200.
- Local socket and loopback authentication were `trust`. A generated, ephemeral test-only value satisfied the backend's nonempty password field; PostgreSQL did not authenticate it. No existing password was used, changed, persisted or printed. This run does not validate password authentication, TLS or independent cluster isolation.

### Repeating the checks

Historical 003.3 procedure only. The shared `trust` server no longer satisfies the backend's SCRAM requirement. Use the 003.4 verifier above for current backend tests; do not point it at this shared database.

1. Independently verify the instance, database name, OID, owner, contents and absence of other clients before running anything. Never infer isolation from the name or OID alone. The current test database is already migrated. Stop on any conflict; do not drop, reset or replace it.
2. From `apps/backend`, run `node scripts/rehearse-iam.mjs verify 16466` **only after confirming that OID**. It checks the final catalog and runs both rollback-only SQL fixtures on separate sessions. The manual harness targets the local `/tmp` socket on 5432, disables password prompts and credential-file fallback, and requires the existing restricted and owner logins. It does not provision roles or databases.
3. Only on a separately approved, empty `wsn_iam_test`, use `node scripts/rehearse-iam.mjs fresh <verified-oid>` instead. It renders test copies in memory, replacing only the exact quoted database guard literal and checking the round trip. It performs the failure checks described above and commits the normal migrations. Never run the original development-targeted files as test scripts. The 001 verifier expects empty schemas and must precede 002.
4. Supply `WSN_TEST_DATABASE_URL` **only to the test process**, targeting `wsn_app` on the verified test instance and exactly `wsn_iam_test`. Use test-only credentials; do not use application `.env`, a shared secret or an owner URL. The local run used loopback with `sslmode=disable`; remote targets require verified TLS. Stop the SQL harness before running `node --import tsx --test tests/database.integration.test.mjs` or `npm test`. Without this variable the three live checks are skipped, not passed.

**Outstanding:** Remediate the old credential independently. Review login authentication and TLS, approved public/staff execution permissions, authentication and session policy, request-level audit attribution and retention, and controlled founder provisioning. F01–F03 and D21 are unchanged. This rehearsal does not accept any proposed ADR, product policy or deployment.

## Milestone 003.2 — 2026-12-17

From `apps/backend`, `npm run typecheck` (including the import check) and `npm run build` passed. `npm test` discovered 44 tests: **43 passed, 0 failed, 1 skipped**. All 31 earlier tests passed. A separate compiled-server smoke test with no database configuration returned 200 from `/health/live`, 503 from `/api/v1/health` and exited with code 0 on SIGTERM.

The [database unit suite](../../apps/backend/tests/database.test.mjs) exercises configuration, explicit pool limits, credential isolation, readiness success/failure/timeout, sanitized HTTP responses, scoped transactions, failure preservation and shutdown. The transaction tests model Postgres.js lease behavior with an injected driver; these tests do not establish actual PostgreSQL behavior. The runtime creates a single lazy pool, denies new work on shutdown and closes after HTTP drains. See the [database boundary and configuration names](architecture.md#postgresql-infrastructure).

**Isolated PostgreSQL test skipped:** `WSN_TEST_DATABASE_URL` was not supplied. No PostgreSQL connection was made, no live database (including `wsn_dev`) was modified and no migrations, grants, provisioning or cleanup were executed. Real catalog checks, TLS, server timeouts and driver behavior remain unverified.

Before running the [integration test](../../apps/backend/tests/database.integration.test.mjs), independently verify a separate PostgreSQL 17 test instance, a database whose name ends in `_test`, and a dedicated test credential for its non-owner, restricted `wsn_app` login. A name suffix cannot prove isolation. Never use ordinary application credentials, an owner login or a URL for `wsn_dev`. Inject `WSN_TEST_DATABASE_URL` into the test process only. The guard accepts a PostgreSQL URL with explicit host, user, password and database; only `sslmode` is permitted as a query option. The same TLS and D21 checks apply as in the runtime. Tests do not load `.env` or fall back to application connection settings.

Run `node --import tsx --test tests/database.integration.test.mjs` or `npm test`. The test uses a single-connection pool, checks readiness and observes commit/rollback through a session-local application name and backend PID. No schema, table, record, extension, role change or migration is required. The session ends when the pool closes. A successful probe is not approval of a public or staff operation.

## Historical backend verification — 2026-12-14

These results refer to an earlier implementation, not the current database or runtime.

| Check | Actual result |
| --- | --- |
| Existing `npm test` before changes | Passed discovery, 0 tests |
| Strict typecheck, including tests/scripts | Passed |
| TypeScript import boundary check | Passed |
| Clean production compilation | Passed |
| New automated suite | 9 passed, 0 failed |
| HTTP health/routes/errors | Passed injected healthy/unhealthy DB, v1 registration, unfinished routes returning 404, malformed JSON, oversized body, correlation IDs |
| Transactions | Passed commit, rollback, release and broken-client disposal using a fake client; no live database write tests |
| Rate limiting | Passed concurrent increments, expiry, production memory-store rejection and fail-closed store errors |
| WebSockets | Passed default 401, origin rejection, authorized status publication, coordinate rejection, denied rooms, message limits, heartbeat cleanup and graceful close |
| Compiled runtime + live database | Health 200; SIGTERM and SIGINT each exited 0 and logged completed shutdown |
| PostgreSQL using unchanged host-shell environment | Failed ENOTFOUND; configured hostname is not resolvable from the host |
| PostgreSQL via published localhost:5435 | Connected using existing credentials; `identity.users` exists |
| PostGIS catalog check | Neither available nor installed |
| Migration state | No repository ledger; cannot establish applied migration history from table existence |
| Docker Compose config | Passed `docker compose config --quiet` |
| Multi-stage production Docker build | Passed |
| Dependency audit | 0 vulnerabilities after replacing Nodemon with tsx |
| Working-tree whitespace check | Pre-existing extra blank line in user-modified users.controller.js; preserved |

Initial tests inside the sandbox failed with EPERM opening local sockets. They passed after rerunning with network permission. The host shell also selected a broken Homebrew Node 25 binary; executed checks used installed Node 24 explicitly. No test failures were concealed.

No database writes, migrations, extension installation, container replacement, deployment or Git commit were performed. The Docker image was built locally. Authentication workflows and distributed rate-limit storage remain unimplemented, and the default runtime rejects WebSocket authentication until a verified-session adapter exists. See architecture.md for migration and next-milestone details.
