import { Router } from "express";
import { readiness, type ReadinessCheck } from "./health/index.js";

export function createV1Router(check?: ReadinessCheck) {
  const router = Router();
  router.get("/", (_req, res) => {
    res.json({ data: { name: "Wildlife Safety Network API", version: "v1" } });
  });
  router.get("/health", readiness(check));
  return router;
}
