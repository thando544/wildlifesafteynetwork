import type { IncomingMessage } from "node:http";
import type { z } from "zod";
import type { eventSchema } from "./event.registry.js";
export type RealtimeEvent = z.infer<typeof eventSchema>;
export type Principal = { userId: string; rooms: readonly string[] };
export type Authenticate = (
  request: IncomingMessage,
  signal: AbortSignal,
) => Promise<Principal | null>;
