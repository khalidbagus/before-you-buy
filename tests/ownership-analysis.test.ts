import { beforeAll, describe, expect, it } from "vitest";
import { DEMO_CATALOG } from "../data/catalog/demo-catalog.js";
import { OwnershipAnalysisService } from "../src/application/ownership-analysis-service.js";
import { ProductComparisonService } from "../src/application/product-comparison-service.js";
import { RelateDatabaseHandle } from "../src/graph/database.js";
import { RelateGraphRepository } from "../src/graph/relate/relate-graph-repository.js";

describe("Graph-Backed Ownership Analysis, Comparison & DB Queue (§19 A, B, H, J)", () => {
  let db: RelateDatabaseHandle;
  let repo: RelateGraphRepository;
  let analysisService: OwnershipAnalysisService;
  let comparisonService: ProductComparisonService;

  beforeAll(async () => {
    db = RelateDatabaseHandle.open(":memory:");
    repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    analysisService = new OwnershipAnalysisService(repo);
    comparisonService = new ProductComparisonService(analysisService);
  });

  it("§19 A: computes graph-backed CloudCam Lite and LocalCam Pro baseline TCO at 12, 36, 60 months", async () => {
    const asOf = "2026-12-05T12:00:00Z";

    const cc12 = await analysisService.analyze({
      productId: "prod-cloudcam-lite",
      horizonMonths: 12,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });
    const cc36 = await analysisService.analyze({
      productId: "prod-cloudcam-lite",
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });
    const cc60 = await analysisService.analyze({
      productId: "prod-cloudcam-lite",
      horizonMonths: 60,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });

    expect(cc12.baseline.status).toBe("complete");
    expect(cc12.baseline.totalMinor).toBe(21400);
    expect(cc36.baseline.totalMinor).toBe(40600);
    expect(cc60.baseline.totalMinor).toBe(59800);

    const lc12 = await analysisService.analyze({
      productId: "prod-localcam-pro",
      horizonMonths: 12,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });
    const lc36 = await analysisService.analyze({
      productId: "prod-localcam-pro",
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });
    const lc60 = await analysisService.analyze({
      productId: "prod-localcam-pro",
      horizonMonths: 60,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });

    expect(lc12.baseline.totalMinor).toBe(12900);
    expect(lc36.baseline.totalMinor).toBe(12900);
    expect(lc60.baseline.totalMinor).toBe(12900);
  });

  it("§19 B: computes CloudCam Lite incremental TCO with setup-demo-home (owned hub; subscription remains payable)", async () => {
    const asOf = "2026-12-05T12:00:00Z";

    const cc12 = await analysisService.analyze({
      productId: "prod-cloudcam-lite",
      setupId: "setup-demo-home",
      horizonMonths: 12,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });
    const cc36 = await analysisService.analyze({
      productId: "prod-cloudcam-lite",
      setupId: "setup-demo-home",
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });
    const cc60 = await analysisService.analyze({
      productId: "prod-cloudcam-lite",
      setupId: "setup-demo-home",
      horizonMonths: 60,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });

    expect(cc12.incremental.totalMinor).toBe(17500);
    expect(cc36.incremental.totalMinor).toBe(36700);
    expect(cc60.incremental.totalMinor).toBe(55900);

    const hubLine = cc36.costBreakdown.find(
      (c) => c.targetId === "prod-proprietary-hub"
    );
    expect(hubLine?.alreadyOwned).toBe(true);
    expect(hubLine?.baselineAmountMinor).toBe(3900);
    expect(hubLine?.incrementalAmountMinor).toBe(0);

    const subLine = cc36.costBreakdown.find(
      (c) => c.targetId === "sub-cloud-basic"
    );
    expect(subLine?.incrementalAmountMinor).toBe(28800);

    // M3 Audit §4.1: Verify complete cost provenance on every resolved breakdown line
    const purchaseLine = cc36.costBreakdown.find(
      (c) => c.targetId === "prod-cloudcam-lite"
    );
    expect(purchaseLine?.provenance).toMatchObject({
      targetKind: "Product",
      targetId: "prod-cloudcam-lite",
      offerId: "offer-ccl-homedirect",
      observationId: "obs-ccl-homedirect",
      dependencyAssertionId: null,
      sourceIds: ["src-demo-catalog-v1"],
      observedAt: "2026-12-05T00:00:00Z",
      currency: "USD",
      dataClassification: "illustrative",
    });
    expect(hubLine?.provenance).toMatchObject({
      targetKind: "Product",
      targetId: "prod-proprietary-hub",
      offerId: "offer-phub-homedirect",
      observationId: "obs-phub-homedirect",
      dependencyAssertionId: "da-ccl-hub",
      sourceIds: ["src-demo-catalog-v1"],
      currency: "USD",
      dataClassification: "illustrative",
    });
    expect(subLine?.provenance).toMatchObject({
      targetKind: "Subscription",
      targetId: "sub-cloud-basic",
      offerId: null,
      observationId: "obs-sub-cloud-basic",
      dependencyAssertionId: "da-ccl-sub",
      sourceIds: ["src-demo-catalog-v1"],
      currency: "USD",
      dataClassification: "illustrative",
    });
  });

  it("§19 B: owned parent does not automatically waive unowned downstream accessory", async () => {
    // Create a setup that owns Matter Bridge, but NOT Power Adapter
    await db.queryAsync(
      `MERGE (u:UserSetup {setupId: 'setup-bridge-only', name: 'Bridge Only', region: 'US', currency: 'USD', createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z'})
       WITH u
       MATCH (b:Product {productId: 'prod-matter-bridge'})
       MERGE (u)-[:OWNS {quantity: 1, verifiedAt: '2026-12-05T00:00:00Z'}]->(b)`
    );

    const res = await analysisService.analyze({
      productId: "prod-mattercam-outdoor",
      setupId: "setup-bridge-only",
      horizonMonths: 36,
      currency: "USD",
      asOf: "2026-12-05T12:00:00Z",
      analysisMode: "illustrative",
    });

    // Baseline: 14900 + 4900 + 1500 = 21300
    expect(res.baseline.totalMinor).toBe(21300);
    // Incremental: Matter Bridge (4900) waived, Power Adapter (1500) still payable -> 14900 + 1500 = 16400
    expect(res.incremental.totalMinor).toBe(16400);
  });

  it("§19 H: compares CloudCam Lite vs LocalCam Pro, handles ties, and excludes incomplete estimates from ranking", async () => {
    const cmp = await comparisonService.compare({
      products: ["prod-cloudcam-lite", "prod-localcam-pro"],
      setupId: "setup-demo-home",
      horizonMonths: 36,
      currency: "USD",
      asOf: "2026-12-05T12:00:00Z",
      analysisMode: "illustrative",
    });

    expect(cmp.analyses[0].asOf).toBe(cmp.asOf);
    expect(cmp.analyses[1].asOf).toBe(cmp.asOf);

    expect(cmp.baselineRanking.unconditionalLowestProductId).toBe(
      "prod-localcam-pro"
    );
    expect(cmp.baselineRanking.ranked[1].deltaFromLowestMinor).toBe(27700);
    expect(cmp.incrementalRanking.ranked[1].deltaFromLowestMinor).toBe(23800);

    // Equal-cost tie test: compare LocalCam Pro against a cloned priced product with identical 12900 cost
    await db.queryAsync(
      `MERGE (p:Product {productId: 'prod-tie-cam', name: 'TieCam', manufacturer: 'Demo', model: 'TC-1', productType: 'camera', category: 'smart_home_security_camera', region: 'US', dataClassification: 'illustrative', catalogCoverage: 'complete_illustrative', createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z'})
       MERGE (m:Merchant {merchantId: 'merch-homedirect-demo'})
       MERGE (src:Source {sourceId: 'src-demo-catalog-v1'})
       MERGE (o:Offer {offerId: 'offer-tie', sellerSku: 'TIE', region: 'US', availability: 'in_stock', condition: 'new', dataClassification: 'illustrative'})
       MERGE (po:PriceObservation {observationId: 'obs-tie', amountMinor: 12900, currency: 'USD', priceType: 'one_time', observedAt: '2026-12-05T00:00:00Z', region: 'US', taxIncluded: false, dataClassification: 'illustrative'})
       MERGE (p)-[:HAS_OFFER]->(o)
       MERGE (o)-[:SOLD_BY]->(m)
       MERGE (o)-[:HAS_PRICE_OBSERVATION]->(po)
       MERGE (po)-[:SUPPORTED_BY]->(src)`
    );

    const tieCmp = await comparisonService.compare({
      products: ["prod-localcam-pro", "prod-tie-cam"],
      horizonMonths: 36,
      currency: "USD",
      asOf: "2026-12-05T12:00:00Z",
      analysisMode: "illustrative",
    });
    expect(tieCmp.baselineRanking.ranked[0].rank).toBe(1);
    expect(tieCmp.baselineRanking.ranked[1].rank).toBe(1);
    expect(tieCmp.baselineRanking.ranked[0].tiedWithProductIds).toEqual([
      "prod-tie-cam",
    ]);
    expect(tieCmp.baselineRanking.unconditionalLowestProductId).toBeNull();

    // Incomplete alternative test: product without offers
    await db.queryAsync(
      `MERGE (p:Product {productId: 'prod-no-price-cam', name: 'UnpricedCam', manufacturer: 'Demo', model: 'UP-1', productType: 'camera', category: 'smart_home_security_camera', region: 'US', dataClassification: 'illustrative', catalogCoverage: 'complete_illustrative', createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z'})`
    );

    const incompleteCmp = await comparisonService.compare({
      products: ["prod-localcam-pro", "prod-no-price-cam"],
      horizonMonths: 36,
      currency: "USD",
      asOf: "2026-12-05T12:00:00Z",
      analysisMode: "illustrative",
    });
    expect(incompleteCmp.baselineRanking.ranked).toHaveLength(1);
    expect(incompleteCmp.baselineRanking.excluded).toHaveLength(1);
    expect(incompleteCmp.baselineRanking.excluded[0].productId).toBe(
      "prod-no-price-cam"
    );
    expect(incompleteCmp.baselineRanking.hasUnresolvedAlternatives).toBe(true);
    expect(incompleteCmp.baselineRanking.unconditionalLowestProductId).toBeNull();
  });

  it("§19 J: database transaction queue supports failure recovery, rollback, isolation, and concurrent reads", async () => {
    const queueDb = RelateDatabaseHandle.open(":memory:");
    const events: string[] = [];

    // 1. Failure followed by successful query
    await expect(queueDb.queryAsync("INVALID CYPHER")).rejects.toThrow();
    const okRes = await queueDb.queryAsync("RETURN 42 AS answer");
    expect(okRes.single().answer).toBe(42);

    // 2. Rollback leaves no state
    await expect(
      queueDb.runInTransaction(async (tx) => {
        await tx.queryAsync("CREATE (:TempNode {id: 'rolled-back'})");
        throw new Error("Simulated write failure");
      })
    ).rejects.toThrow("Simulated write failure");
    const afterRollback = await queueDb.queryAsync(
      "MATCH (n:TempNode {id: 'rolled-back'}) RETURN n"
    );
    expect(afterRollback.rows).toHaveLength(0);

    // 3. No unrelated query interleaving during active transaction
    const txPromise = queueDb.runInTransaction(async (tx) => {
      events.push("tx-start");
      await tx.queryAsync("CREATE (:TempNode {id: 'committed-1'})");
      await new Promise((resolve) => setTimeout(resolve, 20));
      await tx.queryAsync("CREATE (:TempNode {id: 'committed-2'})");
      events.push("tx-end");
      return "done";
    });
    const concurrentRead = queueDb
      .queryAsync("MATCH (n:TempNode) RETURN count(n) AS c")
      .then((res) => {
        events.push("read-after-tx");
        return Number(res.single().c);
      });

    const [txOut, countAfterTx] = await Promise.all([txPromise, concurrentRead]);
    expect(txOut.result).toBe("done");
    expect(countAfterTx).toBe(2);
    expect(events).toEqual(["tx-start", "tx-end", "read-after-tx"]);

    // 4. Concurrent read requests resolve cleanly
    const reads = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        repo.getProduct(idx % 2 === 0 ? "prod-cloudcam-lite" : "prod-localcam-pro")
      )
    );
    expect(reads.every((r) => r !== null)).toBe(true);
  });

  it("enforces explicit asOf determinism and verified-mode observation freshness cutoff", async () => {
    const illustrative = await analysisService.analyze({
      productId: "prod-cloudcam-lite",
      horizonMonths: 36,
      currency: "USD",
      asOf: "2026-12-05T12:00:00Z",
      analysisMode: "illustrative",
    });
    expect(illustrative.asOf).toBe("2026-12-05T12:00:00Z");
    expect(illustrative.baseline.status).toBe("complete");
    expect(illustrative.baseline.totalMinor).toBe(40600);

    // Verified mode excludes illustrative observations and enforces priceMaxAgeDays freshness
    const verifiedExcluded = await analysisService.analyze({
      productId: "prod-cloudcam-lite",
      horizonMonths: 36,
      currency: "USD",
      asOf: "2026-12-05T12:00:00Z",
      analysisMode: "verified",
    });
    expect(verifiedExcluded.baseline.status).toBe("incomplete");
    expect(verifiedExcluded.baseline.totalMinor).toBeNull();
  });
});
