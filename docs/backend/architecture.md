# WSN backend architecture

## Current foundation — Milestone 003.4

From `apps/backend` on Node 24, run `npm ci`, `npm run typecheck`, `npm test`, then `npm run dev` for local development or `npm run build` followed by `npm start` for compiled JavaScript. The build replaces `dist/`. Only `src/**/*.ts` is authoritative. The API-only Dockerfile and Compose service do not provision or connect to PostgreSQL. Compose binds to localhost and checks liveness, not readiness.

`src/server.ts` validates `NODE_ENV` and `PORT`, owns the listener and drains HTTP before closing dependencies on SIGINT/SIGTERM. Development can load a local `.env`; existing process values take precedence. Development/test default to loopback port 3000. Production requires an explicit port and listens on all interfaces. `src/app.ts` constructs Express without opening sockets.

- `GET /health/live` returns 200 for process liveness without touching PostgreSQL. `GET /api/v1` returns the service name and version. `GET /api/v1/health` only returns 200 on a successful, restricted-session database probe. No authentication, product routes or WebSockets are enabled.
- Each request gets a server-generated `X-Request-ID`. JSON errors carry `error.code`, `error.message` and `error.request_id`. HTTP logs exclude URLs, headers, bodies, address data and exception details. JSON parsing is limited to 1 MiB. No proxy trust or cross-origin access is enabled.
- `src/api/v1` owns HTTP translation. Feature services own use cases; repositories own persistence and never receive Express objects. Other modules use only `src/modules/<feature>/index.ts`. `npm run typecheck` checks literal imports for these boundaries and API version isolation. Add infrastructure, realtime and domain directories only as real adapters and use cases arrive.
- `src/core/security/rate-limit.ts` accepts a shared atomic admission operation and fails closed on invalid decisions or store errors. No policy or backing store is mounted. Do not expose protected operations without reviewed limits, trusted actor resolution and independent database enforcement.

### PostgreSQL infrastructure

The installed **Postgres.js 4.3.0** (`postgres`) supports bound template parameters, a bounded lazy pool, separate queue/connect/query timeouts, query cancellation and callback transactions. The existing IAM adapter already used its tag syntax. A second driver is unnecessary.

**Authentication:** Every runtime pool now sets `require_auth: "scram-sha-256"`. The driver refuses a startup exchange without SCRAM, including a server accepting the requested user via `trust`. This requirement is not an environment toggle. A password field alone did not guarantee that the server checked it. SCRAM proves login identity; it neither encrypts subsequent SQL traffic nor confers application permissions. Verified TLS and independent privilege checks remain necessary.

`src/infrastructure/database/` contains the composition boundary (`index.ts`), Zod settings (`config.ts`), the restricted-session probe (`health.ts`) and the scoped repository capability (`transaction.ts`). `src/server.ts` creates at most one runtime pool. Only the readiness callback reaches Express. The import check keeps the driver inside database infrastructure. Repositories accept `RepositorySql`, own their parameterized SQL and map results to typed values. The IAM helper adapter is **not mounted** or granted access.

**Configuration names:** `WSN_DB_RUNTIME_APPROVED`, `WSN_DB_HOST`, `WSN_DB_PORT`, `WSN_DB_NAME`, `WSN_DB_USER`, `WSN_DB_PASSWORD`, `WSN_DB_POOL_MAX`, `WSN_DB_ACQUIRE_TIMEOUT_MS`, `WSN_DB_QUERY_TIMEOUT_MS`, `WSN_DB_IDLE_TIMEOUT_MS`, `WSN_DB_TLS`. Supply these through the process environment, separately from local HTTP `.env` settings. Never use previous credentials. No fallback database URL, user, host, database, port or password. TLS verifies the certificate and host by default; disabling TLS is only permitted on loopback in development/test.

**D21:** Disabled by default. Before explicitly opting in, an operator must independently verify the target and restricted `wsn_app` login, confirm no privileged memberships, ownership or sensitive access, and provision a fresh credential. The opt-in is an operational gate, not proof of privileges. No app or migration login is created. Owner, superuser and other login names are not accepted. Actual privileges can only be checked **after** connection: a parameterized `SELECT 1` against PostgreSQL 17 catalogs requires the configured database, matching login/effective role, no database ownership or creation rights, elevated attributes or memberships, no creation in WSN schemas, no private schema usage and no direct WSN base-table or column privileges. No application tables, migrations or extensions are prerequisites. A failure denies readiness and repository work. These checks do not replace grant review or PostgreSQL enforcement. No staff or sensitive capability is wired; future approved execution identities need separate, explicitly injected capabilities. No ADR or product decision is approved here.

