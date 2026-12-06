import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_CATALOG } from "../data/catalog/demo-catalog.js";
import { buildApp } from "../src/api/app.js";
import { RelateDatabaseHandle } from "../src/graph/database.js";
import { RelateGraphRepository } from "../src/graph/relate/relate-graph-repository.js";

describe("M6 Capture API, Origin Security & Captured Root Offer Analysis (§23 C, D)", () => {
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

  it("resolves exact_match, possible_match, and unmatched without mutating Relate catalog", async () => {
    const statsBefore = await repo.getCatalogStats();

    const exactRes = await app.inject({
      method: "POST",
      url: "/api/capture",
      headers: {
        "content-type": "application/json",
        origin: "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
      },
      payload: {
        pageUrl:
          "http://127.0.0.1:3000/fixtures/retailers/cloudcam-lite.html?utm_source=test#top",
        capturedAt: "2026-12-05T12:00:00Z",
        extractionMethod: "json_ld",
        product: {
          name: "CloudCam Lite",
          brand: "FictionalSense Labs",
          manufacturer: "FictionalSense Labs",
          model: "CCL-100",
          mpn: null,
          gtin: null,
          sku: "HD-CCL-100",
          variant: null,
        },
        offer: {
          amountMinor: 7900,
          currency: "USD",
          rawPriceText: "79.00",
          availability: "InStock",
          sellerName: "HomeDirect Demo",
          offerUrl: "javascript:alert(1)",
        },
        warnings: [],
      },
    });

    expect(exactRes.statusCode).toBe(200);
    expect(exactRes.headers["access-control-allow-origin"]).toBe(
      "chrome-extension://abcdefghijklmnopabcdefghijklmnop"
    );
    const exactBody = exactRes.json();
    expect(exactBody.matchStatus).toBe("exact_match");
    expect(exactBody.matchedProductId).toBe("prod-cloudcam-lite");
    expect(exactBody.analysisAvailable).toBe(true);
    expect(exactBody.captureMetadata.pageUrl).toBe(
      "http://127.0.0.1:3000/fixtures/retailers/cloudcam-lite.html"
    );
    expect(exactBody.capturedOffer.offerUrl).toBeNull();
    expect(exactBody.capturedOffer.provenance).toBe("captured_listing");
    expect(exactBody.capturedOffer.verified).toBe(false);
    expect(exactBody.warnings).toContain("OFFER_URL_STRIPPED:UNSUPPORTED_URL_SCHEME");

    const possibleRes = await app.inject({
      method: "POST",
      url: "/api/capture",
      headers: { "content-type": "application/json" },
      payload: {
        pageUrl: "http://127.0.0.1:3000/fixtures/retailers/dom-only.html",
        capturedAt: "2026-12-05T12:00:00Z",
        extractionMethod: "dom",
        product: {
          name: "CloudCam Lite",
          brand: null,
          manufacturer: null,
          model: null,
          mpn: null,
          gtin: null,
          sku: null,
          variant: null,
        },
        offer: {
          amountMinor: null,
          currency: null,
          availability: null,
          sellerName: null,
          offerUrl: null,
        },
        warnings: [],
      },
    });
    expect(possibleRes.statusCode).toBe(200);
    expect(possibleRes.json().matchStatus).toBe("possible_match");
    expect(possibleRes.json().analysisAvailable).toBe(false);
    expect(possibleRes.json().warnings).toContain("MISSING_CAPTURED_PRICE");

    const unmatchedRes = await app.inject({
      method: "POST",
      url: "/api/capture",
      headers: { "content-type": "application/json" },
      payload: {
        pageUrl: "http://127.0.0.1:3000/fixtures/retailers/unmatched-commercial.html",
        capturedAt: "2026-12-05T12:00:00Z",
        extractionMethod: "json_ld",
        product: {
          name: "RingCam Pro X900",
          brand: "ShieldHome Commercial",
          manufacturer: "ShieldHome Commercial",
          model: "RCX-900",
          mpn: null,
          gtin: "0012345678905",
          sku: null,
          variant: null,
        },
        offer: {
          amountMinor: 19999,
          currency: "USD",
          availability: "InStock",
          sellerName: "Demo Retail",
          offerUrl: null,
        },
        warnings: [],
      },
    });
    expect(unmatchedRes.statusCode).toBe(200);
    expect(unmatchedRes.json().matchStatus).toBe("unmatched");
    expect(unmatchedRes.json().explanation).toBe(
      "This product is not yet in the BeforeYouBuy knowledge catalog."
    );

    const statsAfter = await repo.getCatalogStats();
    expect(statsAfter).toEqual(statsBefore);
  });

  it("rejects disallowed origins, invalid content-types, unsafe URLs, and malformed amounts", async () => {
    const badOrigin = await app.inject({
      method: "POST",
      url: "/api/capture",
      headers: {
        "content-type": "application/json",
        origin: "https://evil-retailer.example",
      },
      payload: {},
    });
    expect(badOrigin.statusCode).toBe(403);
    expect(badOrigin.json().error.code).toBe("FORBIDDEN_ORIGIN");

    const badMime = await app.inject({
      method: "POST",
      url: "/api/capture",
      headers: { "content-type": "text/plain" },
      payload: "raw",
    });
    expect(badMime.statusCode).toBe(415);

    const badUrl = await app.inject({
      method: "POST",
      url: "/api/capture",
      headers: { "content-type": "application/json" },
      payload: {
        pageUrl: "chrome://extensions",
        capturedAt: "2026-12-05T12:00:00Z",
        extractionMethod: "manual",
        product: { name: "Test" },
        offer: {},
      },
    });
    expect(badUrl.statusCode).toBe(400);
    expect(badUrl.json().error.code).toBe("INVALID_CAPTURE_URL");

    const badAmount = await app.inject({
      method: "POST",
      url: "/api/capture",
      headers: { "content-type": "application/json" },
      payload: {
        pageUrl: "http://127.0.0.1:3000/fixtures/retailers/cloudcam-lite.html",
        capturedAt: "2026-12-05T12:00:00Z",
        extractionMethod: "manual",
        product: { name: "Test" },
        offer: { amountMinor: -100, currency: "USD" },
      },
    });
    expect(badAmount.statusCode).toBe(400);
  });

  it("applies captured $75 root offer (40200 TCO) while preserving catalog $79 reference (40600 TCO)", async () => {
    const capturedRes = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-cloudcam-lite",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
        capturedRootOffer: {
          amountMinor: 7500,
          currency: "USD",
          sellerName: "SmartDepot Demo",
          pageUrl:
            "http://127.0.0.1:3000/fixtures/retailers/cloudcam-lite-promo-75.html",
          extractionMethod: "json_ld",
          userEdited: false,
        },
      },
    });
    expect(capturedRes.statusCode).toBe(200);
    const body = capturedRes.json();
    expect(body.baseline.status).toBe("complete");
    expect(body.baseline.totalMinor).toBe(40200); // 7500 + 3900 + 28800
    expect(body.capturedRootOfferApplied.capturedAmountMinor).toBe(7500);
    expect(body.capturedRootOfferApplied.catalogLowestAmountMinor).toBe(7900);
    expect(body.capturedRootOfferApplied.verified).toBe(false);

    // Catalog-only analysis remains strictly 40600
    const catalogRes = await app.inject({
      method: "POST",
      url: "/api/analyze",
      payload: {
        productId: "prod-cloudcam-lite",
        horizonMonths: 36,
        currency: "USD",
        asOf: "2026-12-05T12:00:00Z",
      },
    });
    expect(catalogRes.statusCode).toBe(200);
    expect(catalogRes.json().baseline.totalMinor).toBe(40600);
  });
});
