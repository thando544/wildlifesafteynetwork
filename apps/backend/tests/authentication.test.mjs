import assert from "node:assert/strict";
import test from "node:test";
import {
  authenticateCredentials, authenticateSession, AuthenticationUnavailable,
  createSessionLifecycle, publicAuthenticationStatus, transitionAccount,
} from "../src/modules/identity/index.ts";
import { bindAuthorization } from "../src/modules/authorization/index.ts";
import { publicError } from "../src/core/errors/index.ts";

const user = "00000000-0000-4000-8000-000000000001";
const first = "00000000-0000-4000-8000-000000000002";
const second = "00000000-0000-4000-8000-000000000003";
const start = Date.parse("2030-01-01T12:00:00Z");
const at = offset => new Date(start + offset);
const account = Object.freeze({ id: user, status: "active", credentialVersion: 2n });
const proof = slot => new Uint8Array(32).fill(slot);
const bounds = () => ({ idleExpiresAt: at(1000), absoluteExpiresAt: at(2000) });

function denied(decision, reason) {
  assert.deepEqual(decision, { authenticated: false, reason });
  assert.equal(publicAuthenticationStatus(decision), "rejected");
}

// Test-only persistence. The two byte patterns select synthetic sessions, never actual tokens.
function fixture() {
  const state = { account, time: 0, grants: [], lookups: 0 };
  const now = () => at(state.time);
  const sessions = new Map([first, second].map(id => [id, {
    userId: user, credentialVersion: 2n, createdAt: at(-1000), ...bounds(), revokedAt: null,
  }]));
  const store = {
    async resolve(candidate) {
      state.lookups++;
      const id = candidate.every(b => b === 1) ? first : candidate.every(b => b === 2) ? second : null;
      const session = sessions.get(id);
      return session ? { account: state.account, session, grants: state.grants, resource: null } : null;
    },
    async create(session) {
      if (state.account.status !== "active" || state.account.id !== session.userId
          || state.account.credentialVersion !== session.credentialVersion) return false;
      sessions.set("created", session);
      return true;
    },
    async revoke(id, time) {
      const session = sessions.get(id);
      if (!session || session.revokedAt !== null) return false;
      session.revokedAt = time;
      return true;
    },
    async invalidateAll(id, cause, time) {
      if (state.account.id !== id) return false;
      if (cause === "credential_change") {
        state.account = { ...state.account, credentialVersion: state.account.credentialVersion + 1n };
      } else {
        for (const session of sessions.values()) session.revokedAt ??= time;
      }
      return true;
    },
  };
  const authorize = bindAuthorization({
    knownPermissions: ["test.review"], resolve: candidate => store.resolve(candidate),
  }, { permissions: ["test.review"], resource: "none" }, now);
  return { state, store, sessions, lifecycle: createSessionLifecycle(store, now), authorize };
}

test("verified active credentials produce only a minimal subject, never grant or credential fields", async () => {
  const decision = await authenticateCredentials(async () => ({
    ...account, roles: ["super_admin"], grants: ["test.review"], privateField: "fixture",
  }));
  assert.deepEqual(decision, { authenticated: true, subject: { userId: user } });
  assert.equal(publicAuthenticationStatus(decision), "authenticated");
});

test("unknown accounts, invalid credentials and malformed verification results have one public failure", async () => {
  for (const result of [null, undefined, {}, { ...account, status: "unknown" },
    { ...account, id: "" }, { ...account, credentialVersion: 0n }]) {
    denied(await authenticateCredentials(async () => result), "invalid_credentials");
  }
});

for (const [status, reason] of [
  ["pending", "account_ineligible"], ["suspended", "account_suspended"],
  ["disabled", "account_disabled"], ["deactivated", "account_ineligible"],
]) {
  test(`${status} accounts cannot authenticate, create a session or pass authorization`, async () => {
    const { state, lifecycle, sessions, authorize } = fixture();
    state.account = { ...account, status };
    state.grants.push({ permission: "test.review", scopeId: null });
    const verify = async () => state.account;
    denied(await authenticateCredentials(verify), reason);
    denied(await lifecycle.create(verify, bounds()), reason);
    denied(await lifecycle.validate(proof(1)), reason);
    assert.equal(sessions.has("created"), false);
    assert.equal(await authorize(proof(1)), false);
  });
}

test("the transition graph preserves identity, advances version and rejects all other edges", () => {
  const allowed = {
    pending: ["active", "disabled", "deactivated"],
    active: ["suspended", "disabled", "deactivated"],
    suspended: ["active", "disabled", "deactivated"],
    disabled: ["deactivated"],
    deactivated: [],
  };
  for (const [status, nextStates] of Object.entries(allowed)) {
    const current = Object.freeze({ ...account, status, roles: ["super_admin"] });
    for (const next of [...Object.keys(allowed), "deleted", "administrator", null]) {
      if (nextStates.includes(next)) {
        assert.deepEqual(transitionAccount(current, next), { id: user, status: next, credentialVersion: 3n });
      } else {
        assert.throws(() => transitionAccount(current, next), /Invalid account transition/);
      }
    }
  }
});

test("session creation uses verified identity, explicit deadlines and a conditional version check", async () => {
  const { state, lifecycle, sessions } = fixture();
  const expires = bounds();
  const created = await lifecycle.create(async () => account, { ...expires, userId: second });
  assert.deepEqual(created, { authenticated: true, subject: { userId: user } });
  expires.idleExpiresAt.setTime(0);
  assert.deepEqual(sessions.get("created"), {
    userId: user, credentialVersion: 2n, createdAt: at(0), ...bounds(), revokedAt: null,
  });
  state.account = { ...account, credentialVersion: 3n };
  denied(await lifecycle.create(async () => account, bounds()), "session_invalidated");
});

