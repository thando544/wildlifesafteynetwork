import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createDatabase } from "../src/infrastructure/database/index.ts";
import { parseDatabaseConfig } from "../src/infrastructure/database/config.ts";

// Never pass the raw URL to the driver: connection options could redirect it.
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

const target = process.env.WSN_TEST_DATABASE_URL;
test("isolated PostgreSQL: real readiness, single-session commit, rollback and reuse", {
  skip: target ? false : "No WSN_TEST_DATABASE_URL supplied; no PostgreSQL connection attempted",
  timeout: 25_000,
}, async () => {
  const settings = isolatedSettings(target);
  const database = createDatabase(settings, "test");
  try {
    assert.equal(await database.checkReadiness(), true);
    // Session-local state only. No tables, DDL, records or migrations are needed.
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
