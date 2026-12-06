import { beforeAll, describe, expect, it } from "vitest";
import { DEMO_CATALOG } from "../data/catalog/demo-catalog.js";
import {
  type CatalogProductIdentityRecord,
  resolveProductIdentity,
} from "../src/domain/identity/resolve-identity.js";
import { RelateDatabaseHandle } from "../src/graph/database.js";
import { RelateGraphRepository } from "../src/graph/relate/relate-graph-repository.js";

describe("M6 Deterministic Product Identity Resolution (§23 B)", () => {
  let db: RelateDatabaseHandle;
  let repo: RelateGraphRepository;
  let catalogRecords: CatalogProductIdentityRecord[];

  beforeAll(async () => {
    db = RelateDatabaseHandle.open(":memory:");
    repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    catalogRecords = await repo.listProductIdentityRecords();
  });

  it("establishes exact_match via manufacturer + model against live Relate catalog", () => {
    const res = resolveProductIdentity(
      {
        name: "CloudCam Lite",
        brand: "FictionalSense Labs",
        manufacturer: "FictionalSense Labs",
        model: "CCL-100",
        mpn: null,
        gtin: null,
        sku: "HD-CCL-100",
        variant: null,
        sellerName: "HomeDirect Demo",
      },
      catalogRecords
    );

    expect(res.matchStatus).toBe("exact_match");
    expect(res.matchedProductId).toBe("prod-cloudcam-lite");
    expect(res.matchReasons).toContain("manufacturer_and_model_match");
  });

  it("preserves leading zeros in GTIN matches and distinguishes variants cleanly", () => {
    const baseProduct = catalogRecords.find(
      (r) => r.product.productId === "prod-cloudcam-lite"
    )!;
    const withGtin: CatalogProductIdentityRecord[] = [
      {
        ...baseProduct,
        gtins: ["0012345678905"],
      },
    ];

    const exactGtin = resolveProductIdentity(
      {
        name: "Some Retailer Title",
        brand: null,
        manufacturer: null,
        model: null,
        mpn: null,
        gtin: "0012345678905",
        sku: null,
        variant: "Standard",
        sellerName: null,
      },
      withGtin
    );
    expect(exactGtin.matchStatus).toBe("exact_match");
    expect(exactGtin.matchReasons).toContain("gtin_match");

    // Variant conflict prevents auto exact_match
    const wrongVariant = resolveProductIdentity(
      {
        name: "CloudCam Lite",
        brand: "FictionalSense Labs",
        manufacturer: "FictionalSense Labs",
        model: "CCL-100",
        mpn: null,
        gtin: null,
        sku: null,
        variant: "Outdoor Weatherproof",
        sellerName: null,
      },
      withGtin
    );
    expect(wrongVariant.matchStatus).toBe("possible_match");
    expect(wrongVariant.matchedProductId).toBeNull();
    expect(wrongVariant.warnings).toContain("VARIANT_CONFIRMATION_REQUIRED");
  });

  it("downgrades name-only or merchant-scoped SKU-only signals to possible_match, never exact_match", () => {
    const nameOnly = resolveProductIdentity(
      {
        name: "CloudCam Lite",
        brand: null,
        manufacturer: null,
        model: null,
        mpn: null,
        gtin: null,
        sku: null,
        variant: null,
        sellerName: null,
      },
      catalogRecords
    );
    expect(nameOnly.matchStatus).toBe("possible_match");
    expect(nameOnly.matchedProductId).toBeNull();
    expect(nameOnly.candidates[0]?.productId).toBe("prod-cloudcam-lite");

    const skuOnly = resolveProductIdentity(
      {
        name: null,
        brand: null,
        manufacturer: null,
        model: null,
        mpn: null,
        gtin: null,
        sku: "HD-CCL-100",
        variant: null,
        sellerName: "HomeDirect Demo",
      },
      catalogRecords
    );
    expect(skuOnly.matchStatus).toBe("possible_match");
    expect(skuOnly.matchedProductId).toBeNull();
    expect(skuOnly.candidates[0]?.matchReasons).toContain("merchant_sku_match");
  });

  it("rejects conflicting model identifiers and flags duplicate strong identifier ambiguity", () => {
    const conflicting = resolveProductIdentity(
      {
        name: "CloudCam Lite",
        brand: "FictionalSense Labs",
        manufacturer: "FictionalSense Labs",
        model: "WRONG-999",
        mpn: null,
        gtin: null,
        sku: null,
        variant: null,
        sellerName: null,
      },
      catalogRecords
    );
    expect(conflicting.matchStatus).toBe("possible_match");
    expect(conflicting.matchedProductId).toBeNull();
    expect(conflicting.warnings).toContain("CONFLICTING_PRODUCT_IDENTIFIERS");

    // Duplicate strong identifier across two records must report ambiguity instead of guessing
    const baseProduct = catalogRecords.find(
      (r) => r.product.productId === "prod-cloudcam-lite"
    )!;
    const secondProduct = catalogRecords.find(
      (r) => r.product.productId === "prod-localcam-pro"
    )!;
    const duplicatedGtin: CatalogProductIdentityRecord[] = [
      { ...baseProduct, gtins: ["0099988877766"] },
      { ...secondProduct, gtins: ["0099988877766"] },
    ];
    const dupRes = resolveProductIdentity(
      {
        name: "Ambiguous Camera",
        brand: null,
        manufacturer: null,
        model: null,
        mpn: null,
        gtin: "0099988877766",
        sku: null,
        variant: null,
        sellerName: null,
      },
      duplicatedGtin
    );
    expect(dupRes.matchStatus).toBe("possible_match");
    expect(dupRes.matchedProductId).toBeNull();
    expect(dupRes.warnings).toContain("MULTIPLE_STRONG_IDENTIFIER_CANDIDATES");
    expect(dupRes.candidates).toHaveLength(2);
  });

  it("never silently matches an external commercial camera to fictional catalog fixtures", () => {
    const commercial = resolveProductIdentity(
      {
        name: "RingCam Pro X900",
        brand: "ShieldHome Commercial",
        manufacturer: "ShieldHome Commercial",
        model: "RCX-900",
        mpn: "RCX-900",
        gtin: "0012345678905",
        sku: "SH-RCX-900",
        variant: null,
        sellerName: "Demo Retail",
      },
      catalogRecords
    );

    expect(commercial.matchStatus).toBe("unmatched");
    expect(commercial.matchedProductId).toBeNull();
    expect(commercial.candidates).toEqual([]);
    expect(commercial.explanation).toBe(
      "This product is not yet in the BeforeYouBuy knowledge catalog."
    );
  });
});
