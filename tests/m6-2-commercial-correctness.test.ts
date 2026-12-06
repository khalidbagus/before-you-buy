import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COMMERCIAL_CATALOG } from "../data/catalog/commercial/commercial-catalog.js";
import { DEMO_CATALOG } from "../data/catalog/demo-catalog.js";
import { buildApp } from "../src/api/app.js";
import { CaptureSessionRegistry } from "../src/application/capture-session-registry.js";
import { RelateDatabaseHandle } from "../src/graph/database.js";
import { RelateGraphRepository } from "../src/graph/relate/relate-graph-repository.js";

describe("M6.2 Commercial Correctness, Feature Assertions & Setup Lifecycle", () => {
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

  it("1. Feature-eligible comparison ranking excludes Ring under local-only and eufy under cloud-only", async () => {
    const localCompare = await app.inject({
      method: "POST",
      url: "/api/compare",
      payload: {
        products: [
          "prod-comm-ring-indoor-cam-2nd-gen",
          "prod-comm-tapo-c120",
          "prod-comm-eufycam-s330-addon",
        ],
        setupId: "setup-comm-starter-home",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: {
          usageProfile: "recorded_event_history",
          storagePreference: "local",
        },
      },
    });
    expect(localCompare.statusCode).toBe(200);
    const localBody = localCompare.json();
    expect(localBody.featureEligibleIncrementalRanking.ranked.map((r: { productId: string }) => r.productId)).toEqual([
      "prod-comm-tapo-c120",
      "prod-comm-eufycam-s330-addon",
    ]);
    expect(localBody.featureEligibleIncrementalRanking.excluded.map((e: { productId: string }) => e.productId)).toEqual([
      "prod-comm-ring-indoor-cam-2nd-gen",
    ]);

    const cloudCompare = await app.inject({
      method: "POST",
      url: "/api/compare",
      payload: {
        products: [
          "prod-comm-ring-indoor-cam-2nd-gen",
          "prod-comm-tapo-c120",
          "prod-comm-eufycam-s330-addon",
        ],
        setupId: "setup-comm-starter-home",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: {
          usageProfile: "recorded_event_history",
          storagePreference: "cloud",
        },
      },
    });
    expect(cloudCompare.statusCode).toBe(200);
    const cloudBody = cloudCompare.json();
    expect(cloudBody.featureEligibleIncrementalRanking.excluded.map((e: { productId: string }) => e.productId)).toEqual([
      "prod-comm-eufycam-s330-addon",
    ]);
    expect(cloudBody.featureEligibleIncrementalRanking.ranked[0].productId).toBe(
      "prod-comm-tapo-c120"
    );
  });

  it("2. Evaluates Tapo C120 local vs cloud dynamically over horizon and supports annual billingPreference", async () => {
    // At 12 months with no owned microSD: Tapo Care $3.49/mo ($41.88) < Samsung PRO Endurance ($76.99)
    const tapo12m = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-tapo-c120",
        setupId: "setup-comm-starter-home",
        horizonMonths: 12,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: {
          usageProfile: "recorded_event_history",
          storagePreference: "any",
        },
      },
    });
    expect(tapo12m.statusCode).toBe(200);
    expect(tapo12m.json().featureFulfillment.selectedStoragePath).toBe("cloud");
    expect(tapo12m.json().incremental.totalMinor).toBe(3999 + 12 * 349);
    expect(tapo12m.json().featureFulfillment.storageAlternatives).toHaveLength(2);

    // At 36 months with no owned microSD: Samsung PRO Endurance ($76.99) < Tapo Care ($125.64)
    const tapo36m = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-tapo-c120",
        setupId: "setup-comm-starter-home",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: {
          usageProfile: "recorded_event_history",
          storagePreference: "any",
        },
      },
    });
    expect(tapo36m.statusCode).toBe(200);
    expect(tapo36m.json().featureFulfillment.selectedStoragePath).toBe("local");
    expect(tapo36m.json().incremental.totalMinor).toBe(3999 + 7699);

    // Annual billingPreference on Ring Solo ($49.99/yr) over 36 months
    const ringAnnual = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-ring-indoor-cam-2nd-gen",
        setupId: "setup-comm-starter-home",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: {
          usageProfile: "recorded_event_history",
          storagePreference: "cloud",
          billingPreference: "annual",
        },
      },
    });
    expect(ringAnnual.statusCode).toBe(200);
    expect(ringAnnual.json().baseline.totalMinor).toBe(5999 + 3 * 4999);
    expect(ringAnnual.json().featureFulfillment.summary).toBe(
      "Recorded-event history is supported with the selected cloud subscription (activation not assessed)."
    );
  });

  it("3. Sources FeatureAssertion records from Relate rather than hardcoded productId checks", async () => {
    const eufyAssertions = await repo.getFeatureAssertions("prod-comm-eufycam-s330-addon");
    expect(eufyAssertions).toHaveLength(2);
    expect(eufyAssertions.map((a) => a.assertion.assertionId)).toEqual([
      "fa-comm-eufy-cloud",
      "fa-comm-eufy-local",
    ]);
    expect(eufyAssertions[0].sources.length).toBeGreaterThan(0);

    const eufyAnalyze = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-comm-eufycam-s330-addon",
        setupId: "setup-comm-existing-homebase3",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        usageScenario: {
          usageProfile: "recorded_event_history",
          storagePreference: "any",
        },
      },
    });
    expect(eufyAnalyze.statusCode).toBe(200);
    expect(eufyAnalyze.json().featureFulfillment.featureAssertionIds).toEqual([
      "fa-comm-eufy-cloud",
      "fa-comm-eufy-local",
    ]);
  });

  it("4. Marks initial_setup Ethernet requirement as ALREADY_CONFIGURED_EQUIPMENT when HomeBase 3 is already configured", async () => {
    const configuredRes = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-comm-eufycam-s330-addon",
        customSetup: {
          region: "US",
          currency: "USD",
          inventoryComplete: true,
          ownedProducts: [{ productId: "prod-comm-eufy-homebase-3", quantity: 1 }],
          configuredProductIds: ["prod-comm-eufy-homebase-3"],
          capabilities: {
            wifiBands: ["2.4 GHz"],
            ethernetAvailable: false,
            ethernetPorts: 0,
          },
        },
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(configuredRes.statusCode).toBe(200);
    const configuredBody = configuredRes.json();
    expect(configuredBody.readiness.status).toBe("ready");
    expect(
      configuredBody.requirements.some(
        (r: { reasonCode: string }) => r.reasonCode === "ALREADY_CONFIGURED_EQUIPMENT"
      )
    ).toBe(true);

    const unconfiguredRes = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-comm-eufycam-s330-addon",
        customSetup: {
          region: "US",
          currency: "USD",
          inventoryComplete: true,
          ownedProducts: [],
          capabilities: {
            wifiBands: ["2.4 GHz"],
            ethernetAvailable: false,
            ethernetPorts: 0,
          },
        },
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(unconfiguredRes.statusCode).toBe(200);
    expect(unconfiguredRes.json().readiness.status).toBe("not_ready");
  });

  it("5. CaptureSessionRegistry protects allowedProductIds from external mutation", () => {
    const registry = new CaptureSessionRegistry();
    const initialIds = ["prod-comm-tapo-c120"];
    const token = registry.issue({
      matchedProductId: "prod-comm-tapo-c120",
      allowedProductIds: initialIds,
      amountMinor: 3999,
      currency: "USD",
      sellerName: "Tapo US",
      pageUrl: "https://www.tapo.com/us/product/smart-camera/tapo-c120/",
      extractionMethod: "json_ld",
      capturedAt: "2026-12-05T12:00:00Z",
      userEdited: false,
    });
    initialIds.push("prod-comm-ring-indoor-cam-2nd-gen");
    const verified = registry.verify(token);
    expect(verified?.allowedProductIds).toEqual(["prod-comm-tapo-c120"]);
    verified?.allowedProductIds.push("prod-comm-eufycam-s330-addon");
    expect(registry.verify(token)?.allowedProductIds).toEqual(["prod-comm-tapo-c120"]);
  });
});
