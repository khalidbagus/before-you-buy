import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_CATALOG } from "../data/catalog/demo-catalog.js";
import { buildApp } from "../src/api/app.js";
import { RelateDatabaseHandle } from "../src/graph/database.js";
import { RelateGraphRepository } from "../src/graph/relate/relate-graph-repository.js";
import type { GraphRepository } from "../src/graph/repository.js";

describe("Fastify M4 Compatibility & Setup API (§21 H)", () => {
  let app: FastifyInstance;
  let db: RelateDatabaseHandle;
  let repo: RelateGraphRepository;

  beforeAll(async () => {
    db = RelateDatabaseHandle.open(":memory:");
    repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    app = buildApp({ repo, logLevel: "silent" });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("POST /api/compatibility returns 200 for compatible, incompatible, unknown, and not_ready", async () => {
    // 1. Compatible + ready
    const okRes = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-cloudcam-lite",
        setupId: "setup-demo-home",
        integrations: [
          {
            targetId: "eco-google-home",
            targetKind: "Ecosystem",
            featureScope: "voice_and_live_view",
            mandatory: true,
          },
        ],
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().compatibility.status).toBe("compatible");
    expect(okRes.json().readiness.status).toBe("ready");

    // 2. Incompatible
    const incompatRes = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-cloudcam-lite",
        setupId: "setup-demo-home",
        integrations: [
          {
            targetId: "eco-apple-home",
            targetKind: "Ecosystem",
            featureScope: "homekit_secure_video",
            mandatory: true,
          },
        ],
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(incompatRes.statusCode).toBe(200);
    expect(incompatRes.json().compatibility.status).toBe("incompatible");
    expect(incompatRes.json().readiness.status).toBe("not_ready");

    // 3. Unknown
    const unknownRes = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-cloudcam-lite",
        setupId: "setup-demo-home",
        integrations: [
          {
            targetId: "eco-home-assistant",
            targetKind: "Ecosystem",
            featureScope: "local_rtsp_integration",
            mandatory: true,
          },
        ],
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(unknownRes.statusCode).toBe(200);
    expect(unknownRes.json().compatibility.status).toBe("unknown");
    expect(unknownRes.json().readiness.status).toBe("unknown");

    // 4. Compatible but not_ready (missing hub in setup-no-hub-home)
    const notReadyRes = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-cloudcam-lite",
        setupId: "setup-no-hub-home",
        integrations: [
          {
            targetId: "eco-google-home",
            targetKind: "Ecosystem",
            featureScope: "voice_and_live_view",
            mandatory: true,
          },
        ],
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(notReadyRes.statusCode).toBe(200);
    expect(notReadyRes.json().compatibility.status).toBe("compatible");
    expect(notReadyRes.json().readiness.status).toBe("not_ready");
  });

  it("POST /api/compatibility supports customSetup and validates error cases", async () => {
    const customRes = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-cloudcam-lite",
        customSetup: {
          name: "My Custom Setup",
          inventoryComplete: true,
          ownedProducts: [{ productId: "prod-proprietary-hub", quantity: 1 }],
          capabilities: {
            wifiBands: ["2.4 GHz"],
            ethernetPorts: 2,
            iosVersion: "17.1",
          },
        },
        integrations: [
          {
            targetId: "eco-google-home",
            targetKind: "Ecosystem",
            featureScope: "voice_and_live_view",
            mandatory: true,
          },
        ],
      },
    });
    expect(customRes.statusCode).toBe(200);
    expect(customRes.json().setupSource).toBe("custom");
    expect(customRes.json().readiness.status).toBe("ready");

    // Conflicting setupId + customSetup -> 400
    const conflictSetup = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-cloudcam-lite",
        setupId: "setup-demo-home",
        customSetup: { inventoryComplete: true },
      },
    });
    expect(conflictSetup.statusCode).toBe(400);

    // Duplicate owned product -> 400
    const dupOwned = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-cloudcam-lite",
        customSetup: {
          ownedProducts: [
            { productId: "prod-proprietary-hub", quantity: 1 },
            { productId: "prod-proprietary-hub", quantity: 2 },
          ],
        },
      },
    });
    expect(dupOwned.statusCode).toBe(400);

    // Invalid capability value -> 400
    const badCap = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-cloudcam-lite",
        customSetup: {
          capabilities: { ethernetPorts: -1 },
        },
      },
    });
    expect(badCap.statusCode).toBe(400);

    // Unknown product -> 404
    const missingProd = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: { productId: "missing-product" },
    });
    expect(missingProd.statusCode).toBe(404);

    // Unknown setup -> 404
    const missingSetup = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: { productId: "prod-cloudcam-lite", setupId: "missing-setup" },
    });
    expect(missingSetup.statusCode).toBe(404);

    // Unknown integration target -> 404
    const missingTarget = await app.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: {
        productId: "prod-cloudcam-lite",
        integrations: [
          {
            targetId: "eco-does-not-exist",
            targetKind: "Ecosystem",
            featureScope: "live_view",
            mandatory: true,
          },
        ],
      },
    });
    expect(missingTarget.statusCode).toBe(404);
    expect(missingTarget.json().error.code).toBe("INTEGRATION_TARGET_NOT_FOUND");
  });

  it("GET /api/setup-options, extended /api/analyze, /api/compare, and /api/setups/:setupId work", async () => {
    const optsRes = await app.inject({ method: "GET", url: "/api/setup-options" });
    expect(optsRes.statusCode).toBe(200);
    const opts = optsRes.json() as {
      hubsAndAccessories: unknown[];
      ecosystems: unknown[];
      protocols: unknown[];
      capabilityInputs: unknown[];
      seededSetups: unknown[];
    };
    expect(opts.hubsAndAccessories.length).toBeGreaterThanOrEqual(7);
    expect(opts.ecosystems).toHaveLength(4);
    expect(opts.protocols).toHaveLength(3);
    expect(opts.capabilityInputs.length).toBeGreaterThanOrEqual(6);
    expect(opts.seededSetups).toHaveLength(2);

    const setupRes = await app.inject({
      method: "GET",
      url: "/api/setups/setup-no-hub-home",
    });
    expect(setupRes.statusCode).toBe(200);
    expect(setupRes.json().setup.inventoryComplete).toBe(true);
    expect(setupRes.json().setup.explicitlyAbsentProductIds).toContain(
      "prod-proprietary-hub"
    );

    // M3 backward-compatible POST /api/analyze request continues working & includes compatibility
    const analyzeRes = await app.inject({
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
    expect(analyzeRes.statusCode).toBe(200);
    const analyzeBody = analyzeRes.json();
    expect(analyzeBody.baseline.totalMinor).toBe(40600);
    expect(analyzeBody.incremental.totalMinor).toBe(36700);
    expect(analyzeBody.compatibility.readiness.status).toBe("ready");

    // Extended POST /api/compare
    const cmpRes = await app.inject({
      method: "POST",
      url: "/api/compare",
      payload: {
        products: ["prod-localcam-pro", "prod-cloudcam-lite"],
        setupId: "setup-demo-home",
        integrations: [
          {
            targetId: "eco-google-home",
            targetKind: "Ecosystem",
            featureScope: "voice_and_live_view",
            mandatory: true,
          },
        ],
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(cmpRes.statusCode).toBe(200);
    expect(cmpRes.json().compatibilitySummary.compatibleProductIds).toEqual([
      "prod-cloudcam-lite",
    ]);
    expect(cmpRes.json().compatibilitySummary.incompatibleProductIds).toEqual([
      "prod-localcam-pro",
    ]);
  });

  it("handles concurrent compatibility + ownership requests and sanitizes unexpected errors", async () => {
    const calls = await Promise.all([
      app.inject({
        method: "POST",
        url: "/api/compatibility",
        payload: { productId: "prod-cloudcam-lite", setupId: "setup-demo-home" },
      }),
      app.inject({
        method: "POST",
        url: "/api/analyze",
        payload: {
          productId: "prod-mattercam-outdoor",
          horizonMonths: 36,
          currency: "USD",
        },
      }),
      app.inject({
        method: "POST",
        url: "/api/compatibility",
        payload: { productId: "prod-localcam-pro", setupId: "setup-demo-home" },
      }),
    ]);
    expect(calls.every((r) => r.statusCode === 200)).toBe(true);

    const faultyRepo = {
      checkHealth: async () => true,
      getProduct: async () => {
        throw new Error("Sensitive internal Relate error");
      },
    } as unknown as GraphRepository;
    const faultyApp = buildApp({ repo: faultyRepo, logLevel: "silent" });
    const errRes = await faultyApp.inject({
      method: "POST",
      url: "/api/compatibility",
      payload: { productId: "prod-cloudcam-lite" },
    });
    expect(errRes.statusCode).toBe(500);
    expect(errRes.json().error.code).toBe("INTERNAL_ERROR");
    await faultyApp.close();
  });
});
