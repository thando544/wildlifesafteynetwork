# Backend verification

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