**Readiness and lifecycle:** Missing, invalid or disabled configuration, driver failure, rejected session, timeout and shutdown produce a sanitized 503 while HTTP is available. Concurrent requests share an in-flight probe, never a cached success. The deadline is the smaller of three seconds and the combined acquisition and query limits; expiration requests cancellation. Driver queue/connect limits bound acquisition. Driver query cancellation and PostgreSQL statement and idle-transaction timeouts bound work. On shutdown, stop accepting HTTP and new database work, drain HTTP for up to ten seconds, then end the pool once with a three-second limit. The process deadline remains fifteen seconds.

**Transactions:** `transaction(work)` uses `begin("read only", ...)` and checks the session on the leased connection before handing the callback a scoped tag. Await every statement. Success commits; failure rolls back and preserves the original callback failure even if rollback fails. Postgres.js releases the lease in `finally`. Nested transactions, escaped tags and new queries after shutdown are rejected. There is no raw client, write surface or automatic migration runner in the API.

### Isolated verification boundary

Milestone 003.3 used `wsn_iam_test`, created from `template0` on the existing PostgreSQL 17.12 server. It has independent application schemas and data, **not** a separate cluster: roles and authentication configuration are shared. The [manual rehearsal](../../apps/backend/scripts/rehearse-iam.mjs) uses `wsn_owner` only for SQL migration/verification and owner fixtures, never for backend requests. Runtime fixtures and Postgres.js use `wsn_app`. The normal application remains disabled for database access by default; `WSN_TEST_DATABASE_URL` belongs only to the integration suite.

The shared Homebrew server uses `trust` for the socket and loopback. The observed denials prove privileges **as the selected role**, not password verification. Its configuration remains unchanged. The hardened driver is incompatible with that authentication setup by design.

Milestone 003.4 uses a different cluster, initialized from scratch with no application objects. The [SCRAM verifier](../../apps/backend/scripts/verify-scram.mjs) uses a private peer-authenticated operator socket for setup and an IPv4 loopback listener for the restricted test login. It checks ordered HBA rules, password outcomes and PostgreSQL's `SYSTEM_USER` independently of the application configuration. Only the child test suite receives `WSN_TEST_DATABASE_URL`. No normal application opt-in, migrations, grants or changes to shared credentials occur. See [evidence and reproduction](verification.md#milestone-0034--2026-12-17).

### Runtime access proposal — not approved or implemented

Keep all clients behind the API. Inject only the database capability required by a use case. Public and staff operations should use independent, bounded pools and credentials with separately enforced database rights. Do not select an execution identity from client input or elevate the public connection. Review the combined connection budget before adding pools.

- **Public reads:** define the fields, spatial precision and publication states safe for anonymous browsing, including F02 provisional warnings. Exclude source reports, reporter identity and precise locations.
- **Community submissions:** separate authenticated submission from public reads and from staff review or publication. Resolve actor and admission evidence server-side under F01/F03. Specify the ranger exception separately.
- **Staff:** enumerate permitted actions and scope per operation. Decide which approvals and audit evidence are prerequisites. Staff access must not imply unrestricted data access.
- **Sensitive locations:** require a distinct decision on purpose, precision, approval, disclosure logging and expiry. Super Admin status alone must not reveal precise coordinates.
- **IAM:** decide how identity and session evidence is verified and revoked and how to provision the founder securely. Limit results to what the caller needs; do not expose credential stores.
- **Audit:** define trusted actor/request attribution, write atomicity, failure handling, read access and retention independently of the database service login.
- **Migrations:** keep ownership and deployment credentials outside the API, with no runtime path to assume the owner.

Before implementation, approve the operation-to-identity mapping, database enforcement mechanism, negative permission tests and credential lifecycle. No final grants, role names or execution policies follow from this proposal. F01–F03 and D21 remain Accepted; ADR 001–008 remain Proposed.

## Historical implementation notes

The sections below and the [2026-12-14 verification report](verification.md) describe an earlier revision. Its database, authentication, WebSocket, deployment and verification instructions **do not describe the current runtime**. Do not run those historical database commands for this milestone.

## Audit and preservation

The initial backend was an Express 5 ES-module scaffold with a `pg` pool, a database health route and an empty auth router. Startup was broken by `router/index.js` in `src/app.js`; another router was placed after terminal middleware. Configuration validated PORT but did not export it. Users imported nonexistent relative config files and an uninstalled Zod. Auth referenced undefined repository, bcrypt and token functions. Users, sightings and notifications had no working endpoints. No automated tests existed.

Database errors were logged raw, request correlation was absent, the pool was not closed on shutdown, and Docker ran a development watcher as root. The environment example omitted database settings. Credentials were already ignored; `.env` has not been read into output or modified.

