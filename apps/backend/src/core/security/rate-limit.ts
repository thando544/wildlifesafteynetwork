import type { RequestHandler } from "express";
import { AppError } from "../errors/index.js";

type Admission = { allowed: true } | { allowed: false; retryAfterSeconds: number };


export function rateLimit(consume: (peer: string) => Promise<Admission>): RequestHandler {
  return async (req, res, next) => {
    const peer = req.ip;
    if (!peer) throw new AppError("SERVICE_UNAVAILABLE");
    let decision: Admission;
    try {
      decision = await consume(peer);
    } catch {
      throw new AppError("SERVICE_UNAVAILABLE");
    }
    if (decision?.allowed === true) return next();
    if (decision?.allowed !== false || !Number.isSafeInteger(decision.retryAfterSeconds)
        || decision.retryAfterSeconds < 1) {
      throw new AppError("SERVICE_UNAVAILABLE");
    }
    res.set("Retry-After", String(decision.retryAfterSeconds));
    throw new AppError("RATE_LIMITED");
  };
}
