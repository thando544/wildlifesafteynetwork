import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import {
  authenticateCredentials, AuthenticationUnavailable, isSessionCurrent, publicAuthenticationStatus,
} from "../src/modules/identity/index.ts";
import { nodeArgon2id, parseVerifier, rehashStatus } from "../src/modules/identity/argon2id.ts";
import { createPasswords } from "../src/modules/identity/passwords.ts";
import { createPasswordWorkload, PasswordWorkError } from "../src/modules/identity/password-workload.ts";

const sample = () => randomBytes(24).toString("base64url");
const allowed = { contains: async () => false };
const limits = { concurrency: 2, queueSize: 2, timeoutMs: 5000 };
const setup = (overrides = {}) => createPasswords({
  profile: "A", workload: createPasswordWorkload(limits), derive: nodeArgon2id,
  blocklist: allowed, ...overrides,
});
const account = Object.freeze({ id: randomUUID(), status: "active", credentialVersion: 4n });
const failure = reason => error => error instanceof PasswordWorkError && error.reason === reason;

test("policy counts 15–128 characters inclusively without composition requirements", async () => {
  const api = setup();
  for (const length of [14, 15, 128, 129]) {
    assert.equal(await api.validate("x".repeat(length)), [15, 128].includes(length) ? "accepted" : "invalid");
  }
});

test("supplementary scalars count once; 512 UTF-8 bytes are accepted, longer input is never truncated", async () => {
  const api = setup();
  const maximum = "🦁".repeat(128);
  assert.equal(Buffer.byteLength(maximum), 512);
  assert.equal(await api.validate("🦁".repeat(14)), "invalid");
  assert.equal(await api.validate("🦁".repeat(15)), "accepted");
  const { encoded } = await api.generate(maximum);
  assert.ok((await api.verify(maximum, encoded)).verified);
  assert.equal((await api.generate(maximum + "a")).status, "invalid");
  assert.equal((await api.verify(maximum + "a", encoded)).verified, false);
});

test("combining marks, whitespace and passphrases retain their original bytes", async () => {
  const api = setup();
  const value = `  ${sample()} e\u0301 \t`;
  assert.equal(await api.validate("a".repeat(13) + "e\u0301"), "accepted");
  const { encoded } = await api.generate(value);
  assert.ok((await api.verify(value, encoded)).verified);
  for (const other of [value.trim(), value.normalize("NFC"), value + " "]) {
    assert.equal((await api.verify(other, encoded)).verified, false);
  }
});

test("malformed strings, nonstrings and oversized values fail before screening or hashing", async () => {
  const workload = createPasswordWorkload(limits);
  const api = setup({ workload });
  for (const value of [undefined, null, {}, [], 42, sample() + "\ud800", "\udcff" + sample(), "x".repeat(50000)]) {
    assert.equal(await api.validate(value), "invalid");
    assert.equal((await api.generate(value)).status, "invalid");
    assert.equal((await api.verify(value, null)).verified, false);
  }
  assert.equal(workload.snapshot().started, 0);
});

test("screening is mandatory for generation and receives only a local lookup digest", async () => {
  let checked = 0;
  const api = setup({ blocklist: { async contains(digest) {
    assert.ok(Buffer.isBuffer(digest) && digest.length === 32);
    checked++;
    return true;
  } } });
  assert.deepEqual(await api.generate(sample()), { status: "blocked" });
  assert.equal(checked, 1);
});

test("missing, failed or ambiguous screening never permits credential generation", async () => {
  for (const blocklist of [undefined, { contains: async () => null }, { contains: async () => { throw Error(sample()); } }]) {
    const api = setup({ blocklist });
    assert.equal(await api.validate(sample()), "screening_unavailable");
    assert.deepEqual(await api.generate(sample()), { status: "screening_unavailable" });
  }
});

test("native Argon2id uses independent salts, verifies exact input and does not rescreen existing credentials", async () => {
  const value = sample();
  const api = setup();
  const first = await api.generate(value);
  const second = await api.generate(value);
  assert.ok(first.encoded !== second.encoded);
  const parsed = parseVerifier(first.encoded);
  assert.equal(parsed?.profile, "A");
  assert.equal(parsed.salt.length, 16);
  assert.equal(parsed.tag.length, 32);
  const verifier = setup({ blocklist: undefined });
  assert.deepEqual(await verifier.verify(value, first.encoded), { verified: true, needsRehash: false });
  assert.deepEqual(await verifier.verify(sample(), first.encoded), { verified: false });
});

