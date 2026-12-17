import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import express from "express";
import { createApp } from "../src/app.ts";
import { AppError } from "../src/core/errors/index.ts";
import { createLogger } from "../src/core/logger/index.ts";
import { correlate, handleError } from "../src/core/middleware/http.ts";
import { rateLimit } from "../src/core/security/rate-limit.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const secret = "private-value-never-echo";

async function listen(t, app) {
  const server = createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, options) => fetch(base + path, options);
}

async function setup(t, dependencies = {}) {
  const logs = [];
  const logger = createLogger({ write: line => logs.push(JSON.parse(line)) });
  const app = createApp({ logger, ...dependencies });
  assert.equal(app.get("trust proxy"), false);
  return { logs, request: await listen(t, app) };
}

async function expectError(response, status, code) {
  assert.equal(response.status, status);
  const id = response.headers.get("x-request-id");
  assert.match(id, uuid);
  const body = await response.json();
  assert.deepEqual(body, { error: { code, message: body.error.message, request_id: id } });
  assert.equal(typeof body.error.message, "string");
  assert.doesNotMatch(JSON.stringify(body), /private-value-never-echo|postgres|stack|\/src\//i);
  return id;
}

test("app factory creates independent applications without starting a listener", () => {
  const first = createApp();
  const second = createApp();
  assert.notEqual(first, second);
  assert.equal(first.enabled("x-powered-by"), false);
});

test("live and v1 discovery have minimal responses and do not invoke readiness", async t => {
  let checks = 0;
  const { request } = await setup(t, { checkReadiness: async () => { checks++; return false; } });
  const live = await request("/health/live", { headers: { origin: "https://example.invalid" } });
  assert.equal(live.status, 200);
  assert.deepEqual(await live.json(), { data: { status: "ok" } });
  assert.equal(live.headers.get("cache-control"), "no-store");
  assert.equal(live.headers.get("x-content-type-options"), "nosniff");
  assert.equal(live.headers.get("x-powered-by"), null);
  assert.equal(live.headers.get("access-control-allow-origin"), null);
  const root = await request("/api/v1");
  assert.equal(root.status, 200);
  assert.deepEqual(await root.json(), { data: { name: "Wildlife Safety Network API", version: "v1" } });
  assert.equal(checks, 0);
});

test("absent, negative, malformed and rejected readiness checks fail closed", async t => {
  for (const checkReadiness of [
    undefined, async () => false, async () => "ready", async () => { throw new Error(`postgres ${secret}`); },
  ]) {
    const { request, logs } = await setup(t, { checkReadiness });
    await expectError(await request("/api/v1/health"), 503, "SERVICE_UNAVAILABLE");
    assert.doesNotMatch(JSON.stringify(logs), /postgres|private-value-never-echo/);
  }
});

test("unknown, legacy and unfinished product routes have the same JSON 404", async t => {
  const { request } = await setup(t);
  for (const path of ["/missing", "/health/health", "/users/users", "/api/v1/users", "/api/v1/reports",
    "/api/v1/alerts", "/api/v1/auth/login", "/api/v1/ws", "/api/v2"]) {
    await expectError(await request(path), 404, "NOT_FOUND");
  }
});

test("JSON parser precedes routing and enforces a strict 1 MiB limit", async t => {
  const { request } = await setup(t);
  const post = (body, type = "application/json") => request("/missing", {
    method: "POST", headers: { "content-type": type }, body,
  });
  await expectError(await post(`{"password":"${secret}"`), 400, "INVALID_JSON");
  await expectError(await post("null", "application/problem+json"), 400, "INVALID_JSON");
  await expectError(await post("{}", "application/json; charset=latin1"), 415, "UNSUPPORTED_MEDIA_TYPE");
  const exact = "[]".padEnd(1024 * 1024);
  await expectError(await post(exact), 404, "NOT_FOUND");
  await expectError(await post(exact + " "), 413, "PAYLOAD_TOO_LARGE");
});

test("logs contain only safe metadata with fresh IDs, never caller IDs or request content", async t => {
  const { request, logs } = await setup(t);
  const headers = {
    "content-type": "application/json", authorization: `Bearer ${secret}`, cookie: `sid=${secret}`,
    "x-request-id": "00000000-0000-4000-8000-000000000000", "x-forwarded-for": "192.0.2.17",
  };
  const first = await request(`/health/live?token=${secret}`, { headers });
  await first.json();
  const second = await request(`/${secret}?latitude=-17.9423`, {
    method: "POST", headers, body: JSON.stringify({ password: secret, longitude: 25.8359 }),
  });
  const firstId = first.headers.get("x-request-id");
  const secondId = await expectError(second, 404, "NOT_FOUND");
  assert.match(firstId, uuid);
  assert.notEqual(firstId, secondId);
  assert.equal(logs.length, 2);
  assert.deepEqual(logs.map(log => log.request_id), [firstId, secondId]);
  for (const log of logs) {
    assert.notEqual(log.request_id, headers["x-request-id"]);
    assert.deepEqual(Object.keys(log).sort(),
      ["duration_ms", "event", "level", "method", "request_id", "service", "status", "time"]);
  }
  assert.doesNotMatch(JSON.stringify(logs), /private-value-never-echo|192\.0\.2\.17|17\.9423|25\.8359/);
});

test("Express 5 async errors use the fixed public catalog, even for modified exceptions", async t => {
  const app = express();
  app.use(correlate);
  app.get("/:code", async req => {
    if (req.params.code === "unknown") throw Object.assign(new Error(secret), { status: 401 });
    const error = new AppError(req.params.code);
    error.message = secret;
    throw error;
  });
  app.use(handleError);
  const request = await listen(t, app);
  for (const [code, status] of Object.entries({
    INVALID_REQUEST: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, CONFLICT: 409, INTERNAL_ERROR: 500,
  })) {
    await expectError(await request(`/${code}`), status, code);
  }
  await expectError(await request("/unknown"), 500, "INTERNAL_ERROR");
});

test("rate-limit adapter uses the direct peer, sends Retry-After and fails closed", async t => {
  const app = express();
  app.use(correlate);
  const decisions = [{ allowed: true }, { allowed: false, retryAfterSeconds: 7 }, {}, null];
  const peers = [];
  app.use(rateLimit(async peer => {
    peers.push(peer);
    if (!decisions.length) throw new Error(secret);
    return decisions.shift();
  }));
  app.get("/", (_req, res) => res.sendStatus(204));
  app.use(handleError);
  const request = await listen(t, app);
  assert.equal((await request("/", { headers: { "x-forwarded-for": "192.0.2.17" } })).status, 204);
  assert.equal(peers[0], "127.0.0.1");
  const limited = await request("/");
  assert.equal(limited.headers.get("retry-after"), "7");
  await expectError(limited, 429, "RATE_LIMITED");
  for (let i = 0; i < 3; i++) await expectError(await request("/"), 503, "SERVICE_UNAVAILABLE");
});
