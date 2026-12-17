import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createLogger } from "../src/core/logger/index.ts";
import { createDatabase } from "../src/infrastructure/database/index.ts";
import { parseDatabaseConfig } from "../src/infrastructure/database/config.ts";
import { startBackend } from "../src/server.ts";

const env = {
  WSN_DB_RUNTIME_APPROVED: "true",
  WSN_DB_HOST: "database.invalid",
  WSN_DB_PORT: "5432",
  WSN_DB_NAME: "example_test",
  WSN_DB_USER: "wsn_app",
  WSN_DB_PASSWORD: randomUUID(),
};
const http = { host: "127.0.0.1", mode: "test", port: 0 };

// Model the driver's documented lease contract; no database or network SQL.
function driver({ probe = () => [{ ok: 1 }], rollbackFailure = false } = {}) {
  const events = [];
  const queries = [];
  const options = [];
  const connect = settings => {
    options.push(settings);
    function tag(scope) {
      return (strings, ...args) => {
        const text = strings.join("?");
        queries.push({ scope, text, args });
        if (text.includes("SELECT 1 AS ok")) {
          return { signal: signal => probe(signal) };
        }
        return Promise.resolve([{ value: args[0] }]);
      };
    }
    const pool = tag("pool");
    pool.begin = async (mode, run) => {
      events.push("acquire", `begin ${mode}`);
      try {
        const result = await run(tag("lease"));
        events.push("commit");
        return result;
      } catch (error) {
        events.push("rollback");
        if (rollbackFailure) throw new Error("Driver rollback failure");
        throw error;
      } finally {
        events.push("release");
      }
    };
    pool.end = async ({ timeout }) => events.push(`close ${timeout}`);
    return pool;
  };
  return { connect, events, queries, options };
}

async function runHttp(t, settings, connect) {
  const logs = [];
  const logger = createLogger({ write: line => logs.push(line) });
  const runtime = await startBackend(http, settings, logger,
    (input, mode) => createDatabase(input, mode, connect));
  t.after(runtime.shutdown);
  const origin = `http://127.0.0.1:${runtime.server.address().port}`;
  return {
    runtime, logs,
    live: () => fetch(`${origin}/health/live`),
    ready: () => fetch(`${origin}/api/v1/health`, { headers: { connection: "close" } }),
  };
}

test("database opt-in requires independent runtime credentials, never driver defaults", () => {
  const never = () => assert.fail("Unexpected initialization");
  assert.equal(createDatabase({}, "test", never), undefined);
  assert.equal(createDatabase({ ...env, WSN_DB_RUNTIME_APPROVED: "false" }, "test", never), undefined);
  for (const key of ["HOST", "PORT", "NAME", "USER", "PASSWORD"]) {
    const input = { ...env, [`WSN_DB_${key}`]: undefined };
    assert.throws(() => createDatabase(input, "test", never), /Invalid database configuration/);
  }
  assert.doesNotMatch(JSON.stringify(parseDatabaseConfig(env, "test")), new RegExp(env.WSN_DB_PASSWORD));
});

test("reject privileged identities, ambiguous hosts, invalid bounds and unverified remote TLS", () => {
  for (const [name, invalid] of Object.entries({
    USER: ["postgres", "wsn_owner", "wsn_migrator", "someone_else"],
    HOST: ["", "host,otherhost", "/tmp/socket", "db.invalid:1234"],
    PORT: ["0", "65536", "1e3", "-1"], NAME: ["", "app?user=x"], PASSWORD: ["", "  "],
    POOL_MAX: ["0", "33"], ACQUIRE_TIMEOUT_MS: ["0", "30001"],
    QUERY_TIMEOUT_MS: ["60001", "1.5"], IDLE_TIMEOUT_MS: ["0", "600001"],
    TLS: ["allow", "prefer", "require", "disable"],
  })) {
    for (const value of invalid) {
      assert.throws(() => parseDatabaseConfig({ ...env, [`WSN_DB_${name}`]: value }, "test"),
        /Invalid database configuration|TLS verification required/);
    }
  }
  const local = { ...env, WSN_DB_HOST: "127.0.0.1", WSN_DB_TLS: "disable" };
  assert.throws(() => parseDatabaseConfig(local, "production"), /TLS verification required/);
  assert.equal(parseDatabaseConfig(local, "development").tls, "disable");
});

