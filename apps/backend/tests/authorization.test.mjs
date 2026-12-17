import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { publicError } from "../src/core/errors/index.ts";
import { bindAuthorization } from "../src/modules/authorization/index.ts";
import { PermissionCheckUnavailable } from "../src/modules/identity/index.ts";

const proof = new Uint8Array(32);
const subject = randomUUID();
const target = randomUUID();
const scope = randomUUID();
const now = new Date("2030-01-01T12:00:00Z");

function fixture() {
  const facts = {
    account: { id: subject, status: "active", credentialVersion: 2n },
    session: {
      userId: subject, credentialVersion: 2n, createdAt: new Date(now.getTime() - 1000),
      idleExpiresAt: new Date(now.getTime() + 1000), absoluteExpiresAt: new Date(now.getTime() + 2000),
      revokedAt: null,
    },
    grants: [{ permission: "test.read", scopeId: null }],
    resource: null,
  };
  const calls = [];
  const source = {
    knownPermissions: ["test.read", "test.review", "test.release"],
    async resolve(...args) {
      calls.push(args);
      return facts;
    },
  };
  const bind = (resource = "none", permissions = ["test.read"]) =>
    bindAuthorization(source, { permissions, resource }, () => now);
  return { facts, source, calls, bind };
}

test("a live actor and an explicit known permission allow a non-resource operation", async () => {
  const { bind, calls } = fixture();
  const check = bind();
  assert.equal(await check(proof), true);
  assert.deepEqual(calls, [[proof, ["test.read"], null]]);
  assert.equal(await check(proof, target), false);
  assert.equal(calls.length, 1);
});

test("missing actors, malformed proofs and client-supplied identity claims cannot authorize", async () => {
  const { facts, bind, calls, source } = fixture();
  const claims = { ...facts, userId: subject, roles: ["super_admin"], permissions: ["test.read"] };
  const check = bind();
  for (const value of [null, undefined, subject, claims, { body: claims }, { query: claims },
    new Uint8Array(31), new Uint8Array(33)]) {
    assert.equal(await check(value), false);
  }
  assert.equal(calls.length, 0);
  facts.grants = [];
  assert.equal(await check(proof, claims), false);
  assert.equal(await check(proof, undefined, claims), false);
  source.resolve = async () => null;
  assert.equal(await check(proof), false);
});

test("missing, empty, wildcard, malformed and unknown policies deny without a lookup", async () => {
  const { calls, source } = fixture();
  source.knownPermissions.push("*", "test.*");
  for (const permissions of [undefined, null, [], "test.read", [null], [""], ["*"], ["test.*"],
    ["super_admin"], ["test..read"], ["test.read", "test.unknown"]]) {
    const check = bindAuthorization(source, { permissions, resource: "none" });
    assert.equal(await check(proof), false);
  }
  for (const resource of [undefined, "all", "owner"]) {
    assert.equal(await bindAuthorization(source, { permissions: ["test.read"], resource })(proof), false);
  }
  assert.equal(calls.length, 0);
});

test("malformed actor facts fail closed without coercing identifiers, versions or times", async () => {
  const { bind, facts, source } = fixture();
  const check = bind();
  for (const invalid of [
    {}, { ...facts, account: null }, { ...facts, session: null },
    { ...facts, account: { ...facts.account, id: "" } },
    { ...facts, session: { ...facts.session, userId: randomUUID() } },
    { ...facts, session: { ...facts.session, createdAt: new Date(NaN) } },
    { ...facts, session: { ...facts.session, idleExpiresAt: "2099-01-01" } },
    { ...facts, session: { ...facts.session, credentialVersion: "2" } },
    { ...facts, grants: [{ permission: "test.read" }] },
  ]) {
    source.resolve = async () => invalid;
    assert.equal(await check(proof), false);
  }
});

