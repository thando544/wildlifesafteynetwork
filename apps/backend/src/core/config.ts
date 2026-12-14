import dotenv from "dotenv";
import { z } from "zod";
const port = z.coerce.number().int().min(1).max(65535);
const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: port,
  DB_HOST: z.string().min(1),
  DB_PORT: port.default(5432),
  DB_NAME: z.string().min(1),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_SSL: z.enum(["disable", "verify-full"]).default("disable"),
  WS_ORIGINS: z.string().default(""),
});
export function parseConfig(input: Record<string, string | undefined>) {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new Error(
      `Invalid configuration keys: ${result.error.issues.map((i) => i.path.join(".")).join(", ")}`,
    );
  const e = result.data;
  return {
    nodeEnv: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    wsOrigins: e.WS_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    database: {
      host: e.DB_HOST,
      port: e.DB_PORT,
      database: e.DB_NAME,
      user: e.DB_USER,
      password: e.DB_PASSWORD,
      ssl: e.DB_SSL === "verify-full" ? { rejectUnauthorized: true } : false,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10000,
      idle_in_transaction_session_timeout: 10000,
    },
  };
}
export type Config = ReturnType<typeof parseConfig>;
export function loadConfig() {
  dotenv.config({ quiet: true });
  return parseConfig(process.env);
}
