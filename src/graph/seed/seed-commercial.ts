import { COMMERCIAL_CATALOG } from "../../../data/catalog/commercial/commercial-catalog.js";
import { RelateDatabaseHandle } from "../database.js";
import { RelateGraphRepository } from "../relate/relate-graph-repository.js";
import { resolveCatalogDbPath } from "./catalog.js";

async function main(): Promise<void> {
  const dbPath = resolveCatalogDbPath(process.argv[2]);
  const db = RelateDatabaseHandle.open(dbPath);
  const repo = new RelateGraphRepository(db);

  const schema = await repo.initializeSchema();
  const seeded = await repo.seedCatalog(COMMERCIAL_CATALOG);

  console.log(
    JSON.stringify(
      {
        step: "seed:commercial",
        status: "ok",
        dbPath,
        pid: process.pid,
        catalogVersion: seeded.catalogVersion,
        schemaVersion: schema.schemaVersion,
        bookmark: seeded.bookmark,
        constraintsExecuted: schema.constraintsExecuted,
        activeConstraintsCount: schema.activeConstraints.length,
        stats: seeded.stats,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("Commercial catalog seed failed:", err);
  process.exitCode = 1;
});
