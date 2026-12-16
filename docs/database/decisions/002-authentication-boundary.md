# ADR 002 — Password Storage and Authentication Boundary

Status: **Proposed**. Date: 2026-12-14. Decision owner: Thando Mpofu. No founder acceptance recorded.

## Context

Earlier design preferred database password comparison while allowing Node bcrypt and a public hash-returning function. Those alternatives conflict with the new Argon2id direction and password-hash isolation.

## Problem statement

Node must read a verifier to check Argon2id, but public/community SQL credentials must not obtain password hashes or mint identities.

## Options considered

Database bcrypt; Node Argon2id through public credential; Node Argon2id through a dedicated auth credential. Recommend the dedicated auth boundary, subject to explicit approval.

## Recommended decision

Use Argon2id in the identity module and store encoded verifiers in identity.users. Only wsn_auth may execute a parameterized exact-account lookup returning internal user id, hash, credential_version and status to the authentication service; public/staff pools cannot call it or select the column. No bulk listing. Auth module alone has this pool; responses/logs/events never receive the verifier.

Normalize account lookup consistently. Unknown accounts use equivalent dummy verification and the same 401 INVALID_CREDENTIALS as wrong passwords, revoked or inactive accounts; avoid account-existence timing/status differences. Rate-limit before expensive hashing. Benchmark parameters on deployment hardware; OWASP's current minimum is a floor, not a capacity plan. Bound password input to 12–128 Unicode characters and 512 UTF-8 bytes, no silent truncation; final policy requires approval.

After verification, an auth-only complete-login operation rechecks status and credential_version under lock before creating the session and tokens. Hash verification occurs outside a long database transaction. A concurrent reset invalidates the version and prevents login with an old verifier. This trusts the dedicated authentication service, not a caller-supplied user id. Credential compromise of wsn_auth can impersonate users: record this trust boundary rather than claiming database proof of Argon2 execution.

For subsequent operations recommend opaque access tokens, hashed in identity.access_tokens, bound to a live auth session. Database API functions hash the presented high-entropy token and derive the actor from its stored session; arbitrary actor ids, role flags and SET LOCAL settings do not authorize access. Replacing the old JWT proposal requires separate approval. PostgreSQL 17 provides built-in SHA-256 for binary token hashing; no pgcrypto dependency is required for this choice.

Reset/verification tokens are random, hashed, purpose-bound, single-use and expiring. Store no plaintext password in SQL, logs or queues. Reset request/registration/verification delivery responses are uniform 202 envelopes; token consumption, credential version change, session revocation and audit commit atomically. Do not put tokens into analytics/referrer logs. Require recent reauthentication for password/email changes.

## Security implications

The auth service is a trusted credential boundary; functions do not magically make returned hashes secret from it. No public hash query or client actor assertion is acceptable. Dedicated auth pool never grants GPS access.

## Operational implications

Use a maintained Argon2 implementation; benchmark memory/concurrency, dummy hash cost and denial-of-service limits. Secrets stay out of SQL text and observability. Session storage outage fails closed.

## Database implications

Propose credential_version on users plus auth_sessions, access_tokens and account_tokens. Store 32-byte SHA-256 digests for random tokens; password verifiers remain Argon2id strings, never SHA-256 passwords.

## Migration implications

Preserve unknown legacy hashes. Only rehash a supported legacy hash after a genuine successful verification; otherwise require a reviewed reset path. Do not invent email verification times, statuses or passwords.

## Testing requirements

Unknown/wrong/inactive account parity; no hash in DTO/log/event; public/staff SQL denial; credential-version reset race; one-use token race; invalid/expired session and arbitrary actor spoofing fail; password reset revokes sessions.

## Rejected alternatives

Hash-returning function granted to public pool; plaintext passwords in SQL; trusting JWT claims or actor GUC without database-verifiable session binding; silent conversion of legacy hashes.

## Open questions

Should WSN use opaque tokens instead of JWTs and a dedicated auth pool? Approve Argon2 parameters after load testing, password policy and reset/verification TTLs (proposed 15 minutes/24 hours).

## Approval requirements

Founder approval of the trust boundary and token format; security review of verifier handling before implementation. References: [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [PostgreSQL binary hashing](https://www.postgresql.org/docs/17/functions-binarystring.html).

Related: [decision register](README.md), [architecture](../architecture.md), [schema](../schema.md), [product requirements](../../product/requirements.md).
