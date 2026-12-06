import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COMMERCIAL_CATALOG } from "../data/catalog/commercial/commercial-catalog.js";
import { DEMO_CATALOG } from "../data/catalog/demo-catalog.js";
import { buildApp } from "../src/api/app.js";
import { resolveProductIdentity } from "../src/domain/identity/resolve-identity.js";
import { RelateDatabaseHandle } from "../src/graph/database.js";
import { RelateGraphRepository } from "../src/graph/relate/relate-graph-repository.js";

describe("M6.1 Extension Security, Identity Hardening, Catalog Isolation & Commercial Ownership", () => {
  let db: RelateDatabaseHandle;
  let repo: RelateGraphRepository;
  let app: FastifyInstance;

  beforeAll(async () => {
    db = RelateDatabaseHandle.open(":memory:");
    repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    await repo.seedCatalog(COMMERCIAL_CATALOG);
    app = buildApp({ repo, logLevel: "silent" });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("A1: enforces loopback Host validation and configurable extension origins", async () => {
    const badHost = await app.inject({
      method: "GET",
      url: "/health",
      headers: { host: "evil-rebinding.example:3000" },
    });
    expect(badHost.statusCode).toBe(403);
    expect(badHost.json().error.code).toBe("FORBIDDEN_HOST");

    const strictApp = buildApp({
      repo,
      logLevel: "silent",
      allowedExtensionOrigins: ["chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
    });
    await strictApp.ready();
    try {
      const deniedExt = await strictApp.inject({
        method: "GET",
        url: "/health",
        headers: {
          host: "127.0.0.1:3000",
          origin: "chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        },
      });
      expect(deniedExt.statusCode).toBe(403);
      expect(deniedExt.json().error.code).toBe("FORBIDDEN_ORIGIN");

      const allowedExt = await strictApp.inject({
        method: "GET",
        url: "/health",
        headers: {
          host: "127.0.0.1:3000",
          origin: "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        },
      });
      expect(allowedExt.statusCode).toBe(200);
    } finally {
      await strictApp.close();
    }
  });

  it("A2: binds captureToken to matched product/amount and rejects cross-product or tampered overrides", async () => {
    const capRes = await app.inject({
      method: "POST",
      url: "/api/capture",
      headers: { "content-type": "application/json" },
      payload: {
        pageUrl: "http://127.0.0.1:3000/fixtures/retailers/tapo-c120.html",
        capturedAt: "2026-12-05T12:00:00Z",
        extractionMethod: "json_ld",
        product: {
          name: "TP-Link Tapo C120",
          brand: "TP-Link",
          manufacturer: "TP-Link",
          model: "Tapo C120",
          mpn: null,
          gtin: null,
          sku: "TAPO-C120-US",
          variant: null,
        },
        offer: {
          amountMinor: 3499,
          currency: "USD",
          availability: "InStock",
          sellerName: "TP-Link / Tapo Official US",
          offerUrl: null,
        },
        warnings: [],
      },
    });
    expect(capRes.statusCode).toBe(200);
    const { captureToken, matchedProductId } = capRes.json();
    expect(matchedProductId).toBe("prod-comm-tapo-c120");
    expect(typeof captureToken).toBe("string");

    // Same-product analysis with bound captureToken succeeds cleanly
    const validAnalyze = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-tapo-c120",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: { usageProfile: "basic_monitoring" },
        capturedRootOffer: {
          captureToken,
          boundProductId: "prod-comm-tapo-c120",
          amountMinor: 3499,
          currency: "USD",
          extractionMethod: "json_ld",
          userEdited: false,
        },
      },
    });
    expect(validAnalyze.statusCode).toBe(200);
    expect(validAnalyze.json().baseline.totalMinor).toBe(3499);

    // Reusing Product A's captureToken on Product B is rejected
    const crossProduct = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-ring-indoor-cam-2nd-gen",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        capturedRootOffer: {
          captureToken,
          amountMinor: 3499,
          currency: "USD",
          extractionMethod: "json_ld",
        },
      },
    });
    expect(crossProduct.statusCode).toBe(400);
    expect(crossProduct.json().error.code).toBe("CAPTURED_OFFER_PRODUCT_MISMATCH");

    // Tampering captured price with valid captureToken is rejected
    const tamperedPrice = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-tapo-c120",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        capturedRootOffer: {
          captureToken,
          amountMinor: 100,
          currency: "USD",
          extractionMethod: "json_ld",
        },
      },
    });
    expect(tamperedPrice.statusCode).toBe(400);
    expect(tamperedPrice.json().error.code).toBe("CAPTURED_OFFER_TAMPERED");
  });

  it("A3: downgrades MPN without manufacturer, cross-product identifier conflicts, and kit vs add-on mismatches", async () => {
    const records = await repo.listProductIdentityRecords();

    // 1. MPN without manufacturer must NOT exact_match
    const mpnNoBrand = resolveProductIdentity(
      {
        name: "Unknown Seller Title",
        brand: null,
        manufacturer: null,
        model: null,
        mpn: "T81601W1",
        gtin: null,
        sku: null,
        variant: null,
        sellerName: null,
      },
      records
    );
    expect(mpnNoBrand.matchStatus).toBe("possible_match");
    expect(mpnNoBrand.matchedProductId).toBeNull();
    expect(mpnNoBrand.warnings).toContain("MPN_WITHOUT_MANUFACTURER");

    // 2. Conflicting GTIN (product A) vs brand+model (product B)
    const augmented = records.map((r) =>
      r.product.productId === "prod-comm-tapo-c120"
        ? { ...r, gtins: ["0840030701234"] }
        : r
    );
    const conflict = resolveProductIdentity(
      {
        name: "Mixed Listing",
        brand: "Ring",
        manufacturer: "Ring",
        model: "Indoor Cam (2nd Gen)",
        mpn: null,
        gtin: "0840030701234",
        sku: null,
        variant: null,
        sellerName: null,
      },
      augmented
    );
    expect(conflict.matchStatus).toBe("possible_match");
    expect(conflict.matchedProductId).toBeNull();
    expect(conflict.warnings).toContain("IDENTITY_CONFLICT");

    // 3. Starter kit listing vs add-on catalog item must NOT auto exact_match
    const kitConflict = resolveProductIdentity(
      {
        name: "eufyCam S330 2-Cam Starter Kit with HomeBase 3",
        brand: "eufy",
        manufacturer: "eufy",
        model: "T81601W1",
        mpn: "T81601W1",
        gtin: null,
        sku: null,
        variant: null,
        sellerName: null,
      },
      records
    );
    expect(kitConflict.matchStatus).toBe("possible_match");
    expect(kitConflict.matchedProductId).toBeNull();
    expect(kitConflict.warnings).toContain("CONFIGURATION_MISMATCH");
  });

  it("B & C1: enforces strict catalogContext isolation and preserves exact illustrative counts & numbers", async () => {
    const illuStats = await repo.getCatalogStats("illustrative");
    expect(illuStats.totalNodes).toBe(109);
    expect(illuStats.totalRelationships).toBe(218);

    const defaultList = await app.inject({ method: "GET", url: "/api/products" });
    expect(defaultList.statusCode).toBe(200);
    expect(
      defaultList.json().products.every((p: { catalogContext: string }) => p.catalogContext === "illustrative")
    ).toBe(true);

    const commList = await app.inject({
      method: "GET",
      url: "/api/products?catalogContext=commercial&productType=camera",
    });
    expect(commList.statusCode).toBe(200);
    expect(commList.json().count).toBe(3);

    // Mixed illustrative + commercial comparison is rejected cleanly
    const mixedCompare = await app.inject({
      method: "POST",
      url: "/api/compare",
      payload: {
        products: ["prod-cloudcam-lite", "prod-comm-tapo-c120"],
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(mixedCompare.statusCode).toBe(400);
    expect(mixedCompare.json().error.code).toBe("MIXED_CATALOG_CONTEXT");

    // Illustrative CloudCam Lite figures remain bit-for-bit identical
    const cloudCam = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-cloudcam-lite",
        setupId: "setup-demo-home",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(cloudCam.statusCode).toBe(200);
    expect(cloudCam.json().baseline.totalMinor).toBe(40600);
    expect(cloudCam.json().incremental.totalMinor).toBe(36700);
  });

  it("C2: calculates accurate USD feature-based TCO without double-charging and handles unsupported/unknown cleanly", async () => {
    // 1. Ring Indoor Cam (2nd Gen): basic ($59.99) vs recorded ($239.63) vs local (unsupported)
    const ringBasic = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-ring-indoor-cam-2nd-gen",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: { usageProfile: "basic_monitoring" },
      },
    });
    expect(ringBasic.json().baseline.totalMinor).toBe(5999);
    expect(ringBasic.json().featureFulfillment.status).toBe("supported");

    const ringRecorded = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-ring-indoor-cam-2nd-gen",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: { usageProfile: "recorded_event_history", storagePreference: "any" },
      },
    });
    expect(ringRecorded.json().baseline.totalMinor).toBe(23963); // 5999 + 36 * 499
    expect(ringRecorded.json().featureFulfillment.status).toBe("supported");

    const ringLocalUnsupported = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-ring-indoor-cam-2nd-gen",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: { usageProfile: "recorded_event_history", storagePreference: "local" },
      },
    });
    expect(ringLocalUnsupported.json().featureFulfillment.status).toBe("unsupported");
    expect(
      ringLocalUnsupported
        .json()
        .warnings.some((w: { code: string }) => w.code === "FEATURE_UNSUPPORTED")
    ).toBe(true);

    // 2. TP-Link Tapo C120: basic ($39.99), local ($116.98), cloud ($165.63), any (picks lower $116.98 local, zero double-charge!)
    const tapoLocal = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-tapo-c120",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: { usageProfile: "recorded_event_history", storagePreference: "local" },
      },
    });
    expect(tapoLocal.json().baseline.totalMinor).toBe(11698); // 3999 + 7699
    expect(tapoLocal.json().costBreakdown).toHaveLength(2);

    const tapoCloud = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-tapo-c120",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: { usageProfile: "recorded_event_history", storagePreference: "cloud" },
      },
    });
    expect(tapoCloud.json().baseline.totalMinor).toBe(16563); // 3999 + 36 * 349
    expect(tapoCloud.json().costBreakdown).toHaveLength(2);

    const tapoAnyOwnedSd = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-tapo-c120",
        setupId: "setup-comm-existing-microsd",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: { usageProfile: "recorded_event_history", storagePreference: "any" },
      },
    });
    expect(tapoAnyOwnedSd.json().baseline.totalMinor).toBe(11698);
    expect(tapoAnyOwnedSd.json().incremental.totalMinor).toBe(3999);
    expect(tapoAnyOwnedSd.json().featureFulfillment.selectedStoragePath).toBe("local");

    // 3. eufyCam S330 Add-on: HomeBase 3 required ($369.98 baseline) & existing-owner savings ($219.99)
    const eufyOwnedHub = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-eufycam-s330-addon",
        setupId: "setup-comm-existing-homebase3",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: { usageProfile: "recorded_event_history", storagePreference: "local" },
      },
    });
    expect(eufyOwnedHub.json().baseline.totalMinor).toBe(36998);
    expect(eufyOwnedHub.json().incremental.totalMinor).toBe(21999);
    expect(eufyOwnedHub.json().featureFulfillment.selectedStoragePath).toBe(
      "included_local"
    );

    // 4. eufyCam S330 Add-on + cloud preference reports explicit unknown rather than fabricating fees
    const eufyCloudUnknown = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-eufycam-s330-addon",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: { usageProfile: "recorded_event_history", storagePreference: "cloud" },
      },
    });
    expect(eufyCloudUnknown.json().featureFulfillment.status).toBe("unknown");
  });

  it("C3: enforces strict 30-day verified freshness on commercial prices without synthetic bypass", async () => {
    const stale = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-tapo-c120",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2027-02-01T00:00:00Z",
        usageScenario: { usageProfile: "basic_monitoring" },
      },
    });
    expect(stale.statusCode).toBe(200);
    expect(stale.json().baseline.status).toBe("incomplete");
    expect(
      stale
        .json()
        .baseline.issues.some((i: { code: string }) => i.code === "EXPIRED_PRICE")
    ).toBe(true);
  });
});
