import { extractDomFallback } from "./dom-fallback";
import {
  extractFromJsonLdScripts,
  type ExtractedOfferOption,
  type ExtractedProductOption,
} from "./json-ld";

export interface CaptureCandidatePayload {
  pageUrl: string;
  capturedAt: string;
  extractionMethod: "json_ld" | "dom" | "manual";
  product: {
    name: string | null;
    brand: string | null;
    manufacturer: string | null;
    model: string | null;
    mpn: string | null;
    gtin: string | null;
    sku: string | null;
    variant: string | null;
  };
  offer: {
    amountMinor: number | null;
    currency: string | null;
    rawPriceText: string | null;
    availability: string | null;
    sellerName: string | null;
    offerUrl: string | null;
  };
  fieldSources: {
    name?: "json_ld" | "dom" | "manual";
    brand?: "json_ld" | "dom" | "manual";
    model?: "json_ld" | "dom" | "manual";
    price?: "json_ld" | "dom" | "manual";
  };
  userEditedFields: string[];
  warnings: string[];
}

export interface PageExtractionOutcome {
  status: "ok" | "no_product_found" | "unsupported_url";
  pageUrl: string;
  candidate: CaptureCandidatePayload | null;
  variantOptions: ExtractedProductOption[];
  offerOptions: ExtractedOfferOption[];
  warnings: string[];
}

const SENSITIVE_PARAMS = new Set([
  "token",
  "auth",
  "session",
  "sessionid",
  "sid",
  "key",
  "apikey",
  "api_key",
  "secret",
  "email",
  "password",
  "passwd",
  "sig",
  "signature",
  "code",
  "state",
  "access_token",
  "id_token",
]);

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_",
  "tag",
  "psc",
  "srsltid",
  "igshid",
]);

export function sanitizePageUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (parsed.hostname === "chrome.google.com" && parsed.pathname.startsWith("/webstore")) {
      return null;
    }
    if (parsed.hostname === "chromewebstore.google.com") {
      return null;
    }
    parsed.username = "";
    parsed.password = "";
    parsed.hash = "";
    const toDelete: string[] = [];
    parsed.searchParams.forEach((_v, k) => {
      const lower = k.toLowerCase();
      if (
        lower.startsWith("utm_") ||
        lower.startsWith("aff_") ||
        TRACKING_PARAMS.has(lower) ||
        SENSITIVE_PARAMS.has(lower)
      ) {
        toDelete.push(k);
      }
    });
    for (const k of toDelete) parsed.searchParams.delete(k);
    return parsed.toString().slice(0, 1024);
  } catch {
    return null;
  }
}

/**
 * Bounded deterministic product extractor executed ONLY upon explicit user gesture.
 */
export function extractProductFromDocument(
  doc: Document,
  rawPageUrl: string
): PageExtractionOutcome {
  const cleanUrl = sanitizePageUrl(rawPageUrl);
  if (!cleanUrl) {
    return {
      status: "unsupported_url",
      pageUrl: rawPageUrl,
      candidate: null,
      variantOptions: [],
      offerOptions: [],
      warnings: ["RESTRICTED_OR_UNSUPPORTED_URL"],
    };
  }

  const jsonLdScripts = [...doc.querySelectorAll('script[type="application/ld+json"]')]
    .slice(0, 10)
    .map((el) => el.textContent ?? "");

  const jsonLd = extractFromJsonLdScripts(jsonLdScripts);
  const dom = extractDomFallback(doc);
  const warnings = [...new Set([...jsonLd.warnings, ...dom.warnings])];

  // No JSON-LD Product AND no DOM product-specific signals -> treat as non-product page
  const hasStrongDomProductSignal =
    dom.amountMinor !== null ||
    doc.querySelector("[data-product-title]") !== null ||
    doc.querySelector("[data-model]") !== null ||
    doc.querySelector('meta[name="product:model"]') !== null;

  if (jsonLd.products.length === 0 && !hasStrongDomProductSignal) {
    return {
      status: "no_product_found",
      pageUrl: cleanUrl,
      candidate: null,
      variantOptions: [],
      offerOptions: [],
      warnings: [...new Set([...warnings, "NO_PRODUCT_METADATA_FOUND"])],
    };
  }

  const primaryProduct: ExtractedProductOption | null = jsonLd.products[0] ?? null;
  const primaryOffer: ExtractedOfferOption | null =
    primaryProduct?.offers[0] ?? null;

  const isAmbiguous =
    jsonLd.hasVariantAmbiguity ||
    jsonLd.hasAggregateOfferAmbiguity ||
    jsonLd.products.length > 1 ||
    (primaryProduct?.offers.length ?? 0) > 1;

  // Check if DOM price disagrees with JSON-LD price
  if (
    primaryOffer?.amountMinor !== null &&
    primaryOffer?.amountMinor !== undefined &&
    dom.amountMinor !== null &&
    dom.amountMinor !== primaryOffer.amountMinor
  ) {
    warnings.push("INCONSISTENT_JSONLD_AND_DOM_PRICE");
  }

  const name = primaryProduct?.name ?? dom.name;
  const brand = primaryProduct?.brand ?? dom.brand;
  const manufacturer = primaryProduct?.manufacturer ?? dom.manufacturer ?? brand;
  const model = primaryProduct?.model ?? dom.model;
  const amountMinor = isAmbiguous
    ? null
    : (primaryOffer?.amountMinor ?? dom.amountMinor);
  const currency = isAmbiguous
    ? (primaryOffer?.currency ?? dom.currency)
    : (primaryOffer?.currency ?? dom.currency);
  const rawPriceText = primaryOffer?.rawPriceText ?? dom.rawPriceText;

  const extractionMethod: "json_ld" | "dom" =
    primaryProduct !== null ? "json_ld" : "dom";

  const candidate: CaptureCandidatePayload = {
    pageUrl: dom.canonicalUrl ? (sanitizePageUrl(dom.canonicalUrl) ?? cleanUrl) : cleanUrl,
    capturedAt: new Date().toISOString(),
    extractionMethod,
    product: {
      name,
      brand,
      manufacturer,
      model,
      mpn: primaryProduct?.mpn ?? null,
      gtin: primaryProduct?.gtin ?? null,
      sku: primaryProduct?.sku ?? null,
      variant: primaryProduct?.variant ?? null,
    },
    offer: {
      amountMinor,
      currency,
      rawPriceText,
      availability: primaryOffer?.availability ?? null,
      sellerName: primaryOffer?.sellerName ?? null,
      offerUrl: primaryOffer?.offerUrl ? sanitizePageUrl(primaryOffer.offerUrl) : null,
    },
    fieldSources: {
      name: primaryProduct?.name ? "json_ld" : dom.name ? "dom" : undefined,
      brand: primaryProduct?.brand ? "json_ld" : dom.brand ? "dom" : undefined,
      model: primaryProduct?.model ? "json_ld" : dom.model ? "dom" : undefined,
      price:
        primaryOffer?.amountMinor !== null && primaryOffer?.amountMinor !== undefined
          ? "json_ld"
          : dom.amountMinor !== null
            ? "dom"
            : undefined,
    },
    userEditedFields: [],
    warnings: [...new Set(warnings)],
  };

  return {
    status: "ok",
    pageUrl: cleanUrl,
    candidate,
    variantOptions: jsonLd.products,
    offerOptions: primaryProduct?.offers ?? [],
    warnings: candidate.warnings,
  };
}