test("one lazy pool receives explicit bounds in driver seconds and PostgreSQL milliseconds", async () => {
  const fake = driver();
  const db = createDatabase({
    ...env, WSN_DB_POOL_MAX: "2", WSN_DB_ACQUIRE_TIMEOUT_MS: "700",
    WSN_DB_QUERY_TIMEOUT_MS: "1800", WSN_DB_IDLE_TIMEOUT_MS: "15500",
  }, "test", fake.connect);
  assert.equal(fake.queries.length, 0);
  assert.equal(await db.checkReadiness(), true);
  assert.equal(await db.checkReadiness(), true);
  assert.equal(fake.queries.length, 2);
  assert.equal(fake.options.length, 1);
  const [options] = fake.options;
  assert.equal(options.max, 2);
  assert.equal(options.min, 0);
  assert.equal(options.connect_timeout, 0.7);
  assert.equal(options.queue_timeout, 0.7);
  assert.equal(options.query_timeout, 1.8);
  assert.equal(options.idle_timeout, 15.5);
  assert.equal(options.connection.statement_timeout, 1800);
  assert.equal(options.connection.default_transaction_read_only, true);
  assert.equal(options.require_auth, "scram-sha-256");
  assert.equal(options.debug, false);
  assert.equal(options.onnotice, false);
  assert.equal(options.ssl.rejectUnauthorized, true);
  await db.close();
});

test("HTTP readiness requires a fresh successful probe and liveness never probes", async t => {
  const results = [[{ ok: 1 }], [], [{ ok: "1" }], [{ ok: 1 }, { ok: 1 }]];
  const fake = driver({ probe: () => results.shift() });
  const { live, ready } = await runHttp(t, env, fake.connect);
  assert.equal((await live()).status, 200);
  assert.equal(fake.queries.length, 0);
  const success = await ready();
  assert.equal(success.status, 200);
  assert.deepEqual(await success.json(), { data: { status: "ready" } });
  for (let i = 0; i < 3; i++) assert.equal((await ready()).status, 503);
  const [{ text, args }] = fake.queries;
  assert.deepEqual(args, ["wsn_app", "example_test"]);
  for (const guard of ["SESSION_USER", "rolsuper", "datdba", "pg_auth_members",
    "has_schema_privilege", "has_table_privilege", "has_any_column_privilege"]) {
    assert.ok(text.includes(guard));
  }
});

test("disabled database, invalid settings, pool errors and query failures preserve sanitized HTTP liveness", async t => {
  const fail = () => { throw new Error(`SELECT secret ${env.WSN_DB_PASSWORD} database.invalid`); };
  for (const [settings, connect] of [
    [{}, fail], [{ ...env, WSN_DB_USER: "wsn_owner" }, fail],
    [env, fail], [env, driver({ probe: fail }).connect],
  ]) {
    const { live, ready, logs } = await runHttp(t, settings, connect);
    assert.equal((await live()).status, 200);
    const response = await ready();
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.error.code, "SERVICE_UNAVAILABLE");
    assert.equal(body.error.request_id, response.headers.get("x-request-id"));
    const output = JSON.stringify([logs, body]);
    assert.ok(!output.includes(env.WSN_DB_PASSWORD));
    assert.doesNotMatch(output, /SELECT|database\.invalid|wsn_owner|wsn_app|example_test/);
  }
});

