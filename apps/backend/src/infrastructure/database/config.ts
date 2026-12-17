import { z } from "zod";
import type { Config } from "../../core/config/index.js";

const positive = (maximum: number) => z.string().regex(/^[1-9]\d{0,6}$/)
  .transform(Number).pipe(z.int().max(maximum));

const settings = z.object({
  WSN_DB_HOST: z.union([z.hostname(), z.ipv4(), z.ipv6()]),
  WSN_DB_PORT: positive(65535),
  WSN_DB_NAME: z.string().regex(/^[a-z][a-z0-9_]{0,62}$/),
  WSN_DB_USER: z.literal("wsn_app"),
  WSN_DB_PASSWORD: z.string().refine(value => value.trim().length > 0 && !value.includes("\0")),
  WSN_DB_POOL_MAX: positive(32).default(5),
  WSN_DB_ACQUIRE_TIMEOUT_MS: positive(30_000).default(2_000),
  WSN_DB_QUERY_TIMEOUT_MS: positive(60_000).default(3_000),
  WSN_DB_IDLE_TIMEOUT_MS: positive(600_000).default(30_000),
  WSN_DB_TLS: z.enum(["verify-full", "disable"]).default("verify-full"),
});

export function parseDatabaseConfig(env: NodeJS.ProcessEnv, mode: Config["mode"]) {
  // An operator must verify the role and supply a fresh credential before opting in.
  if (env.WSN_DB_RUNTIME_APPROVED !== "true") return undefined;
  const parsed = settings.safeParse(env);
  if (!parsed.success) throw new Error("Invalid database configuration");
  const value = parsed.data;
  if (value.WSN_DB_TLS === "disable" && (mode === "production"
      || !["127.0.0.1", "::1", "localhost"].includes(value.WSN_DB_HOST))) {
    throw new Error("Database TLS verification required");
  }
  const password = value.WSN_DB_PASSWORD;
  return {
    host: value.WSN_DB_HOST,
    port: value.WSN_DB_PORT,
    database: value.WSN_DB_NAME,
    user: value.WSN_DB_USER,
    password: () => password,
    max: value.WSN_DB_POOL_MAX,
    acquireMs: value.WSN_DB_ACQUIRE_TIMEOUT_MS,
    queryMs: value.WSN_DB_QUERY_TIMEOUT_MS,
    idleMs: value.WSN_DB_IDLE_TIMEOUT_MS,
    tls: value.WSN_DB_TLS,
  } as const;
}

export type DatabaseConfig = NonNullable<ReturnType<typeof parseDatabaseConfig>>;
