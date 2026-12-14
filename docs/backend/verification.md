# Backend verification — 2026-12-14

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
