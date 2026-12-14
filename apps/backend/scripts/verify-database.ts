import { loadConfig } from "../src/core/config.js";
import { createDatabase } from "../src/infrastructure/database/index.js";
const db = createDatabase(loadConfig().database);
try {
  await db.health();
  const postgis = await db.capabilities();
  const tables = await db.pool.query<{ schema: string; name: string }>(
    `SELECT schemaname AS schema, tablename AS name FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1, 2`,
  );
  console.log(
    JSON.stringify({
      connected: true,
      postgis,
      tables: tables.rows,
      migrationStatus:
        "No repository migration ledger configured; table existence alone does not prove migration application",
    }),
  );
} catch (error) {
  const codes = new Set<string>();
  function collect(value: unknown) {
    if (typeof value !== "object" || value === null) return;
    if (
      "code" in value &&
      typeof value.code === "string" &&
      /^[A-Z0-9_]{2,40}$/.test(value.code)
    )
      codes.add(value.code);
    if (value instanceof AggregateError)
      for (const nested of value.errors) collect(nested);
  }
  collect(error);
  console.error(JSON.stringify({ connected: false, codes: [...codes] }));
  process.exitCode = 1;
} finally {
  await db.close();
}
