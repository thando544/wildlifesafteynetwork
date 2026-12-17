import test from "node:test";
import assert from "node:assert/strict";
import {
  bindPermissionCheck,
  isSessionCurrent,
  PermissionCheckUnavailable,
} from "../src/modules/identity/index.ts";
import { postgresPermissions } from "../src/modules/identity/postgres-permissions.ts";

const account = { id: "subject", status: "active", credentialVersion: 3n };
const now = new Date("2030-01-01T12:00:00Z");
const session = {
  userId: account.id,
  credentialVersion: account.credentialVersion,
  createdAt: new Date("2030-01-01T11:00:00Z"),
  idleExpiresAt: new Date("2030-01-01T13:00:00Z"),
  absoluteExpiresAt: new Date("2030-01-01T14:00:00Z"),
  revokedAt: null,
};

test("account lifecycle: only active accounts can pass session pre-checks", () => {
  assert.equal(isSessionCurrent(account, session, now), true);
  for (const status of ["pending", "suspended", "deactivated", "unrecognized"]) {
    assert.equal(isSessionCurrent({ ...account, status }, session, now), false);
  }
});

test("session time bounds exclude future, malformed and expired sessions at equality", () => {
  for (const changes of [
    { createdAt: new Date(now.getTime() + 1) },
    { idleExpiresAt: now },
    { absoluteExpiresAt: now },
    { idleExpiresAt: new Date(NaN) },
    { idleExpiresAt: new Date(session.absoluteExpiresAt.getTime() + 1) },
  ]) {
    assert.equal(isSessionCurrent(account, { ...session, ...changes }, now), false);
  }
});

test("revocation, credential changes and another subject invalidate a session", () => {
  for (const changes of [{ revokedAt: now }, { credentialVersion: 2n }, { userId: "other" }]) {
    assert.equal(isSessionCurrent(account, { ...session, ...changes }, now), false);
  }
});

test("actor IDs, role claims and malformed proofs cannot invoke the repository", async () => {
  const check = bindPermissionCheck({ hasPermission: () => assert.fail("unexpected call") }, "test.read");
  for (const invalid of [null, undefined, account.id, { userId: account.id, roles: ["super_admin"] },
    new Uint8Array(31), new Uint8Array(33)]) {
    assert.equal(await check(invalid), false);
  }
});

test("permission names are explicit, not wildcards, role labels or empty segments", () => {
  for (const invalid of ["", "*", "test.*", "super_admin", "test..read", " Test.Read", null]) {
    assert.throws(() => bindPermissionCheck({}, invalid), TypeError);
  }
});

test("permission results are not cached or inferred from other permissions", async () => {
  const proof = new Uint8Array(32);
  const allowed = new Set(["test.manage", "test.review"]);
  const repository = { hasPermission: async (_, code) => allowed.has(code) };
  const manage = bindPermissionCheck(repository, "test.manage");
  const review = bindPermissionCheck(repository, "test.review");
  const gps = bindPermissionCheck(repository, "report.read_sensitive_location");
  assert.equal(await manage(proof), true);
  assert.equal(await review(proof), true);
  assert.equal(await gps(proof), false);
  allowed.delete("test.manage");
  assert.equal(await manage(proof), false);
  assert.equal(await review(proof), true);
});

test("permission adapter binds the proof and fixed code, never a user ID or database row", async () => {
  // Tag double: records the template and parameters only. No driver or database.
  const proof = new Uint8Array(32);
  const repository = postgresPermissions((strings, ...values) => {
    assert.equal(strings.join("?").trim(), "SELECT identity.has_permission(?::bytea, ?::text) AS permitted");
    assert.deepEqual(values, [proof, "test.read"]);
    return [{ permitted: true }];
  });
  assert.equal(await bindPermissionCheck(repository, "test.read")(proof), true);
});

test("unexpected row shapes, missing results and truthy non-booleans fail closed", async () => {
  for (const result of [[], [{}], [{ permitted: null }], [{ permitted: "true" }],
    [{ permitted: true }, { permitted: true }]]) {
    const check = bindPermissionCheck(postgresPermissions(() => result), "test.read");
    assert.equal(await check(new Uint8Array(32)), false);
  }
});

test("dependency failure is distinct from denial and does not propagate raw diagnostics", async () => {
  const repository = postgresPermissions(() => { throw new Error("private diagnostic"); });
  const check = bindPermissionCheck(repository, "test.read");
  await assert.rejects(check(new Uint8Array(32)), (error) => {
    assert.ok(error instanceof PermissionCheckUnavailable);
    assert.doesNotMatch(error.message, /private diagnostic/);
    assert.equal(error.cause, undefined);
    return true;
  });
});
