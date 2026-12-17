import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { readdirSync, unlinkSync } from "node:fs";
import { mkdtemp, readdir, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openSignedCredentials, screeningManifest } from "../src/modules/identity/signed-screening.ts";
import { startServer } from "../src/server.ts";

const value = () => randomBytes(24).toString("base64url");
const digest = text => createHash("sha256").update(text).digest();
const keys = () => generateKeyPairSync("ed25519");

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), "wsn-screening-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const key = keys();
  const blocked = value();
  const rows = Buffer.concat([digest(blocked), digest(value()), digest(value())].sort(Buffer.compare));
  const options = { directory, source: "fixture", minimumRevision: 1, anchors: new Map([["one", key.publicKey]]),
    maxAgeMs: 10, now: () => 100 };
  function release(revision, { data = rows, signer = key, meta, edit = header => header } = {}) {
    const header = edit(screeningManifest({
      revision, publishedAtMs: 95, source: "fixture", keyId: "one", ...meta,
    }, data));
    return Buffer.concat([header, sign(null, header, signer.privateKey), data]);
  }
  async function stage(bytes) {
    const path = join(directory, "input");
    await writeFile(path, bytes);
    return path;
  }
  const open = extra => openSignedCredentials({ ...options, ...extra });
  const store = await open();
  const install = async (bytes, target = store) => target.activate(await stage(bytes));
  return { directory, store, release, open, install, blocked, key, stage, rows };
}

test("absent or inaccessible data denies generation without returning a verifier", async t => {
  const { store, open, directory } = await setup(t);
  for (const service of [store, await open({ directory: join(directory, "missing") })]) {
    assert.deepEqual(await service.passwords.generate(value()), { status: "screening_unavailable" });
    assert.equal(await service.activate(join(directory, "missing")), "rejected");
  }
});

test("signed membership includes both endpoints, denies creation and permits unrelated native B", async t => {
  const { install, release, store, blocked, rows } = await setup(t);
  assert.equal(await install(release(1)), "activated");
  for (let i = 0; i < rows.length; i += 32) assert.ok(await store.blocklist.contains(rows.subarray(i, i + 32)));
  await assert.rejects(store.blocklist.contains(Buffer.alloc(31)), /screening unavailable/);
  assert.deepEqual(await store.passwords.generate(blocked), { status: "blocked" });
  const input = value();
  const result = await store.passwords.generate(input);
  assert.equal(result.status, "accepted");
  assert.ok((await store.passwords.verify(input, result.encoded)).verified);
  assert.ok(!("updates" in store));
});

test("expiry including equality and clock faults fail closed without disabling verification", async t => {
  const { install, release, open } = await setup(t);
  let time = 100;
  const service = await open({ now: () => time });
  assert.equal(await install(release(1), service), "activated");
  const candidate = value();
  const { encoded } = await service.passwords.generate(candidate);
  for (time of [105, 94, NaN]) {
    assert.equal(await service.passwords.validate(candidate), "screening_unavailable");
    assert.ok((await service.passwords.verify(candidate, encoded)).verified);
  }
  const expired = await open({ now: () => 105 });
  assert.equal(await expired.passwords.validate(candidate), "screening_unavailable");
  assert.equal(await install(release(1), expired), "rejected");
  assert.equal(await install(release(2, { meta: { publishedAtMs: 104 } }), expired), "activated");
});

test("independent public Ed25519 anchors only; unknown, substituted and mutated keys are denied", async t => {
  const { open, install, release, key } = await setup(t);
  for (const anchors of [new Map(), new Map([["one", key.privateKey]]),
    new Map([["one", generateKeyPairSync("ed448").publicKey]])]) {
    await assert.rejects(open({ anchors }), /Invalid screening release/);
  }
  const signer = keys();
  const anchors = new Map([["one", key.publicKey]]);
  const service = await open({ anchors });
  anchors.set("one", signer.publicKey);
  assert.equal(await install(release(1, { signer }), service), "rejected");
  assert.equal(await install(release(1, { meta: { keyId: "two" } }), service), "rejected");
  assert.equal(await install(release(1), service), "activated");
});

