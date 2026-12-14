import { WebSocket } from "ws";
import { eventSchema } from "./event.registry.js";
import type { RealtimeEvent } from "./realtime.types.js";
import type { RoomManager } from "./room.manager.js";
// Replace this local transport with shared distribution when deploying multiple replicas.
export function createPublisher(rooms: RoomManager) {
  return (event: RealtimeEvent) => {
    const payload = JSON.stringify(eventSchema.parse(event));
    for (const socket of rooms.members("system:status")) {
      if (socket.bufferedAmount > 65536) {
        socket.close(1013, "Slow consumer");
        continue;
      }
      if (socket.readyState === WebSocket.OPEN) socket.send(payload);
    }
  };
}
