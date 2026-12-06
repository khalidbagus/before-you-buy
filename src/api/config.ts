import path from "node:path";
import { z } from "zod";

const envConfigSchema = z.object({
  HOST: z.string().trim().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  RELATE_DB_PATH: z.string().trim().min(1).default(".relate-db/catalog"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  PRICE_MAX_AGE_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
});

export interface AppConfig {
  host: string;
  port: number;
  relateDbPath: string;
  nodeEnv: "development" | "test" | "production";
  logLevel: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  priceMaxAgeDays: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envConfigSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join(".") || "env"}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid application configuration: ${details}`);
  }

  return {
    host: parsed.data.HOST,
    port: parsed.data.PORT,
    relateDbPath: path.resolve(process.cwd(), parsed.data.RELATE_DB_PATH),
    nodeEnv: parsed.data.NODE_ENV,
    logLevel: parsed.data.LOG_LEVEL,
    priceMaxAgeDays: parsed.data.PRICE_MAX_AGE_DAYS,
  };
}
