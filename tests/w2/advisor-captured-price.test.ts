import { describe, expect, it } from "vitest";
import { COMMERCIAL_CATALOG } from "../../data/catalog/commercial/commercial-catalog.js";
import { DEMO_CATALOG } from "../../data/catalog/demo-catalog.js";
import { RelateDatabaseHandle } from "../../src/graph/database.js";
import { RelateGraphRepository } from "../../src/graph/relate/relate-graph-repository.js";
import { createIntelligenceServices } from "../../src/runtime/compose-services.js";

describe("M8-W5 Captured-Price Advisor Correctness (Phase D)", () => {
  async function setupServices() {
    const db = RelateDatabaseHandle.open(":memory:");
    const repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    await repo.seedCatalog(COMMERCIAL_CATALOG);
    return createIntelligenceServices(repo, { priceMaxAgeDays: 30 });
  }

  it("explains CloudCam Lite accurately across captured ($402), catalog ($406), owned-hub ($363), 12m horizon, and rejects invalid token", async () => {
    const services = await setupServices();
    const asOf = "2026-12-06T00:00:00Z";

    const preview = await services.captureService.previewCapture({
      pageUrl: "https://shop.example.test/cloudcam-lite",
      capturedAt: asOf,
      extractionMethod: "json_ld",
      product: {
        name: "CloudCam Lite",
        brand: "FictionalSense Labs",
        manufacturer: "FictionalSense Labs",
        model: "CCL-100",
      },
      offer: {
        amountMinor: 7500,
        currency: "USD",
        availability: "in_stock",
        sellerName: "PromoShop",
        offerUrl: "https://shop.example.test/cloudcam-lite",
      },
    });

    const captured36 = await services.advisorService.explain({
      intent: "explain_cost_drivers",
      productIds: ["prod-cloudcam-lite"],
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
      perspective: "incremental",
      capturedRootOffer: {
        captureToken: preview.captureToken,
        boundProductId: "prod-cloudcam-lite",
        amountMinor: 7500,
        currency: "USD",
      },
    });
    expect(captured36.headline).toContain("$402.00");

    const catalog36 = await services.advisorService.explain({
      intent: "explain_cost_drivers",
      productIds: ["prod-cloudcam-lite"],
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
      perspective: "incremental",
    });
    expect(catalog36.headline).toContain("$406.00");
    expect(captured36.contextSignature).not.toBe(catalog36.contextSignature);

    const ownedHub36 = await services.advisorService.explain({
      intent: "explain_cost_drivers",
      productIds: ["prod-cloudcam-lite"],
      setupId: "setup-demo-home",
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
      perspective: "incremental",
      capturedRootOffer: {
        captureToken: preview.captureToken,
        boundProductId: "prod-cloudcam-lite",
        amountMinor: 7500,
        currency: "USD",
      },
    });
    expect(ownedHub36.headline).toContain("$363.00");

    const horizon12 = await services.advisorService.explain({
      intent: "explain_cost_drivers",
      productIds: ["prod-cloudcam-lite"],
      horizonMonths: 12,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
      perspective: "incremental",
      capturedRootOffer: {
        captureToken: preview.captureToken,
        boundProductId: "prod-cloudcam-lite",
        amountMinor: 7500,
        currency: "USD",
      },
    });
    expect(horizon12.headline).toContain("$210.00");

    // Invalid capture token must fail explicitly
    await expect(
      services.advisorService.explain({
        intent: "explain_cost_drivers",
        productIds: ["prod-cloudcam-lite"],
        horizonMonths: 36,
        currency: "USD",
        asOf,
        analysisMode: "illustrative",
        perspective: "incremental",
        capturedRootOffer: {
          captureToken: "dead-token-after-worker-recreation",
          boundProductId: "prod-cloudcam-lite",
          amountMinor: 7500,
          currency: "USD",
        },
      })
    ).rejects.toMatchObject({ code: "CAPTURE_TOKEN_INVALID" });
  });
});
