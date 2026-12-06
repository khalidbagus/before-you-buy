import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sanitizePageUrl } from "../../extension/src/capture/extract-product";
import { extractFromJsonLdScripts } from "../../extension/src/capture/json-ld";
import { normalizeExtensionPrice } from "../../extension/src/capture/normalize-price";

function extractJsonLdScriptsFromHtml(html: string): string[] {
  const matches: string[] = [];
  const regex = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(html)) !== null) {
    matches.push(m[1] ?? "");
  }
  return matches;
}

describe("M6 Extension Extraction Pipeline Unit Tests (§23 A)", () => {
  it("extracts valid Product + Brand object + nested Offer + GTIN with leading zeros", () => {
    const scripts = [
      JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Product",
        name: "CloudCam Lite",
        brand: { "@type": "Brand", name: "FictionalSense Labs" },
        model: "CCL-100",
        gtin13: "0012345678905",
        offers: {
          "@type": "Offer",
          price: "79.00",
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
          seller: { "@type": "Organization", name: "HomeDirect Demo" },
        },
      }),
    ];

    const res = extractFromJsonLdScripts(scripts);
    expect(res.products).toHaveLength(1);
    const first = res.products[0]!;
    expect(first.name).toBe("CloudCam Lite");
    expect(first.brand).toBe("FictionalSense Labs");
    expect(first.model).toBe("CCL-100");
    expect(first.gtin).toBe("0012345678905");
    expect(first.offers[0]!.amountMinor).toBe(7900);
    expect(first.offers[0]!.currency).toBe("USD");
  });

  it("handles top-level arrays and @graph structures with @id references", () => {
    const topLevelArray = JSON.stringify([
      { "@type": "BreadcrumbList" },
      {
        "@type": "Product",
        name: "LocalCam Pro",
        brand: "OpenVault Hardware",
        model: "LCP-300",
        offers: { "@type": "Offer", price: 129, priceCurrency: "USD" },
      },
    ]);
    const topRes = extractFromJsonLdScripts([topLevelArray]);
    expect(topRes.products[0]!.name).toBe("LocalCam Pro");
    expect(topRes.products[0]!.offers[0]!.amountMinor).toBe(12900);

    const graphHtml = fs.readFileSync(
      path.resolve("tests/fixtures/retailers/graph-array.html"),
      "utf-8"
    );
    const graphRes = extractFromJsonLdScripts(
      extractJsonLdScriptsFromHtml(graphHtml)
    );
    expect(graphRes.products).toHaveLength(1);
    expect(graphRes.products[0]!.name).toBe("MatterCam Outdoor");
    expect(graphRes.products[0]!.brand).toBe("MeshVision Demo");
    expect(graphRes.products[0]!.model).toBe("MCO-410");
    expect(graphRes.products[0]!.offers[0]!.amountMinor).toBe(14900);
  });

  it("detects multiple offers, ProductGroup variant ambiguity, and AggregateOffer ambiguity", () => {
    const multiHtml = fs.readFileSync(
      path.resolve("tests/fixtures/retailers/multi-offer.html"),
      "utf-8"
    );
    const multiRes = extractFromJsonLdScripts(
      extractJsonLdScriptsFromHtml(multiHtml)
    );
    expect(multiRes.products[0]!.offers).toHaveLength(2);
    expect(multiRes.warnings).toContain("MULTIPLE_OFFERS_DETECTED");

    const variantHtml = fs.readFileSync(
      path.resolve("tests/fixtures/retailers/variant-ambiguous.html"),
      "utf-8"
    );
    const varRes = extractFromJsonLdScripts(
      extractJsonLdScriptsFromHtml(variantHtml)
    );
    expect(varRes.hasVariantAmbiguity).toBe(true);
    expect(varRes.hasAggregateOfferAmbiguity).toBe(true);
    expect(varRes.products).toHaveLength(2);
    expect(varRes.warnings).toContain("PRODUCT_GROUP_VARIANTS_AMBIGUOUS");
  });

  it("handles malformed JSON-LD and oversized payloads safely without crashing", () => {
    const malformedHtml = fs.readFileSync(
      path.resolve("tests/fixtures/retailers/malformed-jsonld.html"),
      "utf-8"
    );
    const malRes = extractFromJsonLdScripts(
      extractJsonLdScriptsFromHtml(malformedHtml)
    );
    expect(malRes.products).toHaveLength(0);
    expect(malRes.warnings).toContain("MALFORMED_JSON_LD");

    const hugeScript = "x".repeat(120_000);
    const truncatedRes = extractFromJsonLdScripts([hugeScript]);
    expect(truncatedRes.warnings).toContain("JSON_LD_PAYLOAD_TRUNCATED");
  });

  it("handles promo fixture, missing price/currency, and exact decimal minor-unit conversion", () => {
    const promoHtml = fs.readFileSync(
      path.resolve("tests/fixtures/retailers/cloudcam-lite-promo-75.html"),
      "utf-8"
    );
    const promoRes = extractFromJsonLdScripts(
      extractJsonLdScriptsFromHtml(promoHtml)
    );
    expect(promoRes.products[0]!.offers[0]!.amountMinor).toBe(7500);

    // Exact decimal scaling without binary float error (e.g. 19.99 * 100 in float is 1998.9999999999998)
    expect(normalizeExtensionPrice("$19.99").amountMinor).toBe(1999);
    expect(normalizeExtensionPrice("79.00", "USD").amountMinor).toBe(7900);
    expect(normalizeExtensionPrice("1,299.50", "USD").amountMinor).toBe(129950);

    // Missing currency & negative/range rejections
    const missingCur = normalizeExtensionPrice("79.00", null);
    expect(missingCur.amountMinor).toBeNull();
    expect(missingCur.warnings).toContain("MISSING_CURRENCY");

    const neg = normalizeExtensionPrice("-10.00", "USD");
    expect(neg.amountMinor).toBeNull();
    expect(neg.warnings).toContain("NEGATIVE_PRICE_REJECTED");

    const range = normalizeExtensionPrice("$79 - $99");
    expect(range.amountMinor).toBeNull();
    expect(range.warnings).toContain("PRICE_RANGE_AMBIGUOUS");
  });

  it("sanitizes HTTP(S) URLs and rejects chrome://, Web Store, and non-HTTP schemes", () => {
    expect(
      sanitizePageUrl("http://127.0.0.1:3000/fixtures/retailers/cloudcam-lite.html?utm_source=x#sec")
    ).toBe("http://127.0.0.1:3000/fixtures/retailers/cloudcam-lite.html");

    expect(sanitizePageUrl("chrome://extensions")).toBeNull();
    expect(sanitizePageUrl("https://chromewebstore.google.com/detail/xyz")).toBeNull();
    expect(sanitizePageUrl("javascript:alert(1)")).toBeNull();
  });
});
