import { normalizeExtensionPrice } from "./normalize-price";

export interface ExtractedOfferOption {
  amountMinor: number | null;
  currency: string | null;
  rawPriceText: string | null;
  availability: string | null;
  sellerName: string | null;
  offerUrl: string | null;
}

export interface ExtractedProductOption {
  name: string | null;
  brand: string | null;
  manufacturer: string | null;
  model: string | null;
  mpn: string | null;
  gtin: string | null;
  sku: string | null;
  variant: string | null;
  offers: ExtractedOfferOption[];
}

export interface JsonLdExtractionResult {
  products: ExtractedProductOption[];
  hasVariantAmbiguity: boolean;
  hasAggregateOfferAmbiguity: boolean;
  warnings: string[];
}

const MAX_SCRIPTS = 10;
const MAX_SCRIPT_CHARS = 100_000;

function asString(val: unknown, maxLen = 240): string | null {
  if (typeof val === "string") {
    const t = val.trim();
    return t.length > 0 ? t.slice(0, maxLen) : null;
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    return String(val).slice(0, maxLen);
  }
  return null;
}

function hasType(node: Record<string, unknown>, targetType: string): boolean {
  const t = node["@type"];
  if (typeof t === "string") {
    return t === targetType || t.endsWith(`/${targetType}`);
  }
  if (Array.isArray(t)) {
    return t.some(
      (entry) =>
        typeof entry === "string" &&
        (entry === targetType || entry.endsWith(`/${targetType}`))
    );
  }
  return false;
}

function indexIds(
  value: unknown,
  byId: Map<string, Record<string, unknown>>,
  depth = 0
): void {
  if (depth > 16 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 100)) {
      indexIds(item, byId, depth + 1);
    }
    return;
  }
  const obj = value as Record<string, unknown>;
  if (typeof obj["@id"] === "string" && Object.keys(obj).length > 1) {
    byId.set(obj["@id"], obj);
  }
  for (const v of Object.values(obj)) {
    indexIds(v, byId, depth + 1);
  }
}

function deref(
  val: unknown,
  byId: Map<string, Record<string, unknown>>
): Record<string, unknown> | null {
  if (!val || typeof val !== "object" || Array.isArray(val)) return null;
  const obj = val as Record<string, unknown>;
  if (typeof obj["@id"] === "string" && Object.keys(obj).length <= 2) {
    return byId.get(obj["@id"]) ?? obj;
  }
  return obj;
}

function resolveNameField(
  val: unknown,
  byId: Map<string, Record<string, unknown>>
): string | null {
  if (typeof val === "string") return asString(val, 128);
  const obj = deref(val, byId);
  if (!obj) return null;
  return asString(obj.name, 128);
}

