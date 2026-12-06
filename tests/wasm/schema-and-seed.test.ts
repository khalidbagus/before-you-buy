import { describe, expect, it } from "vitest";
import { COMMERCIAL_CATALOG } from "../../data/catalog/commercial/commercial-catalog.js";
import { DEMO_CATALOG } from "../../data/catalog/demo-catalog.js";
import { RelateDatabaseHandle } from "../../src/graph/database.js";
import { RelateGraphRepository } from "../../src/graph/relate/relate-graph-repository.js";
import {
  initializeSchema,
  SCHEMA_CONSTRAINTS,
  SCHEMA_VERSION,
} from "../../src/graph/schema.js";
import {
  buildVersionedStoreName,
  computeCatalogFingerprint,
  verifyCanonicalGraphIntegrity,
} from "../../src/graph/seed-plan.js";
import { validateOpfsStoreName } from "../../src/graph/wasm/wasm-database-handle.js";

describe("M8-W1 Schema v2.3.1, FeatureAssertion Uniqueness & Seed Plan", () => {
  it("enforces 15 uniqueness constraints including FeatureAssertion.assertionId in native Relate", async () => {
    expect(SCHEMA_VERSION).toBe("2.3.1");
    expect(SCHEMA_CONSTRAINTS).toHaveLength(15);
    expect(
      SCHEMA_CONSTRAINTS.some(
        (c) =>
          c.name === "feature_assertion_assertion_id_unique" &&
          c.label === "FeatureAssertion" &&
          c.property === "assertionId"
      )
    ).toBe(true);

    const db = RelateDatabaseHandle.open(":memory:");
    const res1 = await initializeSchema(db);
    const res2 = await initializeSchema(db);
    expect(res1.activeConstraints).toHaveLength(15);
    expect(res2.activeConstraints).toHaveLength(15);

    await db.queryAsync(
      `CREATE (fa:FeatureAssertion {assertionId: 'fa-unique-test', featureCode: 'probe'})`
    );
    await expect(
      db.queryAsync(
        `CREATE (fa:FeatureAssertion {assertionId: 'fa-unique-test', featureCode: 'probe2'})`
      )
    ).rejects.toThrow(/ConstraintValidationFailed|uniqueness/i);
  });

  it("computes deterministic catalog fingerprints and valid OPFS store names", () => {
    const fp1 = computeCatalogFingerprint([DEMO_CATALOG, COMMERCIAL_CATALOG]);
    const fp2 = computeCatalogFingerprint([DEMO_CATALOG, COMMERCIAL_CATALOG]);
    expect(fp1).toBe(fp2);
    expect(fp1).toMatch(/^[0-9a-f]{16}$/);

    const storeName = buildVersionedStoreName(SCHEMA_VERSION, fp1);
    expect(storeName).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(validateOpfsStoreName(storeName)).toBe(storeName);
    expect(() => validateOpfsStoreName("invalid/name")).toThrow();
  });

  it("seeds both catalogs on native Relate and passes verifyCanonicalGraphIntegrity", async () => {
    const db = RelateDatabaseHandle.open(":memory:");
    const repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    const illSeed = await repo.seedCatalog(DEMO_CATALOG);
    const commSeed = await repo.seedCatalog(COMMERCIAL_CATALOG);

    expect(illSeed.stats.totalNodes).toBe(109);
    expect(illSeed.stats.totalRelationships).toBe(218);
    expect(commSeed.stats.totalNodes).toBe(65);
    expect(commSeed.stats.totalRelationships).toBe(119);

    const integrity = await verifyCanonicalGraphIntegrity(repo, [
      DEMO_CATALOG,
      COMMERCIAL_CATALOG,
    ]);
    expect(integrity.valid).toBe(true);
    expect(integrity.failures).toEqual([]);
  });
});
