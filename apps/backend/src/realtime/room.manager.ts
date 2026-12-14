import type { WebSocket } from "ws";
import type { Principal } from "./realtime.types.js";
export class RoomManager {
  private readonly rooms = new Map<string, Set<WebSocket>>();
  join(socket: WebSocket, principal: Principal, room: string) {
    if (room !== "system:status" || !principal.rooms.includes(room))
      return false;
    const members = this.rooms.get(room) ?? new Set<WebSocket>();
    members.add(socket);
    this.rooms.set(room, members);
    return true;
  }
  leave(socket: WebSocket, room: string) {
    const members = this.rooms.get(room);
    members?.delete(socket);
    if (!members?.size) this.rooms.delete(room);
  }
  remove(socket: WebSocket) {
    for (const room of this.rooms.keys()) this.leave(socket, room);
  }
  members(room: string): Iterable<WebSocket> {
    return this.rooms.get(room) ?? [];
  }
}