Initial user changes preserved byte-for-byte: `server.js`, `src/config/db.js`, `src/config/env.js`, `src/modules/users/users.controller.js`; deletion of `src/database/migrations/identity.sql`; untracked `001_create_users.sql`, `users`, and `apps/frontend/`. All legacy JavaScript modules remain. The migration drafts contain an invalid username seed, a detached RETURNING clause, SQL colon syntax and an incomplete default. No migration was applied or rewritten. Existing live table: `identity.users`; applied migration status remains unknown without a ledger. No application data was read.

## Runtime and boundaries

Node 24, strict TypeScript with NodeNext ESM, Express 5 and node-postgres remain the foundation. `src/app.ts` constructs the app with an injected health dependency; `src/server.ts` owns configuration, the pool, HTTP and WebSocket lifecycle. Only TypeScript is compiled into a freshly cleaned `dist/`; old JavaScript is neither compiled nor imported. Use `npm run dev`, `npm run typecheck`, `npm run build`, `npm start`, and `npm test` from `apps/backend`. Do not use legacy `node server.js`.

Middleware order is correlation/logging, security headers, limited JSON parsing, versioned routes, not-found, then centralized errors. Logging uses allowlisted metadata, never request bodies, query strings, credentials or raw database errors. Correlation IDs are server generated. Proxy trust remains disabled until known proxy hops are configured. No cross-origin HTTP access is enabled by default.

`src/api/v1/` owns HTTP routing and future version-specific controllers and request/response Zod schemas. The available routes are `/api/v1`, `/api/v1/health` (database readiness), `/health/live` (process liveness), and `/api/v1/ws` (authenticated upgrade boundary). Unfinished feature routes return 404. No placeholder login or user-data endpoints are exposed.

When implementing a feature, place business use cases in `src/modules/<feature>/`, queries in that module's repository, and export only its supported services/types through `index.ts`. HTTP controllers call services and translate DTOs; repositories never receive Express objects. Other modules and API versions must use the public index rather than internal repositories. `scripts/check-boundaries.mjs`, run by typecheck, checks literal ESM imports for module boundaries, API version coupling and accidental legacy JS imports. It is a static guard; computed imports must not be used to bypass it. Runtime boundary inputs and outputs need explicit Zod schemas. Reserve identity for authentication capabilities; the legacy auth draft is not an implementation.

Only needed directories were created. Future wildlife, reports, geospatial, alerts, safety, media, emergency, administration, audit, jobs and infrastructure adapters will be introduced with real use cases. No frontend or documentation portal was implemented.

## API lifecycle

A future v2 gets its own routes, controllers and schemas under `api/v2`, reusing shared module services. Never import v1 contracts into v2 or put version branching inside a repository. Additive changes require contract tests; incompatible payload or semantic changes require a new version. Before deprecation, inventory consumers, publish a migration guide and an agreed support window, and add standards-compliant deprecation/sunset metadata to affected responses. Track version usage without logging sensitive payloads. Retire only after the announced window and consumer migration review; use a documented 410 response during retirement before removing routing. No v2 or retirement headers are enabled now.

## Database

Configuration preserves DB_HOST, DB_PORT, DB_NAME, DB_USER and DB_PASSWORD. The pool has bounded connection/query/idle-transaction timeouts and an error listener. Transactions acquire one client and release it in all paths; failed rollback destroys the client. Use parameterized SQL inside repositories. Optional DB_SSL=verify-full uses certificate verification; never disable certificate verification for convenience.

