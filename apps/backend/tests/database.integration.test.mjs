import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createLogger } from "../src/core/logger/index.ts";
import { createDatabase } from "../src/infrastructure/database/index.ts";
import { parseDatabaseConfig } from "../src/infrastructure/database/config.ts";
import { startBackend } from "../src/server.ts";

function isolatedSettings(input) {
  try {
    const url = new URL(input);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hash
        || !/^\/[a-z][a-z0-9_]*_test$/.test(url.pathname)
        || [...url.searchParams.keys()].some(key => key !== "sslmode")
        || url.searchParams.getAll("sslmode").length > 1) {
      throw new Error();
    }
    const settings = {
      WSN_DB_RUNTIME_APPROVED: "true",
      WSN_DB_HOST: url.hostname.replace(/^\[|\]$/g, ""),
      WSN_DB_PORT: url.port || "5432",
      WSN_DB_NAME: url.pathname.slice(1),
      WSN_DB_USER: decodeURIComponent(url.username),
      WSN_DB_PASSWORD: decodeURIComponent(url.password),
      WSN_DB_TLS: url.searchParams.get("sslmode") ?? "verify-full",
      WSN_DB_POOL_MAX: "1",
    };
    parseDatabaseConfig(settings, "test");
    return settings;
  } catch {
    throw new Error("Refusing unsafe or incomplete isolated PostgreSQL test configuration");
  }
}

test("integration guard rejects non-test targets, owner logins and connection overrides", () => {
  const base = `postgresql://wsn_app:${randomUUID()}@127.0.0.1:5432/`;
  for (const url of [
    base + "wsn_dev", base + "production", base + "test", base + "wsn_test_copy",
    base + "wsn_test?dbname=wsn_dev", base + "wsn_test?host=elsewhere",
    base + "wsn_test?sslmode=prefer", base + "wsn%5Ftest",
    base.replace("wsn_app", "wsn_owner") + "wsn_test",
    "postgres://wsn_app@localhost/wsn_test", "invalid",
  ]) assert.throws(() => isolatedSettings(url), /Refusing unsafe/);
  assert.equal(isolatedSettings(base + "wsn_test").WSN_DB_NAME, "wsn_test");
});

function iamSettings(input) {
  const settings = isolatedSettings(input);
  if (settings.WSN_DB_NAME !== "wsn_iam_test") throw new Error("IAM verification requires wsn_iam_test");
  return settings;
}

test("IAM rehearsal refuses other test databases before initializing the pool", () => {
  const local = `postgresql://wsn_app:${randomUUID()}@127.0.0.1:5432/`;
  assert.throws(() => iamSettings(local + "other_test"), /requires wsn_iam_test/);
  assert.equal(iamSettings(local + "wsn_iam_test").WSN_DB_NAME, "wsn_iam_test");
});

const target = process.env.WSN_TEST_DATABASE_URL;
const live = {
  skip: target ? false : "No WSN_TEST_DATABASE_URL supplied; no PostgreSQL connection attempted",
  timeout: 25_000,
};

test("isolated PostgreSQL: real readiness, single-session commit, rollback and reuse", live, async () => {
  const settings = iamSettings(target);
  const database = createDatabase(settings, "test");
  try {
    assert.equal(await database.checkReadiness(), true);
    const read = async sql => {
      const [row] = await sql`
        SELECT pg_catalog.pg_backend_pid() AS pid,
               pg_catalog.current_setting('application_name') AS marker
      `;
      return { pid: row.pid, marker: row.marker };
    };
    const marker = randomUUID();
    const committed = await database.transaction(async sql => {
      const initial = await read(sql);
      await sql`SELECT pg_catalog.set_config('application_name', ${marker}, false)`;
      return { pid: initial.pid, marker };
    });
    assert.deepEqual(await database.transaction(read), committed);
    const abort = new Error("Rollback fixture");
    await assert.rejects(database.transaction(async sql => {
      await sql`SELECT pg_catalog.set_config('application_name', ${randomUUID()}, false)`;
      assert.notEqual((await read(sql)).marker, marker);
      throw abort;
    }), error => error === abort);
    assert.deepEqual(await database.transaction(read), committed);
  } catch {
    throw new Error("Isolated PostgreSQL checks failed; review runtime restrictions and test setup");
  } finally {
    await database.close();
  }
});

test("isolated PostgreSQL: restricted identity, nested rejection, SQL errors and timeouts", live, async () => {
  const database = createDatabase({
    ...iamSettings(target), WSN_DB_QUERY_TIMEOUT_MS: "750", WSN_DB_ACQUIRE_TIMEOUT_MS: "150",
  }, "test");
  try {
    await database.transaction(async sql => {
      const [row] = await sql`
        SELECT current_database() AS db, session_user AS login, current_user AS effective,
               system_user AS authenticated,
               current_setting('transaction_read_only') AS read_only
      `;
      assert.equal(row.db, "wsn_iam_test");
      assert.equal(row.login, "wsn_app");
      assert.equal(row.effective, "wsn_app");
      assert.equal(row.authenticated, "scram-sha-256:wsn_app");
      assert.equal(row.read_only, "on");
      await assert.rejects(database.transaction(async () => {}), /Nested transactions/);
      assert.equal(await database.checkReadiness(), false);
    });
    assert.equal(await database.checkReadiness(), true);
    await assert.rejects(database.transaction(sql => sql`SELECT 1 / 0`), error => error.code === "22012");
    assert.equal(await database.checkReadiness(), true);
    await assert.rejects(database.transaction(sql => sql`SELECT pg_catalog.pg_sleep(3)`),
      error => ["QUERY_TIMEOUT", "57014"].includes(error.code));
    assert.equal(await database.checkReadiness(), true);
  } catch {
    throw new Error("Isolated PostgreSQL identity, transaction or timeout assertion failed");
  } finally {
    await database.close();
  }
});

test("isolated PostgreSQL: real HTTP readiness, drain and closed pool", live, async () => {
  const settings = iamSettings(target);
  const logs = [];
  let database;
  const runtime = await startBackend(
    { host: "127.0.0.1", port: 0, mode: "test" }, settings,
    createLogger({ write: line => logs.push(line) }),
    (env, mode) => database = createDatabase(env, mode),
  );
  try {
    const origin = `http://127.0.0.1:${runtime.server.address().port}`;
    for (const [path, status] of [["/health/live", "ok"], ["/api/v1/health", "ready"]]) {
      const response = await fetch(origin + path, { headers: { connection: "close" } });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { data: { status } });
    }
    assert.ok(!logs.join("").includes(settings.WSN_DB_PASSWORD));
    assert.doesNotMatch(logs.join(""), /wsn_app|wsn_iam_test|postgresql:|SELECT /);
    const ending = runtime.shutdown();
    assert.equal(await database.checkReadiness(), false);
    await ending;
    assert.equal(runtime.server.listening, false);
    await assert.rejects(database.transaction(async () => {}), /closing/);
  } finally {
    await runtime.shutdown();
  }
});
