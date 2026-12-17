import { AsyncLocalStorage } from "node:async_hooks";
import type postgres from "postgres";
import type { DatabaseConfig } from "./config.js";
import { probe } from "./health.js";

type BindValue = string | number | boolean | bigint | Date | Uint8Array | null;

/** The only SQL capability passed to repositories: a scoped, parameterized tag. */
export type RepositorySql = <Rows extends object[]>(
  template: TemplateStringsArray, ...values: BindValue[]
) => Promise<Rows>;

const active = new AsyncLocalStorage<boolean>();

export function transactions(pool: postgres.Sql, config: DatabaseConfig, closing: () => boolean) {
  return async function transaction<T>(work: (sql: RepositorySql) => Promise<T>): Promise<T> {
    if (closing()) throw new Error("Database is closing");
    if (active.getStore()) throw new Error("Nested transactions are not supported");

    // Postgres.js leases one connection, commits on return, rolls back on throw
    // and releases the lease in finally. Never hand the lease to the caller.
    let original: { error: unknown } | undefined;
    try {
      const result = await pool.begin("read only", async connection => {
        if (closing() || !await probe(connection, config) || closing()) {
          throw new Error("Runtime database access unavailable");
        }
        let open = true;
        const sql: RepositorySql = async <Rows extends object[]>(
          template: TemplateStringsArray, ...values: BindValue[]
        ) => {
          if (!open || closing()) throw new Error("Database scope closed");
          return await connection<Rows>(template, ...values);
        };
        try {
          return { value: await active.run(true, work, sql) };
        } catch (error) {
          original = { error };
          throw error;
        } finally {
          open = false;
        }
      });
      return result.value;
    } catch (error) {
      // A rollback/transport failure must not replace the callback's failure.
      throw original ? original.error : error;
    }
  };
}
