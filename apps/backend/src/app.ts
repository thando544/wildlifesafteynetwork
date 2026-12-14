import express from "express";
import type { Database } from "./infrastructure/database/index.js";
import { createV1Router } from "./api/v1/index.js";
import {
  requestContext,
  notFound,
  errorHandler,
} from "./core/middleware/http.js";
export function createApp(database: Pick<Database, "health">) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use(requestContext);
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "1mb" }));
  app.get("/health/live", (_req, res) => res.json({ data: { status: "ok" } }));
  app.use("/api/v1", createV1Router(database));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
