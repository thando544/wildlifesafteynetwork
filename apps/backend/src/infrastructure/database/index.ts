import { Pool } from "pg";
import type { PoolClient } from "pg";
import type { Config } from "../../core/config.js";
import { logger } from "../../core/logger/index.js";
export function createDatabase(config: Config["database"]) {
  const pool = new Pool(config);
  pool.on("error", () => logger.error({ event: "database.pool_error" }));
  return {
    pool,
    async health() {
      await pool.query("SELECT 1");
    },
    async capabilities() {
      const result = await pool.query<{
        available: boolean;
        installed: boolean;
      }>(`SELECT
    EXISTS(SELECT 1 FROM pg_available_extensions WHERE name = 'postgis') AS available,
    EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'postgis') AS installed`);
      return result.rows[0]!;
    },
    transaction: <T>(operation: (client: PoolClient) => Promise<T>) =>
      transaction(pool, operation),
    close: () => pool.end(),
  };
}
export async function transaction<T>(
  pool: Pick<Pool, "connect">,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}
export type Database = ReturnType<typeof createDatabase>;
