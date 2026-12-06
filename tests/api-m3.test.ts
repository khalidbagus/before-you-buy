import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_CATALOG } from "../data/catalog/demo-catalog.js";
import { buildApp } from "../src/api/app.js";
import { RelateDatabaseHandle } from "../src/graph/database.js";
import { RelateGraphRepository } from "../src/graph/relate/relate-graph-repository.js";
import type { GraphRepository } from "../src/graph/repository.js";

describe("Fastify M3 REST API (§19 I)", () => {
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

  it("GET /health returns 200 when ready and 503 when database is unavailable", async () => {
    const okRes = await app.inject({ method: "GET", url: "/health" });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toEqual({ status: "ok", database: "ready" });

    const brokenRepo = {
      checkHealth: async () => false,
    } as unknown as GraphRepository;
    const downApp = buildApp({ repo: brokenRepo, logLevel: "silent" });
    const downRes = await downApp.inject({ method: "GET", url: "/health" });
    expect(downRes.statusCode).toBe(503);
    expect(downRes.json()).toEqual({
      status: "unavailable",
      database: "unavailable",
    });
    await downApp.close();
  });

  it("GET /api/products supports listing all products and filtering by productType", async () => {
    const allRes = await app.inject({ method: "GET", url: "/api/products" });
    expect(allRes.statusCode).toBe(200);
    const allBody = allRes.json() as { count: number; products: Array<{ productType: string }> };
    expect(allBody.count).toBe(15);

    const camRes = await app.inject({
      method: "GET",
      url: "/api/products?productType=camera",
    });
    expect(camRes.statusCode).toBe(200);
    const camBody = camRes.json() as { count: number; products: Array<{ productType: string }> };
    expect(camBody.count).toBe(8);
    expect(camBody.products.every((p) => p.productType === "camera")).toBe(true);
  });

  it("GET /api/products/:productId returns details or 404", async () => {
    const okRes = await app.inject({
      method: "GET",
      url: "/api/products/prod-cloudcam-lite",
    });
    expect(okRes.statusCode).toBe(200);
    const okBody = okRes.json() as {
      product: { productId: string };
      offers: unknown[];
      directAndTransitiveMandatoryDependencies: unknown[];
    };
    expect(okBody.product.productId).toBe("prod-cloudcam-lite");
    expect(okBody.offers).toHaveLength(2);
    expect(okBody.directAndTransitiveMandatoryDependencies).toHaveLength(2);

    const notFound = await app.inject({
      method: "GET",
      url: "/api/products/does-not-exist",
    });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json().error.code).toBe("PRODUCT_NOT_FOUND");
  });

  it("GET /api/products/:productId/graph returns consistent nodes and relationships", async () => {
    const okRes = await app.inject({
      method: "GET",
      url: "/api/products/prod-mattercam-outdoor/graph?maxDepth=5",
    });
    expect(okRes.statusCode).toBe(200);
    const body = okRes.json() as {
      productId: string;
      nodes: Array<{ elementId: string }>;
      relationships: Array<{ startElementId: string; endElementId: string }>;
    };
    const nodeIds = new Set(body.nodes.map((n) => n.elementId));
    expect(body.nodes.length).toBeGreaterThanOrEqual(3);
    for (const rel of body.relationships) {
      expect(nodeIds.has(rel.startElementId)).toBe(true);
      expect(nodeIds.has(rel.endElementId)).toBe(true);
    }

    const badDepth = await app.inject({
      method: "GET",
      url: "/api/products/prod-mattercam-outdoor/graph?maxDepth=99",
    });
    expect(badDepth.statusCode).toBe(400);
    expect(badDepth.json().error.code).toBe("VALIDATION_ERROR");
  });

  it("POST /api/analyze returns complete and incomplete estimates as 200 and validates inputs", async () => {
    const okRes = await app.inject({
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
    expect(okRes.statusCode).toBe(200);
    const okBody = okRes.json() as {
      baseline: { status: string; totalMinor: number };
      incremental: { status: string; totalMinor: number };
    };
    expect(okBody.baseline.status).toBe("complete");
    expect(okBody.baseline.totalMinor).toBe(40600);
    expect(okBody.incremental.status).toBe("complete");
    expect(okBody.incremental.totalMinor).toBe(36700);

    // Incomplete estimate (EUR mismatch) must still return HTTP 200
    const incompleteRes = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-cloudcam-lite",
        horizonMonths: 36,
        currency: "EUR",
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(incompleteRes.statusCode).toBe(200);
    expect(incompleteRes.json().baseline.status).toBe("currency_mismatch");

    const invalidHorizon = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-cloudcam-lite",
        horizonMonths: 61,
        currency: "USD",
      },
    });
    expect(invalidHorizon.statusCode).toBe(400);
    expect(invalidHorizon.json().error.code).toBe("VALIDATION_ERROR");

    const badOffer = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-cloudcam-lite",
        offerId: "offer-lcp-homedirect",
        horizonMonths: 36,
        currency: "USD",
      },
    });
    expect(badOffer.statusCode).toBe(400);
    expect(badOffer.json().error.code).toBe("OFFER_PRODUCT_MISMATCH");

    const unknownProduct = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "non-existent",
        horizonMonths: 36,
        currency: "USD",
      },
    });
    expect(unknownProduct.statusCode).toBe(404);

    const unknownSetup = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-cloudcam-lite",
        setupId: "non-existent-setup",
        horizonMonths: 36,
        currency: "USD",
      },
    });
    expect(unknownSetup.statusCode).toBe(404);
  });

  it("POST /api/compare compares 2-5 products and GET /api/setups/:setupId returns setup", async () => {
    const cmpRes = await app.inject({
      method: "POST",
      url: "/api/compare",
      payload: {
        products: ["prod-cloudcam-lite", "prod-localcam-pro"],
        setupId: "setup-demo-home",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(cmpRes.statusCode).toBe(200);
    expect(cmpRes.json().baselineRanking.ranked[1].deltaFromLowestMinor).toBe(27700);
    expect(cmpRes.json().incrementalRanking.ranked[1].deltaFromLowestMinor).toBe(23800);

    const tooFew = await app.inject({
      method: "POST",
      url: "/api/compare",
      payload: {
        products: ["prod-cloudcam-lite"],
        horizonMonths: 36,
        currency: "USD",
      },
    });
    expect(tooFew.statusCode).toBe(400);

    const setupRes = await app.inject({
      method: "GET",
      url: "/api/setups/setup-demo-home",
    });
    expect(setupRes.statusCode).toBe(200);
    expect(setupRes.json().ownedProducts[0].product.productId).toBe(
      "prod-proprietary-hub"
    );

    const missingSetup = await app.inject({
      method: "GET",
      url: "/api/setups/missing",
    });
    expect(missingSetup.statusCode).toBe(404);
  });

  it("sanitizes internal errors and handles concurrent analysis requests", async () => {
    const faultyRepo = {
      checkHealth: async () => true,
      getProduct: async () => {
        throw new Error("Native Relate FFI panic at C:\\secret\\path");
      },
    } as unknown as GraphRepository;
    const faultyApp = buildApp({ repo: faultyRepo, logLevel: "silent" });

    const errRes = await faultyApp.inject({
      method: "GET",
      url: "/api/products/prod-cloudcam-lite",
    });
    expect(errRes.statusCode).toBe(500);
    expect(errRes.json()).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
        details: [],
      },
    });
    await faultyApp.close();

    const concurrent = await Promise.all(
      ["prod-cloudcam-lite", "prod-localcam-pro", "prod-mattercam-outdoor"].map(
        (productId) =>
          app.inject({
            method: "POST",
            url: "/api/analyze",
            payload: {
              productId,
              horizonMonths: 36,
              currency: "USD",
              asOf: "2026-12-05T12:00:00Z",
            },
          })
      )
    );
    expect(concurrent.every((r) => r.statusCode === 200)).toBe(true);
  });
});
