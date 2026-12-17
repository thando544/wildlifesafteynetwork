import type { RequestHandler } from "express";
import { AppError } from "../../../core/errors/index.js";

export type ReadinessCheck = () => Promise<boolean>;

export function readiness(check?: ReadinessCheck): RequestHandler {
  return async (_req, res) => {
    let ready = false;
    try {
      ready = (await check?.()) === true;
    } catch {
      throw new AppError("SERVICE_UNAVAILABLE");
    }
    if (!ready) throw new AppError("SERVICE_UNAVAILABLE");
    res.json({ data: { status: "ready" } });
  };
}
