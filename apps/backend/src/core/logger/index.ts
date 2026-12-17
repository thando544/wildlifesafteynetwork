import { pino, type DestinationStream } from "pino";

export function createLogger(destination: DestinationStream = process.stdout) {
  return pino({
    base: { service: "wsn-api" },
    redact: {
      paths: [
        "req", "res", "err", "error", "headers", "body", "query", "url", "path",
        "authorization", "cookie", "password", "token", "latitude", "longitude",
        "database", "connectionString", "WSN_DB_PASSWORD", "WSN_TEST_DATABASE_URL",
      ],
      remove: true,
    },
  }, destination);
}

export type Logger = Pick<ReturnType<typeof createLogger>, "info" | "error">;