test("ownership requires the exact trusted resource, its owner and an independent permission", async () => {
  const { facts, bind, calls } = fixture();
  const check = bind("owned");
  assert.equal(await check(proof), false);
  assert.equal(await check(proof, { id: target, ownerId: subject }), false);
  assert.equal(calls.length, 0);
  assert.equal(await check(proof, target), false);
  facts.resource = { id: randomUUID(), ownerId: subject, scopeId: null };
  assert.equal(await check(proof, target), false);
  facts.resource.id = target;
  for (const owner of [null, randomUUID(), ""]) {
    facts.resource.ownerId = owner;
    assert.equal(await check(proof, target), false);
  }
  facts.resource.ownerId = subject;
  assert.equal(await check(proof, target), true);
  assert.equal(await bind("owned", ["test.review"])(proof, target), false);
});

test("scope is mandatory where required and cannot be dropped or borrowed from another grant", async () => {
  const { facts, bind } = fixture();
  const check = bind("scoped");
  facts.resource = { id: target, ownerId: subject, scopeId: null };
  assert.equal(await check(proof, target), false);
  facts.resource.scopeId = scope;
  assert.equal(await check(proof, target), false);
  assert.equal(await bind("owned")(proof, target), false);
  facts.grants[0].scopeId = randomUUID();
  facts.grants.push({ permission: "test.review", scopeId: scope });
  assert.equal(await check(proof, target), false);
  facts.grants[0].scopeId = scope;
  assert.equal(await check(proof, target), true);
});

test("all permissions, ownership and scope must match in one lookup per decision", async () => {
  const { facts, bind, calls } = fixture();
  const permissions = ["test.read", "test.review", "test.read"];
  const check = bind("owned-and-scoped", permissions);
  permissions.length = 0;
  facts.resource = { id: target, ownerId: subject, scopeId: scope };
  facts.grants[0].scopeId = scope;
  assert.equal(await check(proof, target), false);
  facts.grants.push({ permission: "test.review", scopeId: randomUUID() });
  assert.equal(await check(proof, target), false);
  facts.grants[1].scopeId = scope;
  assert.equal(await check(proof, target), true);
  facts.resource.ownerId = randomUUID();
  assert.equal(await check(proof, target), false);
  assert.equal(calls.length, 4);
  for (const args of calls) assert.deepEqual(args, [proof, ["test.read", "test.review"], target]);
});

test("a role label or review grant never implies an independent release grant", async () => {
  const { facts, bind } = fixture();
  facts.roles = ["super_admin"];
  facts.permissions = ["test.release"];
  facts.grants = [{ permission: "test.review", scopeId: null }];
  assert.equal(await bind("none", ["test.review"])(proof), true);
  assert.equal(await bind("none", ["test.release"])(proof), false);
  facts.grants = [{ permission: "test.*", scopeId: null }];
  assert.equal(await bind("none", ["test.release"])(proof), false);
});

test("revocation, expiry, suspension, version changes and grant loss invalidate the next decision", async () => {
  for (const invalidate of [
    facts => { facts.session.revokedAt = now; },
    facts => { facts.session.idleExpiresAt = now; },
    facts => { facts.account.status = "suspended"; },
    facts => { facts.account.credentialVersion++; },
    facts => { facts.grants = []; },
  ]) {
    const { facts, bind, calls } = fixture();
    const check = bind();
    assert.equal(await check(proof), true);
    invalidate(facts);
    assert.equal(await check(proof), false);
    assert.equal(calls.length, 2);
  }
});

test("a failed authorization dependency is unavailable, never an ordinary denial or a public diagnostic", async () => {
  const { source, bind } = fixture();
  source.resolve = async () => { throw new Error("private database diagnostic"); };
  await assert.rejects(bind()(proof), error => {
    assert.ok(error instanceof PermissionCheckUnavailable);
    assert.equal(error.cause, undefined);
    assert.doesNotMatch(error.message, /private database diagnostic/);
    assert.deepEqual(publicError(error), {
      code: "INTERNAL_ERROR", status: 500, message: "An unexpected error occurred.",
    });
    return true;
  });
});
