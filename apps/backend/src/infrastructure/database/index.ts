import postgres from "postgres";
import type { Config } from "../../core/config/index.js";
import { parseDatabaseConfig } from "./config.js";
import { readinessCheck } from "./health.js";
import { transactions } from "./transaction.js";

export type { RepositorySql } from "./transaction.js";

export function createDatabase(
  env: NodeJS.ProcessEnv,
  mode: Config["mode"],
  connect: (options: postgres.Options<{}>) => postgres.Sql = postgres,
) {
  const config = parseDatabaseConfig(env, mode);
  if (!config) return undefined;

  let pool: postgres.Sql;
  try {
    pool = connect({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      require_auth: "scram-sha-256",
      ssl: config.tls === "verify-full" ? { rejectUnauthorized: true } : false,
      min: 0,
      max: config.max,
      max_pipeline: 1,
      connect_timeout: config.acquireMs / 1000,
      queue_timeout: config.acquireMs / 1000,
      query_timeout: config.queryMs / 1000,
      cancel_timeout: 1,
      idle_timeout: config.idleMs / 1000,
      fetch_types: false,
      debug: false,
      onnotice: false,
      connection: {
        application_name: "wsn-api",
        search_path: "pg_catalog, pg_temp",
        statement_timeout: config.queryMs,
        idle_in_transaction_session_timeout: config.queryMs,
        default_transaction_read_only: true,
      },
    });
  } catch {
    throw new Error("Database initialization failed");
  }

  let stopping = false;
  let shutdown: Promise<void> | undefined;
  const closing = () => stopping;
  return {
    checkReadiness: readinessCheck(pool, config, closing),
    transaction: transactions(pool, config, closing),
    beginShutdown() { stopping = true; },
    close() {
      stopping = true;
      return shutdown ??= pool.end({ timeout: 3 });
    },
  };
}
