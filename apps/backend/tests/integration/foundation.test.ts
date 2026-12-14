import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Pool, PoolClient } from "pg";
import { createApp } from "../../src/app.js";
import { parseConfig } from "../../src/core/config.js";
import { transaction } from "../../src/infrastructure/database/index.js";
import {
  MemoryCounterStore,
  createLimiter,
  policies,
  rateLimitKey,
  normalizeAccount,
} from "../../src/core/security/rate-limiting/index.js";

test("HTTP routes, correlation, safe errors and payload limits", async (t) => {
  let healthy = true;
  const server = createServer(
    createApp({
      health: async () => {
        if (!healthy) throw new Error("private database credential");
      },
    }),
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const index = await fetch(base + "/api/v1");
  assert.equal(index.status, 200);
  assert.equal(index.headers.get("x-powered-by"), null);
  assert.ok(index.headers.get("x-request-id"));
  assert.equal((await index.json()).data.version, "v1");
  assert.equal((await fetch(base + "/api/v1/health")).status, 200);
  healthy = false;
  const failed = await fetch(base + "/api/v1/health");
  assert.equal(failed.status, 503);
  assert.ok(!(await failed.text()).includes("credential"));
  assert.equal((await fetch(base + "/health/live")).status, 200);
  for (const path of [
    "/api/v1/auth/login",
    "/api/v1/users",
    "/api/v1/sightings",
    "/api/v1/notifications",
    "/api/v2",
  ])
    assert.equal((await fetch(base + path)).status, 404);
  const malformed = await fetch(base + "/api/v1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, "INVALID_JSON");
  const large = await fetch(base + "/api/v1", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body: "a".repeat(1100000) }),
  });
  assert.equal(large.status, 413);
});

test("configuration rejects invalid settings without disclosing values", () => {
  assert.throws(
    () => parseConfig({ DB_PASSWORD: "secret-value" }),
    (error) =>
      error instanceof Error && !error.message.includes("secret-value"),
  );
  const config = parseConfig({
    PORT: "3001",
    DB_HOST: "localhost",
    DB_NAME: "test",
    DB_USER: "test",
    DB_PASSWORD: "secret",
  });
  assert.equal(config.port, 3001);
  assert.equal(config.database.port, 5432);
});

test("transactions commit, roll back and destroy clients when rollback fails", async () => {
  for (const scenario of ["success", "failure", "rollback-failure"]) {
    const queries: string[] = [];
    let released: boolean | undefined;
    const client = {
      query: async (sql: string) => {
        queries.push(sql);
        if (scenario === "rollback-failure" && sql === "ROLLBACK")
          throw new Error("rollback");
      },
      release: (broken: boolean) => {
        released = broken;
      },
    } as unknown as PoolClient;
    const pool = { connect: async () => client } as Pick<Pool, "connect">;
    const operation = transaction(pool, async (c) => {
      assert.equal(c, client);
      if (scenario !== "success") throw new Error("operation");
      return 42;
    });
    if (scenario === "success") {
      assert.equal(await operation, 42);
      assert.deepEqual(queries, ["BEGIN", "COMMIT"]);
    } else {
      await assert.rejects(operation, /operation/);
      assert.deepEqual(queries, ["BEGIN", "ROLLBACK"]);
    }
    assert.equal(released, scenario === "rollback-failure");
  }
});

test("atomic counters enforce limits under concurrent calls, expire and reject production memory", async () => {
  let now = Date.now();
  const store = new MemoryCounterStore(() => now);
  const limit = createLimiter(store);
  const results = await Promise.all(
    Array.from({ length: 30 }, () => limit("test", policies.loginFailure)),
  );
  assert.equal(results.filter((r) => r.allowed).length, 5);
  now += policies.loginFailure.windowMs;
  assert.equal((await limit("test", policies.loginFailure)).allowed, true);
  assert.throws(() => createLimiter(store, true), /shared/);
  const failing = createLimiter(
    {
      scope: "shared",
      increment: async () => {
        throw new Error("unavailable");
      },
    },
    true,
  );
  await assert.rejects(failing("key", policies.loginBurst), /unavailable/);
  assert.equal(normalizeAccount(" Person@Example.com "), "person@example.com");
  assert.notEqual(
    rateLimitKey("secret", "login", ["ab", "c"]),
    rateLimitKey("secret", "login", ["a", "bc"]),
  );
});
