import { once } from "node:events";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { createApp } from "./app.js";
import { loadConfig } from "./core/config/index.js";
import { createLogger } from "./core/logger/index.js";
import { createDatabase } from "./infrastructure/database/index.js";
async function drain(server) {
    const deadline = setTimeout(() => server.closeAllConnections(), 10_000);
    deadline.unref();
    try {
        await new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
        });
    }
    finally {
        clearTimeout(deadline);
    }
}
export async function startServer(config, { beginShutdown, closeResources, ...dependencies } = {}) {
    let closing;
    let server;
    try {
        server = createServer({
            headersTimeout: 10_000,
            requestTimeout: 15_000,
            keepAliveTimeout: 5_000,
        }, createApp({
            ...dependencies,
            checkReadiness: async () => {
                if (closing)
                    return false;
                const ready = await dependencies.checkReadiness?.();
                return !closing && ready === true;
            },
        }));
        server.listen(config.port, config.host);
        await once(server, "listening");
    }
    catch {
        await closeResources?.();
        throw new Error("HTTP startup failed");
    }
    return {
        server,
        shutdown() {
            if (!closing) {
                closing = drain(server).finally(() => closeResources?.());
                beginShutdown?.();
            }
            return closing;
        },
    };
}
export function startBackend(config, env, logger, initialize = createDatabase) {
    let database;
    try {
        database = initialize(env, config.mode);
    }
    catch {
        // Liveness is independent of configuration or driver failure.
        logger.error({ event: "database.initialization_failed" });
    }
    if (!database)
        return startServer(config, { logger });
    return startServer(config, {
        logger,
        checkReadiness: database.checkReadiness,
        beginShutdown: database.beginShutdown,
        closeResources: database.close,
    });
}
async function main() {
    const logger = createLogger();
    try {
        const config = loadConfig();
        const runtime = await startBackend(config, process.env, logger);
        logger.info({ event: "server.started", port: config.port });
        let stopping = false;
        const stop = async () => {
            if (stopping)
                return;
            stopping = true;
            const deadline = setTimeout(() => {
                logger.error({ event: "shutdown.timeout" });
                process.exit(1);
            }, 15_000);
            try {
                await runtime.shutdown();
                logger.info({ event: "server.stopped" });
            }
            catch {
                logger.error({ event: "shutdown.failed" });
                process.exitCode = 1;
            }
            finally {
                clearTimeout(deadline);
            }
        };
        process.on("SIGTERM", stop);
        process.on("SIGINT", stop);
        runtime.server.on("error", () => {
            logger.error({ event: "server.failed" });
            process.exitCode = 1;
            void stop();
        });
    }
    catch {
        logger.error({ event: "startup.failed" });
        process.exitCode = 1;
    }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
    void main();
