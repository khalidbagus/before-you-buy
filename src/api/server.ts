import fs from "node:fs";
import path from "node:path";
import { RelateDatabaseHandle } from "../graph/database.js";
import { RelateGraphRepository } from "../graph/relate/relate-graph-repository.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

async function startServer(): Promise<void> {
  const config = loadConfig();

  const manifestFile = path.join(config.relateDbPath, "manifest.json");
  if (!fs.existsSync(config.relateDbPath) || !fs.existsSync(manifestFile)) {
    throw new Error(
      `Relate catalog store not found at '${config.relateDbPath}'. Run 'npm run seed:catalog' before starting the API server.`
    );
  }

  const db = RelateDatabaseHandle.open(config.relateDbPath);
  const repo = new RelateGraphRepository(db);

  const stats = await repo.getCatalogStats();
  if ((stats.nodesByLabel.Product ?? 0) === 0) {
    throw new Error(
      `Relate catalog at '${config.relateDbPath}' contains no Product nodes. Run 'npm run seed:catalog' before starting the API server.`
    );
  }

  const webDistDir = process.env.BYB_STATIC_DIR
    ? path.resolve(process.cwd(), process.env.BYB_STATIC_DIR)
    : path.resolve(process.cwd(), "web", "dist");
  const app = buildApp({
    repo,
    priceMaxAgeDays: config.priceMaxAgeDays,
    logLevel: config.logLevel,
    staticDir: fs.existsSync(path.join(webDistDir, "index.html"))
      ? webDistDir
      : undefined,
  });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down HTTP server");
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, "Error during server shutdown");
      process.exit(1);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({
    host: config.host,
    port: config.port,
  });
}

startServer().catch((err) => {
  console.error("Failed to start BeforeYouBuy API server:", err);
  process.exit(1);
});
