import { randomUUID } from "node:crypto";
import type { RequestHandler, ErrorRequestHandler } from "express";
import { AppError } from "../errors/index.js";
import { logger } from "../logger/index.js";
export const requestContext: RequestHandler = (req, res, next) => {
  const requestId = randomUUID();
  res.locals.requestId = requestId;
  res.setHeader("X-Request-ID", requestId);
  const start = performance.now();
  res.once("finish", () =>
    logger.info({
      event: "http.request",
      requestId,
      method: req.method,
      status: res.statusCode,
      durationMs: Math.round(performance.now() - start),
    }),
  );
  next();
};
export const notFound: RequestHandler = (_req, _res, next) =>
  next(new AppError(404, "NOT_FOUND", "The requested resource was not found"));
export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  next,
) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const type =
    typeof error === "object" && error !== null && "type" in error
      ? error.type
      : undefined;
  const known =
    error instanceof AppError
      ? error
      : type === "entity.parse.failed"
        ? new AppError(
            400,
            "INVALID_JSON",
            "Request body contains invalid JSON",
          )
        : type === "entity.too.large"
          ? new AppError(
              413,
              "PAYLOAD_TOO_LARGE",
              "Request body exceeds the size limit",
            )
          : new AppError(
              500,
              "INTERNAL_SERVER_ERROR",
              "An unexpected error occurred",
            );
  if (known.status >= 500)
    logger.error({ event: "http.error", requestId: res.locals.requestId });
  res.status(known.status).json({
    error: {
      code: known.code,
      message: known.message,
      requestId: res.locals.requestId,
    },
  });
};