test("signature, manifest and content tampering leave the last good revision intact across reopen", async t => {
  const { install, release, open, store, blocked } = await setup(t);
  assert.equal(await install(release(1)), "activated");
  const bytes = release(2);
  for (const offset of [bytes.indexOf("fixture"), bytes.indexOf(10) + 1, bytes.length - 1]) {
    const bad = Buffer.from(bytes);
    bad[offset] ^= 1;
    assert.equal(await install(bad), "rejected");
    assert.equal(await store.passwords.validate(blocked), "blocked");
    assert.equal((await open()).status().revision, 1);
  }
});

test("even signed ambiguous fields, format changes, invalid lengths and unordered rows are rejected", async t => {
  const { install, release } = await setup(t);
  const a = Buffer.alloc(32), b = Buffer.alloc(32, 1);
  for (const data of [Buffer.concat([a, a]), Buffer.concat([b, a])]) {
    assert.equal(await install(release(1, { data })), "rejected");
  }
  for (const field of ['"revision":1,', '"extra":1,', " "]) {
    const edit = h => Buffer.from(h.toString().replace("{", "{" + field));
    assert.equal(await install(release(1, { edit })), "rejected");
  }
  for (const [old, replacement] of [["-v1", "-v2"], ['"count":3', '"count":1'], ['"revision":1', '"revision":0']]) {
    const edit = h => Buffer.from(h.toString().replace(old, replacement));
    assert.equal(await install(release(1, { edit })), "rejected");
  }
  for (const bad of [release(1).subarray(0, -1), Buffer.concat([release(1), a]), Buffer.alloc(513)]) {
    assert.equal(await install(bad), "rejected");
  }
});

test("memory admission rejects oversized sparse inputs, symlinks and partial data before publication", async t => {
  const { directory, stage, store, release } = await setup(t);
  const path = await stage(release(1));
  const alias = join(directory, "alias");
  await symlink(path, alias);
  assert.equal(await store.activate(alias), "rejected");
  await truncate(path, 64 * 1024 * 1024);
  assert.equal(await store.activate(path), "rejected");
  assert.equal(await store.activate(await stage(Buffer.alloc(10))), "rejected");
  assert.equal(store.status().revision, 0);
});

test("revision floor, source, publication time and durable replay checks survive restart", async t => {
  const { open, release, install, blocked } = await setup(t);
  const service = await open({ minimumRevision: 4 });
  assert.equal(await install(release(3), service), "rejected");
  assert.equal(await install(release(4), service), "activated");
  const restarted = await open();
  for (const bad of [release(3), release(4), ...[{ publishedAtMs: 101 }, { publishedAtMs: 90 },
    { publishedAtMs: 94 }, { source: "different" }].map(meta => release(5, { meta }))]) {
    assert.equal(await install(bad, restarted), "rejected");
  }
  assert.equal(await restarted.passwords.validate(blocked), "blocked");
  const raised = await open({ minimumRevision: 5 });
  assert.equal(await raised.passwords.validate(blocked), "screening_unavailable");
  assert.equal(await install(release(5), raised), "activated");
});

test("loss of staged file at final freshness check cannot displace a working revision", async t => {
  const { directory, release, install, open, blocked } = await setup(t);
  await install(release(1));
  let interrupted = false;
  const service = await open({ now() {
    const stage = readdirSync(directory).find(name => name.startsWith(".staging-"));
    if (stage && !interrupted) {
      unlinkSync(join(directory, stage));
      interrupted = true;
    }
    return 100;
  } });
  assert.equal(await install(release(2), service), "rejected");
  assert.ok(interrupted);
  assert.equal(await service.passwords.validate(blocked), "blocked");
  assert.equal((await open()).status().revision, 1);
  assert.equal(await install(release(2), service), "activated");
});

