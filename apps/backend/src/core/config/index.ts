import dotenv from "dotenv";
import { z } from "zod";

const environment = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.string().regex(/^[1-9]\d{0,4}$/).transform(Number).pipe(z.int().max(65535)).optional(),
});

export function parseConfig(input: NodeJS.ProcessEnv) {
  const result = environment.safeParse(input);
  if (!result.success) throw new Error("Invalid NODE_ENV or PORT");

  const { NODE_ENV: mode, PORT: port } = result.data;
  if (mode === "production" && port === undefined) {
    throw new Error("PORT is required in production");
  }
  return {
    mode,
    host: mode === "production" ? "0.0.0.0" : "127.0.0.1",
    port: port ?? 3000,
  } as const;
}

export type Config = ReturnType<typeof parseConfig>;

export function loadConfig(): Config {
  const local: Record<string, string> = {};
  if (process.env.NODE_ENV === undefined || process.env.NODE_ENV === "development") {
    const { error } = dotenv.config({ processEnv: local, quiet: true });
    if (error && (error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Cannot load HTTP settings");
  }
  return parseConfig({
    NODE_ENV: process.env.NODE_ENV ?? local.NODE_ENV,
    PORT: process.env.PORT ?? local.PORT,
  });
}