test("invalid algorithm, version, cost, field order and parameter duplication never schedule work", async () => {
  const { encoded } = await setup().generate(sample());
  const workload = createPasswordWorkload(limits);
  const api = setup({ workload });
  for (const bad of [null, {}, "", "x".repeat(10000), encoded + "\n",
    encoded.replace("argon2id", "argon2i"), encoded.replace("v=19", "v=16"),
    encoded.replace("v=19$", ""), encoded.replace("19456", "019456"),
    encoded.replace("19456", "99999"), encoded.replace("19456", "65536"),
    encoded.replace("t=2", "t=999999"), encoded.replace("p=1", "p=0"),
    encoded.replace("p=1", "p=2"), encoded.replace("p=1", "p=1,p=1"),
    encoded.replace("p=1", "p=1,x=0"), encoded.replace("t=2,p=1", "p=1,t=2")]) {
    assert.ok(parseVerifier(bad) === null);
    assert.equal(rehashStatus(bad, "A"), "unsupported");
    await assert.rejects(api.verify(sample(), bad), failure("unavailable"));
  }
  assert.equal(workload.snapshot().started, 0);
});

test("salt and output must be canonical unpadded Base64 of exactly the supported widths", async () => {
  const { encoded } = await setup().generate(sample());
  for (const index of [4, 5]) {
    const fields = encoded.split("$");
    const original = fields[index];
    for (const bad of ["", original.slice(1), original + "A", original + "=",
      original.slice(1) + "_", original.slice(0, -1) + "B"]) {
      fields[index] = bad;
      assert.ok(parseVerifier(fields.join("$")) === null);
    }
  }
});

test("rehash decisions do not downgrade a stronger candidate or write account or session state", async () => {
  const value = sample();
  const { encoded } = await setup().generate(value);
  const session = Object.freeze({
    userId: account.id, credentialVersion: account.credentialVersion, createdAt: new Date(0),
    idleExpiresAt: new Date(2000), absoluteExpiresAt: new Date(3000), revokedAt: null,
  });
  assert.equal(rehashStatus(encoded, "A"), "current");
  assert.equal(rehashStatus(encoded, "B"), "upgrade");
  const stronger = setup({ profile: "B" });
  assert.deepEqual(await stronger.verify(value, encoded), { verified: true, needsRehash: true });
  assert.equal(rehashStatus((await stronger.generate(value)).encoded, "A"), "current");
  assert.ok(isSessionCurrent(account, session, new Date(1000)));
  assert.equal(isSessionCurrent({ ...account, credentialVersion: 5n }, session, new Date(1000)), false);
  assert.throws(() => setup({ profile: { memory: 1 } }), RangeError);
});

test("trusted credential result gives only a subject, never grants, verifier fields or administrator status", async () => {
  const value = sample();
  const api = setup();
  const { encoded } = await api.generate(value);
  const record = { account: { ...account, roles: ["super_admin"] }, encoded };
  const decision = await authenticateCredentials(api.forAccount(value, record));
  assert.deepEqual(decision, { authenticated: true, subject: { userId: account.id } });
  record.account.status = "suspended";
  assert.equal((await authenticateCredentials(api.forAccount(value, record))).reason, "account_suspended");
});

test("wrong input is a generic rejection, invalid private storage is an internal dependency failure", async () => {
  const api = setup();
  const record = { account, ...await api.generate(sample()) };
  const denied = await authenticateCredentials(api.forAccount(sample(), record));
  assert.equal(denied.reason, "invalid_credentials");
  assert.equal(publicAuthenticationStatus(denied), "rejected");
  await assert.rejects(authenticateCredentials(api.forAccount(sample(), { account, encoded: "" })),
    AuthenticationUnavailable);
});

test("broken hashing adapters cannot expose diagnostics, password or verifier through errors or metrics", async () => {
  const value = sample();
  const { encoded } = await setup().generate(value);
  const workload = createPasswordWorkload(limits);
  for (const derive of [async () => { throw Error(value + encoded); }, async () => Buffer.alloc(31)]) {
    const api = setup({ derive, workload });
    for (const attempt of [() => api.generate(value), () => api.verify(value, encoded)]) {
      await assert.rejects(attempt, error => {
        assert.ok(failure("unavailable")(error));
        const visible = String(error) + JSON.stringify([error, workload.snapshot()]);
        return !visible.includes(value) && !visible.includes(encoded) && !error.cause;
      });
    }
    await assert.rejects(authenticateCredentials(api.forAccount(value, { account, encoded })),
      AuthenticationUnavailable);
  }
  assert.equal(workload.snapshot().active, 0);
});
