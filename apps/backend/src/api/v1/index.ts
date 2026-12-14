import { Router } from "express";
import type { Database } from "../../infrastructure/database/index.js";
import { AppError } from "../../core/errors/index.js";
export function createV1Router(database: Pick<Database, "health">) {
  const router = Router();
  router.get("/", (_req, res) =>
    res.json({
      data: {
        name: "Wildlife Safety Network API",
        version: "v1",
        status: "available",
        endpoints: { health: "/api/v1/health" },
      },
    }),
  );
  router.get("/health", async (_req, res) => {
    try {
      await database.health();
      res.json({ data: { status: "ok", database: { status: "connected" } } });
    } catch {
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Service is temporarily unavailable",
      );
    }
  });
  return router;
}
