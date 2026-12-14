import type { Server } from "node:http";
import type { Socket } from "node:net";
import { WebSocketServer } from "ws";
import type { Authenticate } from "./realtime.types.js";
import { ConnectionManager } from "./connection.manager.js";
import { RoomManager } from "./room.manager.js";
import { commandSchema } from "./event.registry.js";
import { createPublisher } from "./event.publisher.js";
export function attachWebSocket(
  server: Server,
  options: {
    authenticate?: Authenticate;
    origins?: readonly string[];
    heartbeatMs?: number;
    closeMs?: number;
  } = {},
) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 4096,
    perMessageDeflate: false,
  });
  const connections = new ConnectionManager();
  const rooms = new RoomManager();
  const pending = new Set<Socket>();
  let closing = false;
  // The explicit handler type keeps upgrade sockets and buffers out of HTTP controllers.
  const onUpgrade = (
    req: import("node:http").IncomingMessage,
    rawSocket: import("node:stream").Duplex,
    head: Buffer,
  ) => {
    const socket = rawSocket as Socket;
    socket.on("error", () => socket.destroy());
    const reject = (status: number) => {
      socket.end(
        `HTTP/1.1 ${status} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      );
    };
    if (closing || connections.connections.size + pending.size >= 1000) {
      reject(503);
      return;
    }
    if (req.url !== "/api/v1/ws") {
      reject(404);
      return;
    }
    if (req.headers.origin && !options.origins?.includes(req.headers.origin)) {
      reject(403);
      return;
    }
    if (!options.authenticate) {
      reject(401);
      return;
    }
    pending.add(socket);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      socket.destroy();
    }, 5000);
    timer.unref();
    socket.once("close", () => {
      controller.abort();
      pending.delete(socket);
      clearTimeout(timer);
    });
    void Promise.resolve()
      .then(() => options.authenticate!(req, controller.signal))
      .then((principal) => {
        if (socket.destroyed || closing || controller.signal.aborted) return;
        if (!principal) {
          reject(401);
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          connections.add(ws, principal);
          ws.on("error", () => ws.terminate());
          ws.on("pong", () => {
            const state = connections.connections.get(ws);
            if (state) state.alive = true;
          });
          ws.on("close", () => {
            connections.remove(ws);
            rooms.remove(ws);
          });
          let messages = 0;
          let windowStart = Date.now();
          ws.on("message", (data, binary) => {
            if (Date.now() - windowStart >= 10000) {
              messages = 0;
              windowStart = Date.now();
            }
            if (++messages > 20) {
              ws.close(1008, "Message limit exceeded");
              return;
            }
            try {
              if (binary) throw new Error("binary");
              const command = commandSchema.parse(JSON.parse(data.toString()));
              if (command.type === "unsubscribe") rooms.leave(ws, command.room);
              else if (!rooms.join(ws, principal, command.room))
                ws.close(1008, "Subscription denied");
            } catch {
              ws.close(1008, "Invalid command");
            }
          });
        });
      })
      .catch(() => reject(401))
      .finally(() => {
        clearTimeout(timer);
        pending.delete(socket);
      });
  };
  server.on("upgrade", onUpgrade);
  const heartbeat = setInterval(
    () => connections.heartbeat(),
    options.heartbeatMs ?? 30000,
  );
  heartbeat.unref();
  let closePromise: Promise<void> | undefined;
  return {
    connections,
    rooms,
    publish: createPublisher(rooms),
    close() {
      return (closePromise ??= new Promise<void>((resolve, reject) => {
        closing = true;
        clearInterval(heartbeat);
        server.off("upgrade", onUpgrade);
        for (const socket of pending) socket.destroy();
        pending.clear();
        for (const ws of wss.clients) ws.close(1001, "Server shutting down");
        const deadline = setTimeout(() => {
          for (const ws of wss.clients) ws.terminate();
        }, options.closeMs ?? 1000);
        wss.close((error) => {
          clearTimeout(deadline);
          if (error) reject(error);
          else resolve();
        });
      }));
    },
  };
}
