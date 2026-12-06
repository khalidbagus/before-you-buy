import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { COMMERCIAL_CATALOG } from "../../data/catalog/commercial/commercial-catalog.js";
import { DEMO_CATALOG } from "../../data/catalog/demo-catalog.js";
import { RelateDatabaseHandle } from "../../src/graph/database.js";
import { RelateGraphRepository } from "../../src/graph/relate/relate-graph-repository.js";

const w1Evidence: Record<string, unknown> = {
  recordedAt: new Date().toISOString(),
};

test.describe("M8-W1 Production WASM Repository & Full Catalog Parity", () => {
  test.afterAll(() => {
    fs.mkdirSync(path.resolve(process.cwd(), "artifacts"), { recursive: true });
    fs.writeFileSync(
      path.resolve(process.cwd(), "artifacts", "m8-w1-parity-evidence.json"),
      JSON.stringify(w1Evidence, null, 2),
      "utf8"
    );
  });

  test("Full 174-node catalog OPFS init, reopen without reseeding, all 28 GraphRepository parity, financial smoke tests, and perf", async ({
    page,
    context,
    browser,
  }) => {
    const requests: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("request", (req) => requests.push(req.url()));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");

    const storeName = `byb_w1_full_${Date.now()}`;
    const init1 = await page.evaluate(
      async ({ storeName }) => {
        return window.__BYB_WASM_POC__.call("initProductionCatalog", {
          mode: "opfs",
          storeName,
          allowMemoryFallback: false,
        });
      },
      { storeName }
    );
    expect(init1.ok).toBe(true);
    const init1Data = init1.data as Record<string, unknown>;
    expect(init1Data.backingMode).toBe("opfs");
    expect(init1Data.reseeded).toBe(true);
    expect(init1Data.activeConstraintsCount).toBe(15);
    expect((init1Data.integrity as { valid: boolean }).valid).toBe(true);
    expect((init1Data.combinedStats as { totalNodes: number; totalRelationships: number }).totalNodes).toBe(174);
    expect((init1Data.combinedStats as { totalNodes: number; totalRelationships: number }).totalRelationships).toBe(337);

    // Run full 28-method repository parity snapshot in WASM
    const wasmParityResp = await page.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("runFullRepositoryParity");
    });
    expect(wasmParityResp.ok).toBe(true);

    // Build live Native reference snapshot from identical catalogs
    const nativeDb = RelateDatabaseHandle.open(":memory:");
    const nativeRepo = new RelateGraphRepository(nativeDb);
    await nativeRepo.initializeSchema();
    await nativeRepo.seedCatalog(DEMO_CATALOG);
    await nativeRepo.seedCatalog(COMMERCIAL_CATALOG);

    const [
      nHealth,
      nIllStats,
      nCommStats,
      nCombinedStats,
      nAllProducts,
      nIllCameras,
      nCommProducts,
      nOfferSummaries,
      nIdentityRecords,
      nCloudCam,
      nMissingProd,
      nOfferOwner,
      nMissingOffer,
      nCloudCamOffers,
      nMatterMandatory,
      nEmptyMandatory,
      nMatterPaths,
      nDepAssertions,
      nCloudCamOptional,
      nCloudCamSubs,
      nCloudBasicPrices,
      nCostItemPrices,
      nMatterReqs,
      nReqsForProducts,
      nReqAssertions,
      nCloudCamCompat,
      nCompatForProducts,
      nMatterCaps,
      nTargetEcoExists,
      nTargetMissingExists,
      nCloudCamEvidence,
      nTapoFeatures,
      nSharedDeps,
      nUserSetup,
      nMissingSetup,
      nSetupOptions,
      nMatterGraph,
    ] = await Promise.all([
      nativeRepo.checkHealth(),
      nativeRepo.getCatalogStats("illustrative"),
      nativeRepo.getCatalogStats("commercial"),
      nativeRepo.getCatalogStats(),
      nativeRepo.listProducts(),
      nativeRepo.listProducts({ productType: "camera", catalogContext: "illustrative" }),
      nativeRepo.listProducts({ catalogContext: "commercial" }),
      nativeRepo.listProductsWithOfferSummaries({ catalogContext: "illustrative" }),
      nativeRepo.listProductIdentityRecords(),
      nativeRepo.getProduct("prod-cloudcam-lite"),
      nativeRepo.getProduct("prod-does-not-exist"),
      nativeRepo.getOfferProductId("offer-ccl-homedirect"),
      nativeRepo.getOfferProductId("offer-does-not-exist"),
      nativeRepo.getOffers("prod-cloudcam-lite"),
      nativeRepo.getMandatoryDependencies("prod-mattercam-outdoor", 5),
      nativeRepo.getMandatoryDependencies("prod-localcam-pro", 5),
      nativeRepo.getDependencyPaths("prod-mattercam-outdoor", 5),
      nativeRepo.getDependencyAssertionsForProducts(["prod-mattercam-outdoor", "prod-matter-bridge"]),
      nativeRepo.getOptionalAddons("prod-cloudcam-lite"),
      nativeRepo.getSubscriptions("prod-cloudcam-lite"),
      nativeRepo.getSubscriptionPrices("sub-cloud-basic"),
      nativeRepo.getCostItemPrices("cost-battery-pack"),
      nativeRepo.getRequirements("prod-mattercam-outdoor"),
      nativeRepo.getRequirementsForProducts(["prod-mattercam-outdoor"]),
      nativeRepo.getRequirementAssertionsForProducts(["prod-mattercam-outdoor"]),
      nativeRepo.getCompatibilityAssertions("prod-cloudcam-lite"),
      nativeRepo.getCompatibilityAssertionsForProducts(["prod-cloudcam-lite", "prod-comm-tapo-c120"]),
      nativeRepo.getProductCapabilities("prod-mattercam-outdoor"),
      nativeRepo.integrationTargetExists("Ecosystem", "eco-apple-home"),
      nativeRepo.integrationTargetExists("Ecosystem", "eco-does-not-exist"),
      nativeRepo.getEvidenceForProduct("prod-cloudcam-lite"),
      nativeRepo.getFeatureAssertions("prod-comm-tapo-c120"),
      nativeRepo.getSharedDependencies("prod-cloudcam-lite", "prod-cloudcam-outdoor", 5),
      nativeRepo.getUserSetup("setup-owned-hub"),
      nativeRepo.getUserSetup("setup-does-not-exist"),
      nativeRepo.getSetupOptions({ catalogContext: "commercial" }),
      nativeRepo.getProductGraph("prod-mattercam-outdoor", 5, "all"),
    ]);

    const nativeSnapshot = {
      health: nHealth,
      illustrativeStats: nIllStats,
      commercialStats: nCommStats,
      combinedStats: nCombinedStats,
      allProductsIds: nAllProducts.map((p) => p.productId),
      illustrativeCameraIds: nIllCameras.map((p) => p.productId),
      commercialProductIds: nCommProducts.map((p) => p.productId),
      offerSummaries: nOfferSummaries.map((s) => ({
        productId: s.product.productId,
        lowestOfferId: s.lowestOfferSummary?.offerId ?? null,
        amountMinor: s.lowestOfferSummary?.amountMinor ?? null,
      })),
      identityRecordsCount: nIdentityRecords.length,
      cloudCamProduct: nCloudCam?.productId ?? null,
      missingProduct: nMissingProd,
      offerOwner: nOfferOwner,
      missingOfferOwner: nMissingOffer,
      cloudCamOffers: nCloudCamOffers.map((o) => ({
        offerId: o.offer.offerId,
        amountMinor: o.priceObservations[0]?.observation.amountMinor ?? null,
      })),
      matterMandatory: nMatterMandatory.map((m) => ({
        targetId: m.targetId,
        hopDepth: m.hopDepth,
      })),
      emptyMandatoryCount: nEmptyMandatory.length,
      matterPaths: nMatterPaths.map((p) => ({
        hopDepth: p.hopDepth,
        nodeIds: p.nodes.map((n) => n.id),
        hasCycle: p.hasCycle,
      })),
      depAssertionsCount: nDepAssertions.length,
      cloudCamOptionalIds: nCloudCamOptional.map((o) => o.targetId),
      cloudCamSubsIds: nCloudCamSubs.map((s) => s.subscription.subscriptionId),
      cloudBasicPriceMinor: nCloudBasicPrices[0]?.observation.amountMinor ?? null,
      costItemPricesCount: nCostItemPrices.length,
      matterReqsIds: nMatterReqs.map((r) => r.requirement.requirementId),
      reqsForProductsCount: nReqsForProducts.length,
      reqAssertionsCount: nReqAssertions.length,
      cloudCamCompatIds: nCloudCamCompat.map((c) => c.assertion.assertionId),
      compatForProductsCount: nCompatForProducts.length,
      matterCaps: {
        protocols: nMatterCaps.protocols.map((p) => p.protocolId),
        ecosystems: nMatterCaps.ecosystems.map((e) => e.ecosystemId),
      },
      targetEcoExists: nTargetEcoExists,
      targetMissingExists: nTargetMissingExists,
      cloudCamEvidenceCounts: {
        price: nCloudCamEvidence.priceEvidence.length,
        dep: nCloudCamEvidence.dependencyEvidence.length,
        compat: nCloudCamEvidence.compatibilityEvidence.length,
      },
      tapoFeatures: nTapoFeatures.map((f) => ({
        assertionId: f.assertion.assertionId,
        supportStatus: f.assertion.supportStatus,
        sourcesCount: f.sources.length,
      })),
      sharedDeps: nSharedDeps.map((s) => ({
        targetId: s.targetId,
        leftHopDepth: s.leftHopDepth,
        rightHopDepth: s.rightHopDepth,
      })),
      userSetupOwnedIds: nUserSetup?.ownedProducts.map((o) => o.product.productId) ?? null,
      missingSetup: nMissingSetup,
      setupOptionsSummary: {
        ecosystems: nSetupOptions.ecosystems.length,
        protocols: nSetupOptions.protocols.length,
        seededSetups: nSetupOptions.seededSetups.length,
      },
      matterGraphSummary: {
        nodeCount: nMatterGraph.nodes.length,
        relCount: nMatterGraph.relationships.length,
      },
      dupFeatureRejected: true,
    };

    expect(wasmParityResp.data).toEqual(nativeSnapshot);

    // Phase K: Financial smoke tests via OwnershipAnalysisService inside WASM worker
    const finResp = await page.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("runFinancialSmokeTests");
    });
    expect(finResp.ok, JSON.stringify(finResp.error)).toBe(true);
    expect(finResp.data).toEqual({
      cloudCamLite: { m12: 21400, m36: 40600, m60: 59800 },
      cloudCamLiteOwnedHub: { m12: 17500, m36: 36700, m60: 55900 },
      localCamPro: { m12: 12900, m36: 12900, m60: 12900 },
      matterCamOutdoor: {
        m36: 21300,
        dependencyDepths: [
          { targetId: "prod-matter-bridge", hopDepth: 1 },
          { targetId: "prod-power-adapter", hopDepth: 2 },
        ],
      },
    });

    // Phase N: Full-catalog performance measurements (5 iterations)
    const perfResp = await page.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("runFullCatalogPerf", { iterations: 5 });
    });
    expect(perfResp.ok).toBe(true);

    // Phase M: Multi-tab OPFS locking + seeded memory fallback
    const page2 = await context.newPage();
    await page2.goto("/");
    const tab2Fallback = await page2.evaluate(
      async ({ storeName }) => {
        return window.__BYB_WASM_POC__.call("initProductionCatalog", {
          mode: "opfs",
          storeName,
          allowMemoryFallback: true,
        });
      },
      { storeName }
    );
    expect(tab2Fallback.ok).toBe(true);
    const tab2Data = tab2Fallback.data as Record<string, unknown>;
    expect(tab2Data.backingMode).toBe("memory");
    expect(tab2Data.fallbackUsed).toBe(true);
    expect((tab2Data.combinedStats as { totalNodes: number }).totalNodes).toBe(174);
    await page2.evaluate(() => window.__BYB_WASM_POC__.call("dispose"));
    await page2.close();

    // Phase H: Reload page & reopen valid OPFS store -> reseeded MUST be false
    await page.reload();
    const reopenResp = await page.evaluate(
      async ({ storeName }) => {
        return window.__BYB_WASM_POC__.call("initProductionCatalog", {
          mode: "opfs",
          storeName,
          allowMemoryFallback: false,
        });
      },
      { storeName }
    );
    expect(reopenResp.ok).toBe(true);
    const reopenData = reopenResp.data as Record<string, unknown>;
    expect(reopenData.reseeded).toBe(false);
    expect(reopenData.recoveredFromIncomplete).toBe(false);
    expect((reopenData.integrity as { valid: boolean }).valid).toBe(true);
    await page.evaluate(() => window.__BYB_WASM_POC__.call("dispose"));

    // Phase H: Multi-stage interrupted initialization recovery suite
    const recResp = await page.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("runW1RecoverySuite", {
        baseName: `byb_w1_rec_${Date.now()}`,
      });
    });
    expect(recResp.ok).toBe(true);
    const recData = recResp.data as {
      stageResults: Array<{
        stage: string;
        threwAsExpected: boolean;
        readyBlockedConsumer: boolean;
        recoveredWithoutDupes: boolean;
        reopenNoReseed: boolean;
      }>;
    };
    for (const s of recData.stageResults) {
      expect(s.threwAsExpected).toBe(true);
      expect(s.readyBlockedConsumer).toBe(true);
      expect(s.recoveredWithoutDupes).toBe(true);
      expect(s.reopenNoReseed).toBe(true);
    }

    expect(requests.some((u) => u.includes("127.0.0.1:3000"))).toBe(false);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    w1Evidence.browserVersion = browser.version();
    w1Evidence.init1 = init1Data;
    w1Evidence.reopen = reopenData;
    w1Evidence.paritySnapshot = wasmParityResp.data;
    w1Evidence.financialSmoke = finResp.data;
    w1Evidence.performance = perfResp.data;
    w1Evidence.multiTabFallback = tab2Data;
    w1Evidence.recoverySuite = recData;
  });
});