Startup checks connectivity and reads PostGIS availability/installation from PostgreSQL catalogs; no extension is created. Readiness returns a sanitized 503 on failure. Shutdown drains HTTP/WebSocket connections and ends the pool, with a 15-second process deadline. The transaction pattern follows [node-postgres guidance](https://node-postgres.com/features/transactions).

`npm run db:verify` performs read-only connectivity, extension and table-catalog checks. In this workspace, the configured Docker hostname does not resolve from the host shell. Use `DB_HOST=127.0.0.1 DB_PORT=5435 npm run db:verify` for the published local database port; leave `.env` unchanged. Verification succeeded this way. PostGIS is neither available nor installed in the current PostgreSQL image; geospatial queries remain disabled. Plan a reviewed PostGIS-capable image/extension migration before geospatial work, preserving the existing volume.

Future migrations belong in `database/migrations/`; its README explains baseline reconciliation. No automatic migration runner exists until the live schema and migration history are reconciled.

## Real time

`ws` shares the HTTP server at `/api/v1/ws` using an upgrade handler, following [ws lifecycle examples](https://github.com/websockets/ws#readme). The default runtime denies upgrades with 401 because authentication is incomplete. Inject a real verified-session adapter to enable connections; it receives an abort signal and must honor cancellation. Do not authenticate using query-string tokens. Browser Origins require an explicit WS_ORIGINS allowlist. A missing Origin does not bypass authentication.

Connection and room managers are separate from the validated publisher. The only room is `system:status`, permitted only by the authenticated principal's server-side room list. Commands and event envelopes are strict Zod contracts; events include version, UUID, timestamp, type and status data. Coordinates and additional fields are rejected. No wildlife data is published.

Heartbeat pong tracking terminates dead peers. Payloads are limited to 4 KiB, compression disabled, messages limited to 20 per 10 seconds per connection, connections/pending upgrades capped at 1,000 per process, authentication bounded to 5 seconds, and slow consumers closed above 64 KiB buffered data. Shutdown sends 1001 then terminates peers after a grace period. Tests exercise authenticated adapters, denied connections, room authorization, payload validation, heartbeat, limits and shutdown. The production runtime deliberately has no test authentication adapter.

Connection/room state and publication are local to one process. Before horizontal scaling, add a shared event distribution adapter with authorization preserved at delivery, and shared upgrade/account limits. No Redis dependency was introduced.

## Security and rate limiting

`core/security/rate-limiting` supplies configurable fixed-window policies and a store interface requiring atomic increment with expiry. The development/test memory store mutates synchronously and has bounded capacity; it is explicitly rejected for production. Shared-store errors must fail closed, returning a sanitized service-unavailable response rather than allowing authentication. A shared Redis implementation should execute increment and initial TTL assignment in one Lua operation, returning count and reset time; separate GET/SET or INCR/EXPIRE calls do not satisfy this contract. Redis is planned, not currently operational.

| Operation | Limit | Required key dimensions | Enforcement point |
| --- | --- | --- | --- |
| Login failures | 5 / 15 min | IP + normalized account | Record failed credential checks; check lockout before verification |
| Login burst | 3 / 10 sec | IP + normalized account | Before each login attempt |
| MFA/OTP | 5 / 10 min | Session + user | Before verification |
| Password reset | 3 / hour | Account + IP | Before scheduling reset, with uniform response |
| Refresh | 20 / hour | User + token family | Before rotation |

The helper normalizes account identifiers and HMAC-hashes unambiguous key parts; use a shared secret outside source control. Callers must supply every documented dimension and the operation namespace. These policies are infrastructure, not evidence that authentication is implemented. Failure counting needs careful admission/reservation semantics to cap parallel in-flight attempts, tested with the shared store before enabling login. Fixed windows permit boundary bursts; login burst and long-window failure policies must work together.

Registration and verification need account/IP and recipient limits; general API needs IP plus authenticated principal budgets; WebSocket upgrades need IP/user budgets and messages need per-user/shared limits when scaled. Set these thresholds from observed traffic and threat analysis. Add controlled proxy trust before using forwarded client IPs. Authentication, password hashing, session/token lifecycle, token family rotation, MFA, reset/verification email and role authorization remain future work. Do not expose the legacy auth draft.

## Build, deployment and checks

Docker is a multi-stage Node 24 build; the final image contains compiled TypeScript and production dependencies and runs as user `node`. Compose preserves PostgreSQL 17 and its named volume, removes source bind mounts from the production app, and waits for database health. Existing containers were not restarted or replaced. A deployment must rebuild explicitly; local development uses `npm run dev`.

Runtime additions: Zod (validation), ws (WebSockets), Pino (JSON logging). Development additions: TypeScript, tsx, Node 24/Express/pg/ws types, Prettier. Nodemon was removed after replacement by tsx; Express, pg, dotenv and cors were retained. Lockfile updated. New code lives in `src/core`, `src/infrastructure/database`, `src/realtime`, `src/api/v1`, app/server TypeScript entries, tests and scripts. Modified existing files are package/lockfile, Dockerfile, Compose, ignore files, environment example and root README; legacy source and SQL drafts remain unchanged.

Run `npm run typecheck`, `npm run build`, `NODE_ENV=test npm test`, `npm run db:verify`, and `docker compose config --quiet`. `scripts/smoke-runtime.mjs` launches compiled servers on local port 13091 and checks real database readiness plus SIGINT/SIGTERM exit; use the host DB overrides above. Network-bound tests require permission to open loopback sockets. Baseline test discovery found zero tests; the new suite contains nine tests. No production deployment or database writes are part of verification.

Next milestone: reconcile and baseline the identity schema, then implement tested registration/login/session use cases with password hashing, a shared atomic limiter, versioned contracts and verified-session WebSocket authentication. Geospatial feature development must wait for explicit PostGIS provisioning.