function extractOffer(
  rawOffer: unknown,
  byId: Map<string, Record<string, unknown>>,
  warnings: string[]
): { offer: ExtractedOfferOption | null; isAggregate: boolean } {
  const obj = deref(rawOffer, byId);
  if (!obj) return { offer: null, isAggregate: false };

  if (hasType(obj, "AggregateOffer")) {
    warnings.push("AGGREGATE_OFFER_AMBIGUOUS");
    const cur = asString(obj.priceCurrency, 8);
    const low = asString(obj.lowPrice, 32);
    const high = asString(obj.highPrice, 32);
    return {
      offer: {
        amountMinor: null,
        currency: cur,
        rawPriceText: low && high ? `${low} - ${high}` : low,
        availability: null,
        sellerName: null,
        offerUrl: asString(obj.url, 1024),
      },
      isAggregate: true,
    };
  }

  const cur = asString(obj.priceCurrency, 8);
  const rawPrice =
    obj.price !== undefined
      ? (typeof obj.price === "number" || typeof obj.price === "string" ? obj.price : null)
      : null;

  const norm = normalizeExtensionPrice(rawPrice, cur);
  warnings.push(...norm.warnings);

  const availRaw = asString(obj.availability, 128);
  const availability = availRaw
    ? availRaw.replace(/^https?:\/\/schema\.org\//i, "")
    : null;

  return {
    offer: {
      amountMinor: norm.amountMinor,
      currency: norm.currency,
      rawPriceText: norm.rawText,
      availability,
      sellerName: resolveNameField(obj.seller, byId),
      offerUrl: asString(obj.url, 1024),
    },
    isAggregate: false,
  };
}

function extractProductNode(
  node: Record<string, unknown>,
  byId: Map<string, Record<string, unknown>>,
  warnings: string[]
): { product: ExtractedProductOption; isAggregate: boolean } {
  const rawOffers = Array.isArray(node.offers)
    ? node.offers.slice(0, 10)
    : node.offers
      ? [node.offers]
      : [];

  const parsedOffers: ExtractedOfferOption[] = [];
  let sawAggregate = false;

  for (const raw of rawOffers) {
    const res = extractOffer(raw, byId, warnings);
    if (res.isAggregate) sawAggregate = true;
    if (res.offer) parsedOffers.push(res.offer);
  }

  if (parsedOffers.length > 1) {
    warnings.push("MULTIPLE_OFFERS_DETECTED");
  }

  const gtin =
    asString(node.gtin, 64) ??
    asString(node.gtin14, 64) ??
    asString(node.gtin13, 64) ??
    asString(node.gtin12, 64) ??
    asString(node.gtin8, 64) ??
    asString(node.upc, 64) ??
    asString(node.ean, 64);

  const brand = resolveNameField(node.brand, byId);
  const manufacturer = resolveNameField(node.manufacturer, byId) ?? brand;

  return {
    product: {
      name: asString(node.name, 240),
      brand,
      manufacturer,
      model: asString(node.model, 128),
      mpn: asString(node.mpn, 128),
      gtin,
      sku: asString(node.sku, 128),
      variant: asString(node.variant, 128),
      offers: parsedOffers,
    },
    isAggregate: sawAggregate,
  };
}

export function extractFromJsonLdScripts(rawScripts: string[]): JsonLdExtractionResult {
  const warnings: string[] = [];
  const products: ExtractedProductOption[] = [];
  let hasVariantAmbiguity = false;
  let hasAggregateOfferAmbiguity = false;

  for (const scriptText of rawScripts.slice(0, MAX_SCRIPTS)) {
    const bounded = scriptText.trim();
    if (!bounded) continue;
    if (bounded.length > MAX_SCRIPT_CHARS) {
      warnings.push("JSON_LD_PAYLOAD_TRUNCATED");
      continue;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(bounded);
    } catch {
      warnings.push("MALFORMED_JSON_LD");
      continue;
    }

    const byId = new Map<string, Record<string, unknown>>();
    indexIds(parsed, byId);

    const nodesToScan: Record<string, unknown>[] = [];
    const queue: unknown[] = [parsed];
    let scanned = 0;

    while (queue.length > 0 && scanned < 100) {
      scanned += 1;
      const item = queue.shift();
      if (!item || typeof item !== "object") continue;
      if (Array.isArray(item)) {
        queue.push(...item.slice(0, 50));
        continue;
      }
      const obj = item as Record<string, unknown>;
      if (Array.isArray(obj["@graph"])) {
        queue.push(...obj["@graph"].slice(0, 50));
      }
      nodesToScan.push(obj);
    }

    for (const obj of nodesToScan) {
      if (hasType(obj, "ProductGroup")) {
        hasVariantAmbiguity = true;
        warnings.push("PRODUCT_GROUP_VARIANTS_AMBIGUOUS");
        if (obj.offers) {
          const groupNode = extractProductNode(obj, byId, warnings);
          if (groupNode.isAggregate) hasAggregateOfferAmbiguity = true;
        }
        if (Array.isArray(obj.hasVariant)) {
          for (const rawVar of obj.hasVariant.slice(0, 10)) {
            const varObj = deref(rawVar, byId);
            if (varObj) {
              const extracted = extractProductNode(varObj, byId, warnings);
              if (!extracted.product.brand) {
                extracted.product.brand = resolveNameField(obj.brand, byId);
              }
              if (!extracted.product.manufacturer) {
                extracted.product.manufacturer = extracted.product.brand;
              }
              products.push(extracted.product);
              if (extracted.isAggregate) hasAggregateOfferAmbiguity = true;
            }
          }
        }
        continue;
      }

      if (hasType(obj, "Product")) {
        const extracted = extractProductNode(obj, byId, warnings);
        if (extracted.isAggregate) hasAggregateOfferAmbiguity = true;
        products.push(extracted.product);
      }
    }
  }

  if (products.length > 1) {
    warnings.push("MULTIPLE_PRODUCT_CANDIDATES");
  }

  return {
    products,
    hasVariantAmbiguity,
    hasAggregateOfferAmbiguity,
    warnings: [...new Set(warnings)],
  };
}