test("readiness deadline cancels a stalled probe, coalesces demand and permits recovery", { timeout: 1500 }, async () => {
  let signal;
  const fake = driver({ probe: token => {
    if (signal) return [{ ok: 1 }];
    signal = token;
    return new Promise(() => {});
  } });
  const db = createDatabase({ ...env, WSN_DB_ACQUIRE_TIMEOUT_MS: "10", WSN_DB_QUERY_TIMEOUT_MS: "10" },
    "test", fake.connect);
  assert.deepEqual(await Promise.all([db.checkReadiness(), db.checkReadiness()]), [false, false]);
  assert.equal(signal.aborted, true);
  assert.equal(fake.queries.length, 1);
  assert.equal(await db.checkReadiness(), true);
  await db.close();
});

test("transaction binds values on one lease, commits, releases and invalidates escaped tags", async () => {
  const fake = driver();
  const db = createDatabase(env, "test", fake.connect);
  let escaped;
  const value = await db.transaction(async sql => {
    escaped = sql;
    assert.equal(sql.unsafe, undefined);
    assert.equal(sql.begin, undefined);
    const [row] = await sql`SELECT ${"bound-value"}::text AS value`;
    const [again] = await sql`SELECT ${row.value}::text AS value`;
    return again.value;
  });
  assert.equal(value, "bound-value");
  assert.deepEqual(fake.events, ["acquire", "begin read only", "commit", "release"]);
  assert.deepEqual(fake.queries.map(q => q.scope), ["lease", "lease", "lease"]);
  assert.equal(fake.queries[1].text, "SELECT ?::text AS value");
  await assert.rejects(escaped`SELECT 1`, /scope closed/);
  await db.close();
});

test("rollback releases the lease, preserves the original failure and disallows nesting", async () => {
  for (const rollbackFailure of [false, true]) {
    const fake = driver({ rollbackFailure });
    const db = createDatabase(env, "test", fake.connect);
    const original = new Error("use case failed");
    await assert.rejects(db.transaction(async () => {
      await assert.rejects(db.transaction(async () => {}), /Nested transactions/);
      throw original;
    }), error => error === original);
    assert.deepEqual(fake.events, ["acquire", "begin read only", "rollback", "release"]);
    await db.close();
  }
});

test("shutdown rejects further statements on an active scope and rolls back before release", async () => {
  const fake = driver();
  const db = createDatabase(env, "test", fake.connect);
  await assert.rejects(db.transaction(async sql => {
    await sql`SELECT ${1}::int AS value`;
    db.beginShutdown();
    await sql`SELECT ${2}::int AS value`;
  }), /scope closed/);
  assert.equal(fake.queries.length, 2); 
  assert.deepEqual(fake.events, ["acquire", "begin read only", "rollback", "release"]);
  await db.close();
  assert.equal(await db.checkReadiness(), false);
  await assert.rejects(db.transaction(async () => {}), /closing/);
});

test("a rejected runtime identity never reaches repository work", async () => {
  const fake = driver({ probe: () => [] });
  const db = createDatabase(env, "test", fake.connect);
  await assert.rejects(db.transaction(async () => assert.fail("Unapproved access")), /access unavailable/);
  assert.deepEqual(fake.events, ["acquire", "begin read only", "rollback", "release"]);
  await db.close();
});

test("shutdown prevents new work and invalidates an already running readiness check before closing once", { timeout: 5000 }, async t => {
  const entered = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const fake = driver({ probe: () => { entered.resolve(); return finish.promise; } });
  let db;
  const runtime = await startBackend(http, env, createLogger({ write() {} }),
    () => db = createDatabase(env, "test", fake.connect));
  t.after(runtime.shutdown);
  const response = fetch(`http://127.0.0.1:${runtime.server.address().port}/api/v1/health`,
    { headers: { connection: "close" } });
  await entered.promise;
  const closing = runtime.shutdown();
  assert.equal(await db.checkReadiness(), false);
  await assert.rejects(db.transaction(async () => {}), /closing/);
  assert.deepEqual(fake.events, []);
  finish.resolve([{ ok: 1 }]);
  assert.equal((await response).status, 503);
  await closing;
  await db.close();
  assert.equal(fake.queries.length, 1);
  assert.deepEqual(fake.events, ["close 3"]);
});
