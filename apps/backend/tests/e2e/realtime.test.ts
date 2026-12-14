import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { attachWebSocket } from "../../src/realtime/websocket.server.js";
import { startServer } from "../../src/server.js";
import { parseConfig } from "../../src/core/config.js";
import type { Database } from "../../src/infrastructure/database/index.js";

async function setup(options: Parameters<typeof attachWebSocket>[1] = {}) {
  const server = createServer();
  const realtime = attachWebSocket(server, options);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    realtime,
    url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/ws`,
    async close() {
      await realtime.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
const authenticated = {
  authenticate: async () => ({ userId: "test", rooms: ["system:status"] }),
  closeMs: 30,
};

test("upgrades reject unauthenticated clients and disallowed origins", async (t) => {
  const runtime = await setup();
  t.after(() => runtime.close());
  const rejected = (origin?: string) =>
    new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(runtime.url, origin ? { origin } : {});
      ws.on("unexpected-response", (_req, res) => {
        res.resume();
        resolve(res.statusCode!);
        ws.terminate();
      });
      ws.on("error", () => {});
      ws.on("open", () => {
        ws.terminate();
        reject(new Error("Unexpected upgrade"));
      });
    });
  assert.equal(await rejected(), 401);
  assert.equal(await rejected("https://untrusted.example"), 403);
});

test("authorized rooms receive validated events; privileged channels and coordinate payloads rejected", async (t) => {
  const runtime = await setup(authenticated);
  t.after(() => runtime.close());
  const ws = new WebSocket(runtime.url);
  await once(ws, "open");
  ws.send(JSON.stringify({ type: "subscribe", room: "system:status" }));
  // A ping/pong round trip guarantees the subscription frame has been processed.
  ws.ping();
  await once(ws, "pong");
  const event = {
    version: 1 as const,
    id: randomUUID(),
    type: "system.status" as const,
    occurredAt: new Date().toISOString(),
    data: { status: "available" as const },
  };
  const received = once(ws, "message");
  runtime.realtime.publish(event);
  assert.deepEqual(JSON.parse(String((await received)[0])), event);
  assert.throws(() =>
    runtime.realtime.publish({
      ...event,
      data: { ...event.data, latitude: 1 },
    } as typeof event),
  );
  const closed = once(ws, "close");
  ws.send(JSON.stringify({ type: "subscribe", room: "rangers:private" }));
  assert.equal((await closed)[0], 1008);
});

test("heartbeat terminates dead connections and graceful shutdown closes clients", async (t) => {
  const runtime = await setup({ ...authenticated, heartbeatMs: 20 });
  t.after(() => runtime.close());
  const dead = new WebSocket(runtime.url, { autoPong: false });
  await once(dead, "open");
  assert.equal((await once(dead, "close"))[0], 1006);
  const live = new WebSocket(runtime.url);
  await once(live, "open");
  const closed = once(live, "close");
  await runtime.realtime.close();
  assert.equal((await closed)[0], 1001);
  assert.equal(runtime.realtime.connections.connections.size, 0);
});

test("message limits and denied room permissions close connections", async (t) => {
  const runtime = await setup({
    authenticate: async () => ({ userId: "test", rooms: [] }),
  });
  t.after(() => runtime.close());
  const ws = new WebSocket(runtime.url);
  await once(ws, "open");
  const closed = once(ws, "close");
  ws.send(JSON.stringify({ type: "subscribe", room: "system:status" }));
  assert.equal((await closed)[0], 1008);
  const burst = new WebSocket(runtime.url);
  await once(burst, "open");
  const limited = once(burst, "close");
  for (let i = 0; i < 21; i++)
    burst.send(JSON.stringify({ type: "unsubscribe", room: "system:status" }));
  assert.equal((await limited)[0], 1008);
});

test("server startup and idempotent shutdown close pool; startup failures close pool", async () => {
  const config = parseConfig({
    PORT: "3001",
    HOST: "127.0.0.1",
    DB_HOST: "localhost",
    DB_NAME: "test",
    DB_USER: "test",
    DB_PASSWORD: "test",
  });
  config.port = 0;
  let closed = 0;
  const db = {
    health: async () => {},
    capabilities: async () => ({ available: false, installed: false }),
    close: async () => {
      closed++;
    },
  } as unknown as Database;
  const runtime = await startServer(config, db);
  const port = (runtime.server.address() as AddressInfo).port;
  assert.equal(
    (await fetch(`http://127.0.0.1:${port}/api/v1/health`)).status,
    200,
  );
  await Promise.all([runtime.shutdown(), runtime.shutdown()]);
  assert.equal(closed, 1);
  assert.equal(runtime.server.listening, false);
  await assert.rejects(
    startServer(config, {
      ...db,
      health: async () => {
        throw new Error("offline");
      },
    }),
    /offline/,
  );
  assert.equal(closed, 2);
});
