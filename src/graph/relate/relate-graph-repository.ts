import { BaseGraphRepository } from "../base-graph-repository.js";
import type { RelateDatabaseHandle } from "../database.js";
import type { SeedResult } from "../repository.js";
import { initializeSchema } from "../schema.js";
import { executeCatalogSeed } from "../seed-plan.js";
import type { CatalogSeedData, SchemaInitResult } from "../types/graph.js";

export class RelateGraphRepository extends BaseGraphRepository {
  constructor(private readonly db: RelateDatabaseHandle) {
    super(db);
  }

  initializeSchema(): Promise<SchemaInitResult> {
    return initializeSchema(this.db);
  }

  async seedCatalog(catalog: CatalogSeedData): Promise<SeedResult> {
    const { result: catalogContext, bookmark } = await this.db.runInTransaction(
      (tx) => executeCatalogSeed(tx, catalog)
    );

    await this.db.checkpoint();
    const stats = await this.getCatalogStats(catalogContext);

    return {
      catalogVersion: catalog.catalogVersion,
      bookmark,
      stats,
    };
  }
}
