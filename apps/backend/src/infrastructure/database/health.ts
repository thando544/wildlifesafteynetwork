import type postgres from "postgres";
import type { DatabaseConfig } from "./config.js";

// Check the actual session, not just the configured login name. No WSN table is read.
// Use the same check on the leased transaction connection before repository work.
export async function probe(sql: postgres.ISql, config: DatabaseConfig, signal?: AbortSignal) {
  const result = await sql<{ ok: number }[]>`
    SELECT 1 AS ok
    FROM pg_catalog.pg_roles AS runtime
    JOIN pg_catalog.pg_database AS db ON db.datname = pg_catalog.current_database()
    WHERE CURRENT_USER = SESSION_USER AND runtime.rolname = CURRENT_USER
      AND runtime.rolname = ${config.user} AND db.datname = ${config.database}
      AND runtime.rolcanlogin AND NOT runtime.rolsuper AND NOT runtime.rolbypassrls
      AND NOT runtime.rolcreatedb AND NOT runtime.rolcreaterole AND NOT runtime.rolreplication
      AND db.datdba <> runtime.oid
      AND NOT pg_catalog.has_database_privilege(runtime.oid, db.oid, 'CREATE')
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_auth_members WHERE member = runtime.oid
      )
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_namespace AS ns
        WHERE ns.nspname IN ('identity', 'ref', 'reporting', 'sensitive', 'alerting', 'audit', 'api')
          AND (pg_catalog.has_schema_privilege(runtime.oid, ns.oid, 'CREATE')
            OR (ns.nspname <> 'api' AND pg_catalog.has_schema_privilege(runtime.oid, ns.oid, 'USAGE'))
            OR EXISTS (
              SELECT 1 FROM pg_catalog.pg_class AS relation
              WHERE relation.relnamespace = ns.oid AND relation.relkind IN ('r', 'p', 'f')
                AND (pg_catalog.has_table_privilege(runtime.oid, relation.oid,
                       'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
                  OR pg_catalog.has_any_column_privilege(runtime.oid, relation.oid,
                       'SELECT, INSERT, UPDATE, REFERENCES'))
            ))
      )
  `.signal(signal);
  return result.length === 1 && result[0]?.ok === 1;
}

// Coalesce concurrent probes. Keep the response deadline independent of driver
// cancellation latency and never cache a successful result between requests.
export function readinessCheck(pool: postgres.Sql, config: DatabaseConfig, closing: () => boolean) {
  let pending: Promise<boolean> | undefined;
  const timeoutMs = Math.min(3_000, config.acquireMs + config.queryMs);
  return async () => {
    if (closing()) return false;
    if (!pending) {
      const controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(), timeoutMs);
      const timedOut = new Promise<false>(resolve => {
        controller.signal.addEventListener("abort", () => resolve(false), { once: true });
      });
      pending = Promise.race([probe(pool, config, controller.signal), timedOut])
        .catch(() => false)
        .finally(() => {
          clearTimeout(deadline);
          pending = undefined;
        });
    }
    return (await pending) && !closing();
  };
}
