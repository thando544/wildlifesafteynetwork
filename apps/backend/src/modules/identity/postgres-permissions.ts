import type { RepositorySql } from "../../infrastructure/database/index.js";
import type { PermissionRepository } from "./index.js";

export function postgresPermissions(sql: RepositorySql): PermissionRepository {
  return {
    async hasPermission(proof, permission) {
      const rows = await sql<{ permitted: boolean }[]>`
        SELECT identity.has_permission(${proof}::bytea, ${permission}::text) AS permitted
      `;
      return rows.length === 1 && rows[0]?.permitted === true;
    },
  };
}