test("staged debris is ignored before and after commit; corrupt or substituted committed head denies restart", async t => {
  const { directory, release, install, open, blocked } = await setup(t);
  await install(release(1));
  await writeFile(join(directory, ".staging-partial"), release(2).subarray(0, 85));
  assert.equal((await open()).status().revision, 1);
  await install(release(2));
  await writeFile(join(directory, ".staging-complete"), release(3));
  assert.equal((await open()).status().revision, 2);
  for (const bytes of [release(1), release(2).subarray(0, -1)]) {
    await writeFile(join(directory, "snapshot.2"), bytes);
    const service = await open();
    assert.equal(service.status().writable, false);
    assert.equal(await service.passwords.validate(blocked), "screening_unavailable");
    assert.equal(await install(release(3), service), "rejected");
  }
});

test("lookups observe complete snapshots during activation; one publisher, forward recovery and bounded history", async t => {
  const { directory, stage, store, blocked, install, release, open } = await setup(t);
  await install(release(1));
  const path = await stage(release(2, { data: digest(value()) }));
  const changing = store.activate(path);
  assert.equal(await store.activate(path), "busy");
  assert.equal(await store.passwords.validate(blocked), "blocked");
  assert.equal(await changing, "activated");
  assert.equal(await store.passwords.validate(blocked), "accepted");
  assert.equal(await install(release(3)), "activated");
  assert.equal(await (await open()).passwords.validate(blocked), "blocked");
  assert.deepEqual((await readdir(directory)).filter(n => n.startsWith("snapshot.")).sort(),
    ["snapshot.2", "snapshot.3"]);
});

test("a fresh process reopens the signed release using only independent public material", async t => {
  const { directory, key, install, release } = await setup(t);
  await install(release(7));
  const child = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import { createPublicKey } from "node:crypto";
    import { openSignedCredentials } from "./src/modules/identity/signed-screening.ts";
    const service = await openSignedCredentials({ source: "fixture", directory: process.argv[1],
      minimumRevision: 7, maxAgeMs: 10, now: () => 100,
      anchors: new Map([["one", createPublicKey(process.argv[2])]]) });
    if (service.status().revision !== 7 || !service.status().writable) process.exitCode = 1;
  `, directory, key.publicKey.export({ format: "pem", type: "spki" })], { timeout: 10000 });
  assert.equal(child.status, 0);
});

test("anchor overlap allows rotation; removing the old key rejects further old releases", async t => {
  const { open, key, install, release } = await setup(t);
  await install(release(1));
  const signer = keys();
  const anchors = new Map([["one", key.publicKey], ["two", signer.publicKey]]);
  const overlap = await open({ anchors });
  assert.equal(await install(release(2, { signer, meta: { keyId: "two" } }), overlap), "activated");
  anchors.delete("one");
  const rotated = await open({ anchors });
  assert.equal(rotated.status().revision, 2);
  assert.equal(await install(release(3), rotated), "rejected");
});

test("native generation saturates at two active plus two queued and recovers", async t => {
  const { store, release, install } = await setup(t);
  await install(release(1));
  const pending = Array.from({ length: 4 }, () => store.passwords.generate(value()));
  assert.equal(store.snapshot().active, 2);
  assert.equal(store.snapshot().queued, 2);
  await assert.rejects(store.passwords.generate(value()), e => e.reason === "overflow");
  assert.ok((await Promise.all(pending)).every(r => r.status === "accepted"));
  assert.equal(await store.passwords.validate(value()), "accepted");
  assert.equal(store.snapshot().active + store.snapshot().queued, 0);
});

test("loopback server can shut down while signed-screened generation is saturated", async t => {
  const { store, release, install } = await setup(t);
  await install(release(1));
  const runtime = await startServer({ host: "127.0.0.1", port: 0, mode: "test" });
  t.after(() => runtime.shutdown());
  const pending = Array.from({ length: 4 }, () => store.passwords.generate(value()));
  assert.equal(store.snapshot().queued, 2);
  await runtime.shutdown();
  assert.equal(runtime.server.listening, false);
  assert.ok((await Promise.all(pending)).every(r => r.status === "accepted"));
  assert.equal(store.snapshot().active + store.snapshot().queued, 0);
});
