import { randomUUID } from "node:crypto";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, publicError } from "../errors/index.js";
import type { Logger } from "../logger/index.js";

export const correlate: RequestHandler = (_req, res, next) => {
  res.locals.requestId = randomUUID();
  res.set("X-Request-ID", res.locals.requestId);
  next();
};

const methods = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

export function logHttp(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const start = performance.now();
    const method = methods.has(req.method) ? req.method : "OTHER";
    const requestId = res.locals.requestId;
    res.once("close", () => {
      const metadata = {
        event: "http.request",
        request_id: requestId,
        method,
        status: res.writableFinished ? res.statusCode : null,
        duration_ms: Math.round(performance.now() - start),
      };
      if (res.statusCode >= 500) logger.error(metadata);
      else logger.info(metadata);
    });
    next();
  };
}

export const parseFailure: ErrorRequestHandler = (error: unknown, _req, _res, next) => {
  const type = error && typeof error === "object" && "type" in error ? error.type : null;
  switch (type) {
    case "entity.parse.failed": return next(new AppError("INVALID_JSON"));
    case "entity.too.large": return next(new AppError("PAYLOAD_TOO_LARGE"));
    case "charset.unsupported":
    case "encoding.unsupported": return next(new AppError("UNSUPPORTED_MEDIA_TYPE"));
    case "request.aborted":
    case "request.size.invalid": return next(new AppError("INVALID_REQUEST"));
    default: return next(error);
  }
};

export const notFound: RequestHandler = (_req, _res, next) => next(new AppError("NOT_FOUND"));

export const handleError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const { code, status, message } = publicError(error);
  res.status(status).json({ error: { code, message, request_id: res.locals.requestId } });
};
