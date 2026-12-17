# ADR 002 — Password Storage and Authentication Boundary

Status: **Proposed**. Date: 2026-12-14. Decision owner: Thando Mpofu. Approval is limited to Package A, the 003.11 hashing design and the 003.12 local screening requirements below.

**Package A · 003.9 · 2026-12-17:** Founder approved Argon2id preference, private PHC-style verifiers intended for `identity.password_credentials`, bounded asynchronous operation, exact 15–128 Unicode character / 512 UTF-8 byte policy without composition rules or truncation, injectable common/compromised-password screening and conservative invalidation on replacement. [Implemented and tested in isolation](../002-identity-access.md#isolated-password-credentials--0039).

**Founder-approved hashing design · 003.11 · 2026-12-17:** Native asynchronous Node.js `crypto.argon2`, Argon2id v19 **B only**: 32,768 KiB (32 MiB), three passes, one lane, fresh 16-byte random salt, 32-byte tag, canonical unpadded PHC encoding. Neither alternative cost profiles nor a fallback implementation are accepted by the approved path. This supersedes the earlier algorithm and cost recommendations, **not** the rest of this ADR.

**Founder-approved screening requirements · 003.12:** Local membership only, authenticated offline updates, no external transmission of plaintext passwords, explicit denial when screening is unavailable and low resource consumption. The [signed screening evaluation](../../backend/screening-00312.md) met lookup targets. The historical Django resource matched only 48 entries by length and is not sufficient production coverage.

**Not approved:** production activation, exact runtime/image release, deployment limits, production dataset and licensing, freshness window, signing and recovery operations, persistence, database privileges, HTTP or account workflows, sessions or tokens. See the [implemented credential boundary](../002-identity-access.md#approved-hashing-boundary--00311).

## Context

Earlier design preferred database password comparison while allowing Node bcrypt and a public hash-returning function. Those alternatives conflict with the new Argon2id direction and password-hash isolation.

## Problem statement

Node must read a verifier to check Argon2id, but public/community SQL credentials must not obtain password hashes or mint identities.

## Options considered

Database bcrypt; Node Argon2id through public credential; Node Argon2id through a dedicated auth credential. Recommend the dedicated auth boundary, subject to explicit approval.

## Recommended decision

The proposed dedicated authentication capability (working label `wsn_auth`, not provisioned) alone may execute a parameterized exact-account lookup returning internal user id, private verifier, credential_version and status to the authentication service; public/staff pools cannot call it or select the column. No bulk listing. Auth module alone has this pool; responses/logs/events never receive the verifier.

Normalize account lookup consistently, not password bytes. Unknown accounts use equivalent dummy verification and the same 401 INVALID_CREDENTIALS as wrong passwords, revoked or inactive accounts; avoid account-existence timing/status differences. Rate-limit before expensive hashing. Benchmark parameters on deployment hardware; OWASP's current minimum is a floor, not a capacity plan.

After verification, an auth-only complete-login operation rechecks status and credential_version under lock before creating the session and tokens. Hash verification occurs outside a long database transaction. A concurrent reset invalidates the version and prevents login with an old verifier. This trusts the dedicated authentication service, not a caller-supplied user id. Credential compromise of wsn_auth can impersonate users: record this trust boundary rather than claiming database proof of Argon2 execution.

For subsequent operations recommend opaque access tokens, hashed in identity.session_tokens, bound to a live auth session. Database API functions hash the presented high-entropy token and derive the actor from its stored session; arbitrary actor ids, role flags and SET LOCAL settings do not authorize access. Replacing the old JWT proposal requires separate approval. PostgreSQL 17 provides built-in SHA-256 for binary token hashing; no pgcrypto dependency is required for this choice.

Reset/verification tokens are random, hashed, purpose-bound, single-use and expiring. Store no plaintext password in SQL, logs or queues. Reset request/registration/verification delivery responses are uniform 202 envelopes; token consumption, credential version change, session revocation and audit commit atomically. Do not put tokens into analytics/referrer logs. Require recent reauthentication for password/email changes.

## Security implications

The auth service is a trusted credential boundary; functions do not magically make returned hashes secret from it. No public hash query or client actor assertion is acceptable. Dedicated auth pool never grants GPS access.

## Operational implications

Use the approved native implementation. Node `>=24.7.0 <25` and the asynchronous API are required. `assertCredentialRuntime()` checks both at candidate construction; no HTTP server activation is required. Pin and requalify a supported security-patched release and container digest before deployment; the current Docker tag still floats. The shared two-active/two-waiting/1,000 ms controller is a **candidate**, not an approved capacity limit. Qualify memory, concurrency, dummy verification and abuse controls with the real provider. Secrets stay out of SQL text and observability. Session storage outage fails closed.

## Evaluation evidence · 003.9

**Candidates, not production choices.** Both use asynchronous native computation with explicit Argon2id v19 inputs. Both need resource admission before dispatch, compete for worker capacity, and lack in-flight cancellation through the evaluated interfaces. Both verified each other's profile A PHC output on both platforms. Timings use the same WSN screening fixture, PHC encoding, bounded parser and constant-time tag comparison, not different library defaults.

- [Node crypto](https://nodejs.org/docs/v24.22.1/api/crypto.html#cryptoargon2algorithm-parameters-callback): `argon2` added in 24.7.0; the 24.22.1 manual labels crypto stable, with no separate experimental marker on this entry. Relatively new API. Callback returns raw bytes; WSN supplies random nonce, encoding, strict parsing and comparison. Built-in numeric limits are far broader than our allowlist; memory is in KiB rounded to a multiple of four times lanes. All three tuples are exact. No addon build or extra runtime package. Pin and test a supported Node patch before adoption: `engines: 24.x` also permits versions lacking this API, `@types/node` is 26.6.12 and the Docker tag floats.
- [node-argon2](https://github.com/ranisalt/node-argon2) `argon2@0.45.3`: registry metadata last modified 2026-12-12; Node >=16.17, Node-API 8 prebuilds. Async PHC hash/verify and raw derivation. Tested its own encoded API for interoperability, then raw derivation for comparison. Its permissive algorithm/cost handling is not the WSN policy. macOS ARM64 and Debian ARM64 prebuilds loaded with install scripts disabled. Normal install uses `node-gyp-build`; unsupported platforms may need a compiler toolchain not in the slim runtime. Adds transitive packages, artifact provenance and patching responsibilities. No package or lockfile change: only a temporary, isolated npm prefix.

**Method.** Apple M4 ARM64, macOS 27.2.1 (Darwin 27.2.0), 10 available CPUs, 16 GiB, Node 24.22.1. Same machine, Docker 29.10.1, Dockerfile base `node:24-bookworm-slim` ARM64 (digest `sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8`), Linux 7.0.14-linuxkit, glibc 2.36, 5 available CPUs, 5.29 GiB VM memory, Node 24.24.0. Network disabled and mounts read-only. This is not production hardware or a deployed API.

[Harness](../../../apps/backend/scripts/benchmark-credentials.mjs): sequential isolated processes per engine/profile, synthetic random input, one warmup hash and verify per process. A = 19 MiB/2 passes, B = 32 MiB/3, C = 64 MiB/3; all one lane, 16-byte salt and 32-byte output. Per operation: 24 serial calls, then 24 in six batches of four with two active and two waiting, 10 s deadline. Timed samples total 18.38 s macOS and 19.88 s Linux (576 operations each), excluding startup, warmup, interoperability and saturation. For every engine/profile/platform, a separate eight-verification burst completed four and rejected four at capacity. No credentials were stored or printed.

Each cell below is **median ms / p95 ms / operations per second**. Latency includes queue wait. Median averages the middle pair; p95 is nearest rank. `N` = Node, `E` = external. Last columns are **hash / verify** at concurrency two. RSS is maximum sampled process RSS, not incremental Argon2 memory. Event-loop delay p95 at 2 ms resolution was 2.3–2.6 ms on macOS and 2.5–2.7 ms on Linux across all runs.

| Host / engine / cost | Serial hash | Serial verify | Two hash | Two verify | Mean wait ms | Peak RSS MiB |
| --- | --- | --- | --- | --- | --- | --- |
| Mac N A | 13.5/14.2/73.7 | 12.5/13.4/79.4 | 22.2/30/133.6 | 22.1/29.8/134.9 | 7.5/7.4 | 55.6/55.7 |
| Mac E A | 11.7/11.8/85.1 | 11.5/13.9/84.2 | 21.1/28.1/142.6 | 20.7/28/144.5 | 7/6.9 | 55.8/56.1 |
| Mac N B | 36.1/37.1/27.6 | 35.7/36.6/28 | 60.7/80.5/49.5 | 60.7/82.3/49.6 | 20.1/20.1 | 81.5/81.5 |
| Mac E B | 33.7/34.6/29.6 | 33.2/35.4/29.9 | 57/77/52.4 | 57/83.1/52 | 18.9/18.8 | 82.1/82.4 |
| Mac N C | 78.5/80.8/12.7 | 78.2/79.5/12.8 | 132.9/171.6/23.3 | 126.7/170.6/23.6 | 42.9/42.3 | 145.5/145.6 |
| Mac E C | 73.5/74.9/13.6 | 73.4/74.8/13.6 | 120.4/158.7/25.2 | 118.3/160.5/25.2 | 39.6/39.5 | 146.6/146.9 |
| Linux N A | 13/17.6/73 | 12.3/12.6/81.5 | 22.2/30/134 | 21.9/29.8/134.5 | 7.5/7.4 | 186.8/187.1 |
| Linux E A | 14.1/15.5/70.2 | 14/14.3/71.1 | 32.2/36/111.4 | 24.4/33.1/121.8 | 9/8.2 | 130.1/131 |
| Linux N B | 36/36.5/27.8 | 36.1/36.5/28 | 58.3/79.1/50.8 | 58.8/80.8/50.3 | 19.6/19.7 | 118.2/118.3 |
| Linux E B | 40.9/41.6/24.5 | 41.1/42.8/24.4 | 66.3/88.8/45.2 | 72.5/100.6/42.8 | 22.1/23.5 | 118.5/118.9 |
| Linux N C | 75.4/76.9/13.2 | 75.1/79.7/12.8 | 123.4/164.1/24.3 | 124/167.6/24.2 | 41.1/41.4 | 182.8/182.9 |
| Linux E C | 86.6/89.3/11.5 | 86.7/88.9/11.5 | 139.9/187.9/21.4 | 138.8/188.7/21.3 | 46.6/46.4 | 183/183.3 |

**Recommendation for review:** take native Node and B into sustained deployment-class testing. The addon had higher macOS throughput but native led on Linux without a new binary dependency. B adds work over A while roughly doubling Linux native throughput versus C. C offers greater memory cost if the deployment budget permits. Profile A's Linux RSS was unexpectedly high relative to B, even serially; do not infer per-job memory from these samples. Recheck allocator behavior, worker contention, realistic blocklist work, concurrent HTTP load, longer-tail latency and memory ceilings on target hardware. The short run and different Node patch levels do not justify a production selection.

### Reproduction

From `apps/backend` with dependencies already installed, on a compatible Node 24 patch. Use a fresh evaluation directory and output path; bypass the normal destructive prebuild cleanup. The second harness argument is optional for native-only runs. Never use real credentials.

```sh
out="dist/verification-0039-$(uuidgen)"
candidate="$(mktemp -d)"
npm_config_ignore_scripts=true npm run build -- --outDir "$out"
npm install --prefix "$candidate" --ignore-scripts --no-save --no-package-lock --no-audit --no-fund argon2@0.45.3
node scripts/benchmark-credentials.mjs "$out" "$candidate"
docker run --rm --read-only --network none --user node \
  --mount "type=bind,source=$PWD/$out,target=/compiled,readonly" \
  --mount "type=bind,source=$PWD/scripts/benchmark-credentials.mjs,target=/bench.mjs,readonly" \
  --mount "type=bind,source=$candidate,target=/candidate,readonly" \
  node:24-bookworm-slim node /bench.mjs /compiled /candidate
```

## Production readiness review · 003.10

**Historical evaluation.** See the [founder review and resource budget](../../backend/credential-readiness-00310.md) and [aggregate Linux evidence](../../backend/credential-load-00310.jsonl). The review extends the short 003.9 benchmark with the real HTTP stack, bounded CPU and memory, allocator controls and recovery trials. The results are not interchangeable with the standalone timings above. Only Package A was approved at that time. The 003.11 decision above does not turn the evaluation limits into production settings.

## Database implications

Migration 002 models credential_version on users plus auth_sessions, session_tokens and account_tokens. Proposed: store 32-byte SHA-256 digests for random tokens; password verifiers remain Argon2id strings, never SHA-256 passwords.

## Migration implications

Preserve unknown legacy hashes. Only rehash a supported legacy hash after a genuine successful verification; otherwise require a reviewed reset path. Do not invent email verification times, statuses or passwords.

## Testing requirements

Unknown/wrong/inactive account parity; no hash in DTO/log/event; public/staff SQL denial; credential-version reset race; one-use token race; invalid/expired session and arbitrary actor spoofing fail; password reset revokes sessions.

## Rejected alternatives

Hash-returning function granted to public pool; plaintext passwords in SQL; trusting JWT claims or actor GUC without database-verifiable session binding; silent conversion of legacy hashes.

## Open questions

Should WSN use opaque tokens instead of JWTs and a dedicated auth pool? Review the deployment workload budget after provider qualification, the blocklist provider and reset/verification TTLs (proposed 15 minutes/24 hours).

## Approval requirements

Founder approval of the trust boundary and token format; security review of verifier handling before implementation. References: [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [PostgreSQL binary hashing](https://www.postgresql.org/docs/17/functions-binarystring.html).

Related: [decision register](README.md), [architecture](../architecture.md), [schema](../schema.md), [product requirements](../../product/requirements.md).
