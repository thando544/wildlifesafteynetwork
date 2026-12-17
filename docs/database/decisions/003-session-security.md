# ADR 003 — Refresh Token Rotation and Session Security

Status: **Proposed**. Date: 2026-12-14. Decision owner: Thando Mpofu. No founder acceptance recorded.

**Implementation note · 003.7:** The [session lifecycle](../002-identity-access.md#session-contract) checks caller-independent account and session facts against supplied deadlines and an injectable clock. Creation, revocation and invalidation use an injected store contract, tested with fixtures only. No lifetime, access/refresh format, rotation, replay policy or production store has been selected. The proposed `identity.refresh_tokens` below is not a Migration 002 table; that package models both token kinds in `identity.session_tokens`.

## Context

The original auth_sessions row stored one refresh hash, with rotation optional and no family or reuse history.

## Problem statement

Concurrent refresh, theft and reuse must have deterministic atomic behavior across backend instances.

## Options considered

Reusable bearer refresh token; rotation with a grace window; strict rotation with family revocation on reuse. Recommend strict rotation initially, explicitly accepting its lost-response tradeoff.

## Recommended decision

One identity.auth_sessions row is one device session/token family. identity.refresh_tokens holds generations; unique (session_id,generation), unique token_hash, and at most one unconsumed/unrevoked token per family. New token secrets contain at least 256 random bits. Proposed access TTL 5 minutes, refresh inactivity 7 days, absolute family lifetime 30 days; all configurable and unapproved.

Refresh takes a row lock on the family, verifies the presented token and family status/expiry, marks the old generation consumed, creates one replacement and new access token, and commits together. An already consumed token means reuse: revoke the entire family and its access tokens, audit, then return generic INVALID_SESSION **after the revocation transaction commits**. Do not throw an exception that rolls back revocation. Password reset/logout-all invalidates all families; role revocation is checked on each privileged operation, not cached until token expiry.

Two simultaneous requests with the same token: one may rotate; the second detects reuse and revokes the family, including the first result. Clients must serialize refresh across tabs/devices sharing a session. A lost response requires reauthentication; no transparent retry with the old token. An idempotent encrypted replay cache could reduce false positives but expands secret retention and is not selected. Device lists expose user-agent summary/last activity, not token hashes; users can revoke their own sessions.

| Policy | Target | Shared key |
| --- | --- | --- |
| Login failures | 5 / 15 minutes | normalized account + trusted client IP |
| Login burst | 3 / 10 seconds | account + IP |
| MFA/OTP | 3–5 / 5–10 minutes; propose 5 / 10 minutes | session/challenge + user |
| Password reset | 3 / hour | account + IP, plus independent recipient/IP caps |
| Refresh | 20 / hour | user + family |

Use shared atomic admission/counters with expiry; recommend Redis atomic scripts after an operational decision, or PostgreSQL transactional counters with measured load. Failure windows require reservation for in-flight attempts to prevent concurrent overshoot. Use keyed hashes of normalized identifiers, not raw accounts in keys. Store outages fail closed for auth. In-memory limits are single-process only; use separate edge/IP abuse budgets without treating them as authoritative account enforcement.

## Security implications

Token reuse invalidates authority, not merely the token record. Do not reveal whether a token exists; distinguish reset security events only internally. No privileged visitor sessions.

## Operational implications

Strict rotation can log out legitimate racing clients. Monitor aggregate false positives and Redis/store health without tokens. Refresh notifications should not include bearer credentials.

## Database implications

Access/refresh tokens reference a family; unique current generation, lifecycle timestamps and family revocation serialize authority. Account-token rows handle reset and email verification separately.

## Migration implications

No sessions exist in the verified database; create only after identity baseline adoption. Do not infer token families from unknown external sessions.

## Testing requirements

Parallel refresh from multiple instances; lost reply; reuse commit persists; rollback on insert failure; logout/reset races; expired family; shared limiter under load; datastore outage; revoked role blocks existing WebSocket and HTTP access.

## Rejected alternatives

Reusable refresh tokens; non-atomic read-then-write rotation; silently accepting replay; claiming per-process counters distribute limits.

## Open questions

Token TTLs and strict-race UX; F12 shared limiter operator and exact OTP policy. No grace/retry acceptance until separately threat-modeled.

## Approval requirements

Founder approves rotation semantics and expiry policy; security/operations review validates shared storage before multi-instance rollout. Rotation/reuse rationale follows [RFC 9700 §4.14](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14), adapted here without claiming WSN implements OAuth.

Related: [decision register](README.md), [architecture](../architecture.md), [schema](../schema.md), [product requirements](../../product/requirements.md).
