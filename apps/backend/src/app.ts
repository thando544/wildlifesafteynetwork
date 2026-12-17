import express from "express";
import helmet from "helmet";
import { createV1Router } from "./api/v1/index.js";
import type { ReadinessCheck } from "./api/v1/health/index.js";
import { createLogger, type Logger } from "./core/logger/index.js";
import { correlate, handleError, logHttp, notFound, parseFailure } from "./core/middleware/http.js";

export interface AppDependencies {
  logger?: Logger;
  checkReadiness?: ReadinessCheck;
}

export function createApp({ logger = createLogger(), checkReadiness }: AppDependencies = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.disable("trust proxy");
  app.disable("etag");

  app.use(correlate);
  app.use(logHttp(logger));
  app.use(helmet());
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({
    limit: 1024 * 1024,
    inflate: false,
    strict: true,
    type: ["application/json", "application/*+json"],
  }));
  app.use(parseFailure);
  app.get("/health/live", (_req, res) => {
    res.json({ data: { status: "ok" } });
  });
  app.use("/api/v1", createV1Router(checkReadiness));
  app.use(notFound);
  app.use(handleError);
  return app;
}
