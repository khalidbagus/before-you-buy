import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_CATALOG } from "../data/catalog/demo-catalog.js";
import { buildApp } from "../src/api/app.js";
import { RelateDatabaseHandle } from "../src/graph/database.js";
import { RelateGraphRepository } from "../src/graph/relate/relate-graph-repository.js";

describe("Fastify M5 API Enhancements & Static SPA Serving", () => {
  let app: FastifyInstance;
  let db: RelateDatabaseHandle;
  let repo: RelateGraphRepository;
  let tempStaticDir: string;

  beforeAll(async () => {
    tempStaticDir = fs.mkdtempSync(path.join(os.tmpdir(), "byb-static-"));
    fs.writeFileSync(
      path.join(tempStaticDir, "index.html"),
      "<!doctype html><html><body><div id='root'>SPA</div></body></html>",
      "utf-8"
    );

    db = RelateDatabaseHandle.open(":memory:");
    repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    app = buildApp({ repo, logLevel: "silent", staticDir: tempStaticDir });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    fs.rmSync(tempStaticDir, { recursive: true, force: true });
  });

  it("GET /api/products returns lowestOfferSummary in a single query", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/products?productType=camera",
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      products: Array<{
        productId: string;
        lowestOfferSummary: {
          offerId: string;
          amountMinor: number;
          currency: string;
        } | null;
      }>;
    };

    const byId = new Map(body.products.map((p) => [p.productId, p]));
    expect(byId.get("prod-cloudcam-lite")?.lowestOfferSummary?.amountMinor).toBe(7900);
    expect(byId.get("prod-localcam-pro")?.lowestOfferSummary?.amountMinor).toBe(12900);
    expect(byId.get("prod-mattercam-outdoor")?.lowestOfferSummary?.amountMinor).toBe(14900);
    expect(byId.get("prod-secureview-battery")?.lowestOfferSummary?.amountMinor).toBe(11900);
    expect(body.products.every((p) => p.lowestOfferSummary !== null)).toBe(true);

    // Unpriced product cleanly returns lowestOfferSummary: null
    await db.queryAsync(
      `MERGE (p:Product {productId: 'prod-unpriced-cam', name: 'UnpricedCam', manufacturer: 'Demo', model: 'UP-1', productType: 'camera', category: 'smart_home_security_camera', region: 'US', dataClassification: 'illustrative', catalogCoverage: 'complete_illustrative', createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z'})`
    );
    const withUnpriced = await app.inject({
      method: "GET",
      url: "/api/products?productType=camera",
    });
    const byIdUnpriced = new Map(
      (withUnpriced.json() as { products: Array<{ productId: string; lowestOfferSummary: unknown }> }).products.map(
        (p) => [p.productId, p]
      )
    );
    expect(byIdUnpriced.get("prod-unpriced-cam")?.lowestOfferSummary).toBeNull();
  });

  it("GET /api/products/prod-mattercam-outdoor/graph?maxDepth=5&view=evidence returns downstream requirements & sources with no dangling edges", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/products/prod-mattercam-outdoor/graph?maxDepth=5&view=evidence",
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      productId: string;
      view: string;
      nodes: Array<{
        elementId: string;
        labels: string[];
        properties: Record<string, unknown>;
      }>;
      relationships: Array<{
        elementId: string;
        type: string;
        startElementId: string;
        endElementId: string;
      }>;
    };

    expect(body.productId).toBe("prod-mattercam-outdoor");
    expect(body.view).toBe("evidence");

    const nodeIds = new Set(body.nodes.map((n) => n.elementId));
    for (const rel of body.relationships) {
      expect(nodeIds.has(rel.startElementId)).toBe(true);
      expect(nodeIds.has(rel.endElementId)).toBe(true);
    }

    const canonicalIds = new Set(
      body.nodes.flatMap((n) =>
        [
          n.properties.productId,
          n.properties.requirementId,
          n.properties.assertionId,
          n.properties.sourceId,
        ].filter((v): v is string => typeof v === "string")
      )
    );

    expect(canonicalIds.has("prod-mattercam-outdoor")).toBe(true);
    expect(canonicalIds.has("prod-matter-bridge")).toBe(true);
    expect(canonicalIds.has("ra-mb-ethernet")).toBe(true);
    expect(canonicalIds.has("req-ethernet-port")).toBe(true);
    expect(canonicalIds.has("src-demo-catalog-v1")).toBe(true);
  });

  it("serves SPA index.html on deep routes and returns 404 JSON on unknown /api routes or missing assets", async () => {
    for (const route of ["/compare", "/setup", "/explore", "/products/prod-cloudcam-lite"]) {
      const res = await app.inject({ method: "GET", url: route });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toContain("text/html");
      expect(res.body).toContain("<div id='root'>SPA</div>");
    }

    const apiMissing = await app.inject({ method: "GET", url: "/api/nonexistent" });
    expect(apiMissing.statusCode).toBe(404);
    expect(apiMissing.headers["content-type"]).toContain("application/json");

    const assetMissing = await app.inject({ method: "GET", url: "/assets/missing.js" });
    expect(assetMissing.statusCode).toBe(404);
  });
});
