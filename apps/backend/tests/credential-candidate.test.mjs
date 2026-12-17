import assert from "node:assert/strict";
import { argon2, createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import {
  assertCredentialRuntime, encodeVerifier, parameters, parseApprovedVerifier,
} from "../src/modules/identity/argon2id.ts";
import { createCredentialCandidate } from "../src/modules/identity/passwords.ts";
import { candidateLimits, PasswordWorkError } from "../src/modules/identity/password-workload.ts";

const input = () => randomBytes(24).toString("base64url");
const clock = () => 100;
const fixture = (revision = 1, fields = {}) => Object.freeze({
  revision, publishedAtMs: 95,
  verifyIntegrity: async () => true,
  contains: async () => false,
  ...fields,
});
const create = (now = clock) => createCredentialCandidate({ maxAgeMs: 10, now });
const unavailable = async api => {
  const result = await api.generate(input());
  assert.equal(result.status, "screening_unavailable");
  assert.ok(!("encoded" in result));
};

test("credential runtime guard requires stable Node 24.7+ and the async native function", () => {
  assert.doesNotThrow(() => assertCredentialRuntime());
  assert.doesNotThrow(() => assertCredentialRuntime({ version: "24.7.0", argon2 }));
  for (const runtime of [
    { version: "24.6.9", argon2 }, { version: "24.0.0", argon2 }, { version: "25.0.0", argon2 },
    { version: "24.7.0-rc.1", argon2 }, { version: "24.7", argon2 },
    { version: "24.22.1", argon2: undefined }, { version: "24.7.0", argon2: {} },
  ]) assert.throws(() => assertCredentialRuntime(runtime), /require Node.js >=24.7.0 <25 with native crypto.argon2/);
});

test("candidate generates only canonical native B and preserves exact Unicode and rehash semantics", async () => {
  const { passwords, updates } = create();
  assert.equal(await updates.install(fixture()), "activated");
  const value = `  ${input()} e\u0301 x\u0301 `;
  const result = await passwords.generate(value);
  assert.equal(result.status, "accepted");
  assert.ok(result.encoded.startsWith("$argon2id$v=19$m=32768,t=3,p=1$"));
  const parsed = parseApprovedVerifier(result.encoded);
  assert.equal(parsed?.profile, "B");
  assert.equal(parsed.salt.length, 16);
  assert.equal(parsed.tag.length, 32);
  assert.deepEqual(parameters("B"), { memory: 32768, passes: 3, parallelism: 1, tagLength: 32 });
  assert.deepEqual(await passwords.verify(value, result.encoded), { verified: true, needsRehash: false });
  assert.deepEqual(await passwords.verify(value.normalize("NFC"), result.encoded), { verified: false });
  const maximum = String.fromCodePoint(0x1f981).repeat(128);
  assert.equal([...maximum].length, 128);
  assert.equal(Buffer.byteLength(maximum, "utf8"), 512);
  assert.equal(await passwords.validate(maximum), "accepted");
  assert.equal(await passwords.validate(maximum + "x"), "invalid");
});

test("candidate rejects even canonical A and C before admission, as well as malformed B", async () => {
  const { passwords, snapshot } = create();
  const started = snapshot().started;
  const phc = profile => encodeVerifier(profile, randomBytes(16), randomBytes(32));
  for (const encoded of [phc("A"), phc("C"), phc("B").replace("v=19", "v=16"),
    phc("B").replace("argon2id", "argon2i"), phc("B").replace("32768", "99999"),
    phc("B").replace("t=3", "t=2"), phc("B").replace("p=1", "p=2"), phc("B") + "="]) {
    assert.ok(parseApprovedVerifier(encoded) === null);
    await assert.rejects(passwords.verify(input(), encoded),
      error => error instanceof PasswordWorkError && error.reason === "unavailable");
  }
  assert.equal(snapshot().started, started);
});

test("generation requires an active authenticated local snapshot, never a caller-supplied policy result", async () => {
  const { passwords, updates } = create();
  await unavailable(passwords);
  const value = input();
  const expected = createHash("sha256").update(value).digest();
  let lookup;
  const contains = async digest => {
    lookup = digest;
    return digest.equals(expected);
  };
  assert.equal(await updates.install(fixture(1, { contains })), "activated");
  assert.equal((await passwords.generate(value, { screened: true })).status, "blocked");
  assert.ok(lookup.every(byte => byte === 0));
  assert.equal(await passwords.validate(input()), "accepted");
});

test("malformed, unverified, future and expired snapshots cannot activate", async () => {
  const { passwords, updates } = create();
  for (const fields of [
    { revision: 0 }, { revision: NaN }, { publishedAtMs: 101 }, { publishedAtMs: 90 },
    { publishedAtMs: NaN }, { contains: undefined }, { verifyIntegrity: undefined },
    { verifyIntegrity: async () => 1 }, { verifyIntegrity: async () => false },
    { verifyIntegrity: async () => { throw Error(input()); } },
  ]) assert.equal(await updates.install(fixture(1, fields)), "rejected");
  await unavailable(passwords);
  for (const maxAgeMs of [undefined, 0, -1, Infinity]) {
    assert.throws(() => createCredentialCandidate({ maxAgeMs }), RangeError);
  }
});

test("expiry at equality denies creation without changing verification of existing B credentials", async () => {
  let time = 100;
  const { passwords, updates } = create(() => time);
  await updates.install(fixture());
  const value = input();
  const { encoded } = await passwords.generate(value);
  time = 105;
  await unavailable(passwords);
  assert.ok((await passwords.verify(value, encoded)).verified);
  time = NaN;
  await unavailable(passwords);
});

test("a failed update preserves the last fresh snapshot; explicit rollback cannot replay a revision", async () => {
  const { passwords, updates } = create();
  const blocked = fixture(1, { contains: async () => true });
  assert.equal(await updates.install(blocked), "activated");
  assert.equal(await updates.install(fixture(2, { verifyIntegrity: async () => false })), "rejected");
  assert.equal(await passwords.validate(input()), "blocked");
  assert.equal(await updates.install(fixture(2)), "activated");
  assert.equal(await passwords.validate(input()), "accepted");
  assert.equal(await updates.rollback(), "rolled_back");
  assert.equal(await passwords.validate(input()), "blocked");
  assert.equal(await updates.rollback(), "rejected");
  assert.equal(await updates.install(fixture(2)), "rejected");
  assert.equal(await updates.install(fixture(3)), "activated");
});

test("rollback rechecks both integrity and freshness before replacing the active index", async () => {
  let valid = true;
  let time = 100;
  const { passwords, updates } = create(() => time);
  await updates.install(fixture(1, { verifyIntegrity: async () => valid }));
  await updates.install(fixture(2, { publishedAtMs: 99, contains: async () => true }));
  valid = false;
  assert.equal(await updates.rollback(), "rejected");
  valid = true;
  time = 105;
  assert.equal(await updates.rollback(), "rejected");
  assert.equal(await passwords.validate(input()), "blocked");
});

test("concurrent updates serialize and an index that expires while staged is not published", async () => {
  let time = 100;
  const gate = Promise.withResolvers();
  const { passwords, updates } = create(() => time);
  const staged = updates.install(fixture(1, { verifyIntegrity: () => gate.promise }));
  assert.equal(await updates.install(fixture(2)), "busy");
  await unavailable(passwords);
  time = 105;
  gate.resolve(true);
  assert.equal(await staged, "rejected");
  await unavailable(passwords);
});

test("in-flight screening fails closed on replacement, expiry, provider errors or ambiguous results", async () => {
  for (const replace of [true, false]) {
    let time = 100;
    const gate = Promise.withResolvers();
    const { passwords, updates } = create(() => time);
    await updates.install(fixture(1, { contains: () => gate.promise }));
    const pending = passwords.generate(input());
    if (replace) await updates.install(fixture(2));
    else time = 105;
    gate.resolve(false);
    assert.equal((await pending).status, "screening_unavailable");
  }
  for (const contains of [async () => undefined, async () => { throw Error(input()); }]) {
    const { passwords, updates } = create();
    await updates.install(fixture(1, { contains }));
    await unavailable(passwords);
  }
});

test("candidate services share two slots and two waiters, including abandoned work, then recover", async () => {
  assert.deepEqual(candidateLimits, { concurrency: 2, queueSize: 2, timeoutMs: 1000 });
  const a = create();
  const b = create();
  const gate = Promise.withResolvers();
  const index = fixture(1, { contains: () => gate.promise });
  await Promise.all([a.updates.install(index), b.updates.install(index)]);
  const controller = new AbortController();
  const running = a.passwords.validate(input(), { signal: controller.signal });
  const others = [a, b, b].map(service => service.passwords.validate(input()));
  controller.abort();
  await assert.rejects(running, error => error.reason === "cancelled");
  assert.equal(b.snapshot().active, 2);
  assert.equal(a.snapshot().queued, 2);
  await assert.rejects(b.passwords.validate(input()), error => error.reason === "overflow");
  gate.resolve(false);
  assert.deepEqual(await Promise.all(others), ["accepted", "accepted", "accepted"]);
  await setImmediate();
  assert.equal(a.snapshot().active + b.snapshot().queued, 0);
  assert.equal(await b.passwords.validate(input()), "accepted");
});