test("invalid credentials and malformed, expired or inverted deadlines cannot create sessions", async () => {
  const { lifecycle, sessions } = fixture();
  denied(await lifecycle.create(async () => null, bounds()), "invalid_credentials");
  for (const expires of [undefined, {}, { ...bounds(), idleExpiresAt: at(0) },
    { ...bounds(), idleExpiresAt: at(3000) }, { ...bounds(), absoluteExpiresAt: new Date(NaN) }]) {
    denied(await lifecycle.create(async () => account, expires), "invalid_session_proof");
  }
  assert.equal(sessions.has("created"), false);
});

test("valid sessions produce a minimal subject and expire exactly at idle or absolute cutoff", async () => {
  const { lifecycle, state, sessions } = fixture();
  sessions.get(second).idleExpiresAt = at(2000);
  state.time = 999;
  assert.deepEqual(await lifecycle.validate(proof(1)), { authenticated: true, subject: { userId: user } });
  state.time = 1000;
  denied(await lifecycle.validate(proof(1)), "session_expired");
  assert.equal((await lifecycle.validate(proof(2))).authenticated, true);
  state.time = 2000;
  denied(await lifecycle.validate(proof(2)), "session_expired");
});

test("session revocation is terminal and leaves the other session eligible", async () => {
  const { lifecycle } = fixture();
  assert.equal(await lifecycle.revoke(first), true);
  assert.equal(await lifecycle.revoke(first), false);
  denied(await lifecycle.validate(proof(1)), "session_revoked");
  assert.equal((await lifecycle.validate(proof(2))).authenticated, true);
});

test("account-wide invalidation affects every session, not eligibility for new authentication", async () => {
  const { lifecycle, state } = fixture();
  assert.equal(await lifecycle.invalidateAll(user, "account"), true);
  for (const slot of [1, 2]) denied(await lifecycle.validate(proof(slot)), "session_revoked");
  assert.equal((await authenticateCredentials(async () => state.account)).authenticated, true);
});

test("credential changes invalidate old versions independently of explicit revocation", async () => {
  const { lifecycle, sessions } = fixture();
  assert.equal(await lifecycle.invalidateAll(user, "credential_change"), true);
  for (const slot of [1, 2]) denied(await lifecycle.validate(proof(slot)), "session_invalidated");
  assert.equal(sessions.get(first).revokedAt, null);
});

test("lifting a suspension never revives an old session", async () => {
  const { lifecycle, state } = fixture();
  state.account = transitionAccount(state.account, "suspended");
  denied(await lifecycle.validate(proof(1)), "account_suspended");
  state.account = transitionAccount(state.account, "active");
  denied(await lifecycle.validate(proof(1)), "session_invalidated");
});

test("identity claims and malformed inputs never reach the trusted resolver; unknown proof still denies", async () => {
  const { state, lifecycle, sessions } = fixture();
  const claims = { account, session: sessions.get(first), userId: user, authenticated: true, roles: ["super_admin"] };
  for (const value of [claims, { body: claims }, { query: claims }, user, null, undefined,
    new Uint8Array(31), new Uint8Array(33)]) {
    denied(await lifecycle.validate(value), "invalid_session_proof");
  }
  assert.equal(state.lookups, 0);
  denied(await lifecycle.validate(proof(3)), "invalid_session_proof");
  assert.equal(state.lookups, 1);
});

test("malformed session evidence cannot create an authenticated subject", async () => {
  const { sessions } = fixture();
  const session = sessions.get(first);
  for (const invalid of [null, {}, { userId: second }, { createdAt: at(1) }, { idleExpiresAt: at(3000) },
    { credentialVersion: "2" }, { revokedAt: undefined }, { absoluteExpiresAt: new Date(NaN) }]) {
    const resolve = async () => ({ account, session: invalid && Object.keys(invalid).length
      ? { ...session, ...invalid } : invalid });
    denied(await authenticateSession(proof(1), resolve, () => at(0)), "invalid_session_proof");
  }
});

test("dependency outages are distinct from rejection and suppress diagnostics on every path", async () => {
  const fail = async () => { throw new Error("private dependency diagnostic"); };
  const lifecycle = createSessionLifecycle({
    resolve: fail, create: fail, revoke: fail, invalidateAll: fail,
  }, () => at(0));
  for (const attempt of [
    () => authenticateCredentials(fail), () => lifecycle.validate(proof(1)),
    () => lifecycle.create(async () => account, bounds()), () => lifecycle.revoke(first),
    () => lifecycle.invalidateAll(user, "account"),
    () => authenticateSession(proof(1), fixture().store.resolve, () => new Date(NaN)),
  ]) {
    await assert.rejects(attempt, error => {
      assert.ok(error instanceof AuthenticationUnavailable);
      assert.equal(error.cause, undefined);
      assert.doesNotMatch(error.message + JSON.stringify(publicError(error)), /private dependency diagnostic/);
      return true;
    });
  }
});

test("authentication does not grant permission; authorization rechecks a fresh session after invalidation", async () => {
  for (const action of ["single", "account", "credential_change"]) {
    const { lifecycle, state, authorize } = fixture();
    assert.equal((await lifecycle.validate(proof(1))).authenticated, true);
    assert.equal(await authorize(proof(1)), false);
    state.grants.push({ permission: "test.review", scopeId: null });
    assert.equal(await authorize(proof(1)), true);
    if (action === "single") await lifecycle.revoke(first);
    else await lifecycle.invalidateAll(user, action);
    assert.equal(await authorize(proof(1)), false);
    assert.equal(state.lookups, 4);
  }
});
