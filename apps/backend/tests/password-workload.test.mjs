import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createPasswordWorkload, PasswordWorkError } from "../src/modules/identity/password-workload.ts";
import { createPasswords } from "../src/modules/identity/passwords.ts";

const config = { concurrency: 1, queueSize: 1, timeoutMs: 5000 };
const fails = reason => error => error instanceof PasswordWorkError && error.reason === reason;

test("invalid limits cannot disable the resource bounds", () => {
  for (const override of [{ concurrency: 0 }, { concurrency: 5 }, { concurrency: 1.5 }, { queueSize: -1 },
    { queueSize: 33 }, { timeoutMs: 0 }, { timeoutMs: 60001 }, { timeoutMs: NaN }]) {
    assert.throws(() => createPasswordWorkload({ ...config, ...override }), RangeError);
  }
});

test("simultaneous completions drain the bounded queue once in FIFO order", async () => {
  const pool = createPasswordWorkload({ ...config, concurrency: 2, queueSize: 2 });
  const gate = Promise.withResolvers();
  const order = [];
  const jobs = [1, 2, 3, 4].map(id => pool.run(async () => {
    order.push(id);
    await gate.promise;
    return id;
  }));
  assert.deepEqual(order, [1, 2]);
  assert.equal(pool.snapshot().queued, 2);
  for (let i = 0; i < 100; i++) await assert.rejects(pool.run(async () => 5), fails("overflow"));
  gate.resolve();
  assert.deepEqual(await Promise.all(jobs), [1, 2, 3, 4]);
  assert.deepEqual(order, [1, 2, 3, 4]);
  const stats = pool.snapshot();
  assert.equal(stats.peakActive, 2);
  assert.equal(stats.peakQueued, 2);
  assert.equal(stats.overflow, 100);
  assert.equal(stats.completed, 4);
  assert.equal(stats.active + stats.queued, 0);
  assert.ok(stats.totalWaitMs >= stats.maxWaitMs);
});

test("expired and cancelled queue entries free capacity without ever starting", async () => {
  const pool = createPasswordWorkload(config);
  const gate = Promise.withResolvers();
  const running = pool.run(() => gate.promise);
  const controller = new AbortController();
  const queued = pool.run(async () => 1, { signal: controller.signal });
  controller.abort();
  await assert.rejects(queued, fails("cancelled"));
  await assert.rejects(pool.run(async () => 2, { signal: controller.signal }), fails("cancelled"));
  await assert.rejects(pool.run(async () => 3, { timeoutMs: 0 }), fails("deadline"));
  await assert.rejects(pool.run(async () => 4, { timeoutMs: 10 }), fails("deadline"));
  assert.equal(pool.snapshot().queued, 0);
  assert.equal(pool.snapshot().started, 1);
  gate.resolve();
  await running;
});

for (const reason of ["cancelled", "deadline"]) {
  test(`${reason}: abandoning the caller does not release a running native slot`, async () => {
    const pool = createPasswordWorkload(config);
    const gate = Promise.withResolvers();
    const controller = new AbortController();
    const attempt = pool.run(() => gate.promise, {
      signal: controller.signal, timeoutMs: reason === "deadline" ? 10 : 5000,
    });
    if (reason === "cancelled") controller.abort();
    await assert.rejects(attempt, fails(reason));
    const next = pool.run(async () => true);
    await assert.rejects(pool.run(async () => true), fails("overflow"));
    assert.equal(pool.snapshot().active, 1);
    assert.equal(pool.snapshot().started, 1);
    gate.resolve();
    assert.equal(await next, true);
    assert.equal(pool.snapshot().completed, 1);
    assert.equal(pool.snapshot()[reason], 1);
    assert.equal(pool.snapshot().active, 0);
  });
}

test("a screening deadline signals the dependency and prevents late hashing", async () => {
  const workload = createPasswordWorkload(config);
  const gate = Promise.withResolvers();
  let hashes = 0;
  let seen;
  const api = createPasswords({
    workload, profile: "A",
    blocklist: { contains: async (_, signal) => { seen = signal; return gate.promise; } },
    derive: async () => { hashes++; return Buffer.alloc(32); },
  });
  const attempt = api.generate(randomBytes(24).toString("base64url"), { timeoutMs: 10 });
  await assert.rejects(attempt, fails("deadline"));
  assert.equal(seen.aborted, true);
  gate.resolve(false);
  await setImmediate();
  assert.equal(hashes, 0);
  assert.equal(workload.snapshot().active, 0);
});

test("dependency failure releases the slot and the next job runs normally", async () => {
  const pool = createPasswordWorkload(config);
  const gate = Promise.withResolvers();
  const failed = pool.run(() => gate.promise);
  const next = pool.run(async () => true);
  gate.reject(new Error("internal only"));
  await assert.rejects(failed, fails("unavailable"));
  assert.equal(await next, true);
  assert.equal(pool.snapshot().unavailable, 1);
  assert.equal(pool.snapshot().active, 0);
});
