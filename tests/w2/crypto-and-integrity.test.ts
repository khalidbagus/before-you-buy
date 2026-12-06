import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { COMMERCIAL_CATALOG } from "../../data/catalog/commercial/commercial-catalog.js";
import { DEMO_CATALOG } from "../../data/catalog/demo-catalog.js";
import { RelateDatabaseHandle } from "../../src/graph/database.js";
import { RelateGraphRepository } from "../../src/graph/relate/relate-graph-repository.js";
import { verifyCanonicalGraphIntegrity } from "../../src/graph/seed-plan.js";
import { generateSecureToken, sha256HexSync } from "../../src/shared/crypto.js";

describe("M8-W2 Portable Crypto & Comprehensive Graph Integrity", () => {
  it("sha256HexSync matches Node node:crypto createHash('sha256') identically", () => {
    const samples = [
      "",
      "hello world",
      JSON.stringify({ productIds: ["prod-cloudcam-lite"], horizonMonths: 36 }),
      "unicode: café 🚀 2026",
    ];
    for (const s of samples) {
      const expected = createHash("sha256").update(s).digest("hex");
      expect(sha256HexSync(s)).toBe(expected);
    }
  });

  it("generateSecureToken produces unique base64url tokens with 24-byte entropy", () => {
    const t1 = generateSecureToken(24);
    const t2 = generateSecureToken(24);
    expect(t1).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(t2).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(t1).not.toBe(t2);
  });

  it("verifyCanonicalGraphIntegrity detects altered properties, swapped endpoints, altered evidence, and extra edges despite identical counts", async () => {
    const catalogs = [DEMO_CATALOG, COMMERCIAL_CATALOG];

    // 1. Correct graph passes
    const db = RelateDatabaseHandle.open(":memory:");
    const repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    await repo.seedCatalog(COMMERCIAL_CATALOG);

    const validRes = await verifyCanonicalGraphIntegrity(repo, catalogs);
    expect(validRes.valid).toBe(true);
    expect(validRes.failures).toEqual([]);

    // 2. Altered node property with unchanged node count (change PriceObservation amountMinor)
    await db.queryAsync(
      `MATCH (po:PriceObservation {observationId: 'obs-ccl-homedirect'})
       SET po.amountMinor = 999999`
    );
    const propTamper = await verifyCanonicalGraphIntegrity(repo, catalogs);
    expect(propTamper.valid).toBe(false);
    expect(propTamper.failures.some((f) => f.includes("obs-ccl-homedirect"))).toBe(true);
    // Restore
    await db.queryAsync(
      `MATCH (po:PriceObservation {observationId: 'obs-ccl-homedirect'})
       SET po.amountMinor = 7900`
    );

    // 3. Swapped relationship endpoint with unchanged relationship count
    await db.queryAsync(
      `MATCH (a:Product {productId: 'prod-mattercam-outdoor'})-[r:REQUIRES]->(b:Product {productId: 'prod-matter-bridge'}),
             (c:Product {productId: 'prod-localcam-pro'})
       WITH r, b, c, properties(r) AS props
       DELETE r
       CREATE (c)-[r2:REQUIRES]->(b)
       SET r2 = props`
    );
    const edgeTamper = await verifyCanonicalGraphIntegrity(repo, catalogs);
    expect(edgeTamper.valid).toBe(false);
    expect(edgeTamper.failures.some((f) => f.includes("REQUIRES"))).toBe(true);

    // Restore
    await db.queryAsync(
      `MATCH (c:Product {productId: 'prod-localcam-pro'})-[r:REQUIRES]->(b:Product {productId: 'prod-matter-bridge'}),
             (a:Product {productId: 'prod-mattercam-outdoor'})
       WITH r, a, b, properties(r) AS props
       DELETE r
       CREATE (a)-[r2:REQUIRES]->(b)
       SET r2 = props`
    );

    // 4. Unexpected extra relationship
    await db.queryAsync(
      `MATCH (a:Product {productId: 'prod-localcam-pro'}), (b:Product {productId: 'prod-power-adapter'})
       CREATE (a)-[:OPTIONAL_ADDON {dependencyId: 'extra-tamper', catalogContext: 'illustrative'}]->(b)`
    );
    const extraEdge = await verifyCanonicalGraphIntegrity(repo, catalogs);
    expect(extraEdge.valid).toBe(false);
    expect(extraEdge.failures.some((f) => f.includes("Unexpected relationship"))).toBe(true);

    // Restore extra relationship
    await db.queryAsync(
      `MATCH (:Product {productId: 'prod-localcam-pro'})-[r:OPTIONAL_ADDON {dependencyId: 'extra-tamper'}]->(:Product {productId: 'prod-power-adapter'})
       DELETE r`
    );

    // 5. Altered relevant relationship property (REQUIRES.mandatory)
    await db.queryAsync(
      `MATCH (:Product {productId: 'prod-mattercam-outdoor'})-[r:REQUIRES]->(:Product {productId: 'prod-matter-bridge'})
       SET r.mandatory = false`
    );
    const propEdgeTamper = await verifyCanonicalGraphIntegrity(repo, catalogs);
    expect(propEdgeTamper.valid).toBe(false);
    expect(propEdgeTamper.failures.some((f) => f.includes("mandatory"))).toBe(true);
    await db.queryAsync(
      `MATCH (:Product {productId: 'prod-mattercam-outdoor'})-[r:REQUIRES]->(:Product {productId: 'prod-matter-bridge'})
       SET r.mandatory = true`
    );

    // 6. Altered SUPPORTED_BY evidence target
    await db.queryAsync(
      `MATCH (po:PriceObservation {observationId: 'obs-ccl-homedirect'})-[r:SUPPORTED_BY]->(s:Source),
             (other:Source)
       WHERE other.sourceId <> s.sourceId
       WITH r, po, other LIMIT 1
       DELETE r
       CREATE (po)-[:SUPPORTED_BY]->(other)`
    );
    const evidenceTamper = await verifyCanonicalGraphIntegrity(repo, catalogs);
    expect(evidenceTamper.valid).toBe(false);
    expect(evidenceTamper.failures.some((f) => f.includes("SUPPORTED_BY"))).toBe(true);
  });

  it("rejects invalid READY metadata and catalog fingerprint mismatch", async () => {
    const db = RelateDatabaseHandle.open(":memory:");
    const repo = new RelateGraphRepository(db);
    const catalogs = [DEMO_CATALOG, COMMERCIAL_CATALOG];
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    await repo.seedCatalog(COMMERCIAL_CATALOG);

    // Seed _InitMeta with mismatched fingerprint -> verifyCanonicalGraphIntegrity rejects it
    await db.queryAsync(
      `MERGE (m:_InitMeta {id: 'catalog'})
       SET m.status = 'READY',
           m.catalogFingerprint = '0000000000000000',
           m.schemaVersion = '2.3.1'`
    );
    const mismatchRes = await verifyCanonicalGraphIntegrity(repo, catalogs);
    expect(mismatchRes.valid).toBe(false);
    expect(mismatchRes.failures.some((f) => f.includes("fingerprint mismatch"))).toBe(true);

    // Non-READY _InitMeta status -> rejected
    await db.queryAsync(
      `MATCH (m:_InitMeta {id: 'catalog'})
       SET m.status = 'FAILED'`
    );
    const statusRes = await verifyCanonicalGraphIntegrity(repo, catalogs);
    expect(statusRes.valid).toBe(false);
    expect(statusRes.failures.some((f) => f.includes("Invalid _InitMeta status"))).toBe(true);
  });

  it("verifies nonempty getCostItemPrices() on canonical CostItem fixture", async () => {
    const db = RelateDatabaseHandle.open(":memory:");
    const repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);

    const batteryCost = DEMO_CATALOG.costItems[0];
    expect(batteryCost).toBeDefined();
    const prices = await repo.getCostItemPrices(batteryCost.costItemId);
    expect(prices.length).toBeGreaterThanOrEqual(1);
    expect(Number.isSafeInteger(prices[0].observation.amountMinor)).toBe(true);
  });
});
