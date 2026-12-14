import { WebSocket } from "ws";
import type { Principal } from "./realtime.types.js";
export class ConnectionManager {
  readonly connections = new Map<
    WebSocket,
    { principal: Principal; alive: boolean }
  >();
  add(socket: WebSocket, principal: Principal) {
    this.connections.set(socket, { principal, alive: true });
  }
  remove(socket: WebSocket) {
    this.connections.delete(socket);
  }
  heartbeat() {
    for (const [socket, state] of this.connections) {
      if (!state.alive) {
        socket.terminate();
        continue;
      }
      state.alive = false;
      if (socket.readyState === WebSocket.OPEN) socket.ping();
    }
  }
}
