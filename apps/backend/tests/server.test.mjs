import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { parseConfig } from "../src/core/config/index.ts";
import { createLogger } from "../src/core/logger/index.ts";
import { startServer } from "../src/server.ts";

const config = { ...parseConfig({ NODE_ENV: "test" }), port: 0 };
const logger = createLogger({ write() {} });

test("configuration defaults to local development and exposes only validated settings", () => {
  assert.deepEqual(parseConfig({}), { mode: "development", host: "127.0.0.1", port: 3000 });
  assert.deepEqual(parseConfig({ NODE_ENV: "production", PORT: "65535", PASSWORD: "ignored" }),
    { mode: "production", host: "0.0.0.0", port: 65535 });
  assert.equal(parseConfig({ NODE_ENV: "test", PORT: "1" }).port, 1);
});

test("invalid or missing production configuration fails without reflecting values", () => {
  for (const PORT of ["", "0", "65536", "1.5", "1e3", "-1", " 3000", "123abc", "secret"]) {
    assert.throws(() => parseConfig({ PORT }), { message: "Invalid NODE_ENV or PORT" });
  }
  assert.throws(() => parseConfig({ NODE_ENV: "secret" }), { message: "Invalid NODE_ENV or PORT" });
  assert.throws(() => parseConfig({ NODE_ENV: "production" }), /PORT is required/);
});

test("startup rejects invalid production settings with a sanitized log and nonzero exit", () => {
  const result = spawnSync(process.execPath, ["--import", "tsx", "src/server.ts"], {
    cwd: new URL("../", import.meta.url),
    env: { NODE_ENV: "production", PORT: "never-log-this" },
    encoding: "utf8",
    timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).event, "startup.failed");
  assert.doesNotMatch(result.stdout + result.stderr, /never-log-this|ZodError|stack/);
});

test("concurrent shutdown drains active HTTP before disposing resources exactly once", { timeout: 5000 }, async t => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const events = [];
  const runtime = await startServer(config, {
    logger,
    async checkReadiness() {
      entered.resolve();
      await release.promise;
      events.push("complete");
      return false;
    },
    async closeResources() { events.push("closed"); },
  });
  t.after(() => {
    release.resolve();
    return runtime.shutdown();
  });
  const response = fetch(`http://127.0.0.1:${runtime.server.address().port}/api/v1/health`, {
    headers: { connection: "close" },
  });
  await entered.promise;
  const closing = runtime.shutdown();
  assert.equal(runtime.shutdown(), closing);
  assert.equal(runtime.server.listening, false);
  assert.deepEqual(events, []);
  release.resolve();
  assert.equal((await response).status, 503);
  await closing;
  assert.deepEqual(events, ["complete", "closed"]);
});

test("a listener startup failure releases initialized resources and sanitizes the error", async t => {
  const first = await startServer(config, { logger });
  t.after(first.shutdown);
  let closed = 0;
  await assert.rejects(startServer({ ...config, port: first.server.address().port }, {
    logger, async closeResources() { closed++; },
  }), { message: "HTTP startup failed" });
  assert.equal(closed, 1);
});
