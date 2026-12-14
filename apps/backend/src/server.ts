import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { createApp } from "./app.js";
import { loadConfig } from "./core/config.js";
import type { Config } from "./core/config.js";
import { logger } from "./core/logger/index.js";
import { createDatabase } from "./infrastructure/database/index.js";
import type { Database } from "./infrastructure/database/index.js";
import { attachWebSocket } from "./realtime/websocket.server.js";
export async function startServer(
  config: Config,
  database: Database = createDatabase(config.database),
) {
  const server = createServer(createApp(database));
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  const realtime = attachWebSocket(server, { origins: config.wsOrigins });
  try {
    await database.health();
    logger.info({
      event: "database.capabilities",
      postgis: await database.capabilities(),
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(config.port, config.host, () => {
        server.off("error", reject);
        resolve();
      });
    });
  } catch (error) {
    try {
      await realtime.close();
    } finally {
      await database.close();
    }
    throw error;
  }
  let shutdownPromise: Promise<void> | undefined;
  const shutdown = () =>
    (shutdownPromise ??= (async () => {
      const deadline = setTimeout(() => {
        logger.error({ event: "shutdown.timeout" });
        process.exit(1);
      }, 15000);
      deadline.unref();
      try {
        const httpClosed = new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        );
        const results = await Promise.allSettled([
          httpClosed,
          realtime.close(),
        ]);
        await database.close();
        if (results.some((result) => result.status === "rejected"))
          throw new Error("Connection shutdown failed");
        logger.info({ event: "server.stopped" });
      } finally {
        clearTimeout(deadline);
      }
    })());
  return { server, realtime, shutdown };
}
async function main() {
  try {
    const runtime = await startServer(loadConfig());
    logger.info({ event: "server.started" });
    const stop = () => {
      void runtime.shutdown().catch(() => {
        logger.error({ event: "shutdown.failed" });
        process.exitCode = 1;
      });
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  } catch {
    logger.error({
      event: "startup.failed",
      message: "Check configuration and database availability",
    });
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  void main();
