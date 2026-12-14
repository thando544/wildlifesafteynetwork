import { z } from "zod";
export const commandSchema = z
  .object({
    type: z.enum(["subscribe", "unsubscribe"]),
    room: z.literal("system:status"),
  })
  .strict();
export const eventSchema = z
  .object({
    version: z.literal(1),
    id: z.uuid(),
    type: z.literal("system.status"),
    occurredAt: z.iso.datetime(),
    data: z.object({ status: z.enum(["available", "unavailable"]) }).strict(),
  })
  .strict();
