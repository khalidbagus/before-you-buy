import type {
  CatalogContext,
  DataClassification,
  ProductConfiguration,
  ProductNode,
} from "../../graph/types/graph.js";

export interface CatalogOfferIdentityHint {
  offerId: string;
  sellerSku: string;
  merchantName: string;
}

export interface CatalogProductIdentityRecord {
  product: ProductNode;
  gtins?: string[];
  mpns?: string[];
  aliases?: string[];
  offers: CatalogOfferIdentityHint[];
}

export interface IdentitySignalInput {
  name: string | null;
  brand: string | null;
  manufacturer: string | null;
  model: string | null;
  mpn: string | null;
  gtin: string | null;
  sku: string | null;
  variant: string | null;
  sellerName: string | null;
}

export interface IdentityMatchCandidate {
  productId: string;
  name: string;
  manufacturer: string;
  model: string;
  variant: string | null;
  productConfiguration?: ProductConfiguration | null;
  catalogContext?: CatalogContext;
  dataClassification: DataClassification;
  matchStrength: "strong" | "weak";
  matchReasons: string[];
}

export interface IdentityResolutionResult {
  matchStatus: "exact_match" | "possible_match" | "unmatched";
  matchedProductId: string | null;
  matchReasons: string[];
  candidates: IdentityMatchCandidate[];
  warnings: string[];
  explanation: string;
}

function normText(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.trim().replace(/\s+/g, " ").toLowerCase();
  return cleaned.length > 0 ? cleaned : null;
}

function normToken(value: string | null | undefined): string | null {
  if (!value) return null;
  // Preserve leading zeros and meaningful model dashes/suffixes; normalize spacing/casing
  const cleaned = value.trim().replace(/\s+/g, "").toLowerCase();
  return cleaned.length > 0 ? cleaned : null;
}

function normGtin(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/[\s-]+/g, "");
  return /^\d{8,14}$/.test(digits) ? digits : null;
}

function brandMatches(
  capturedBrand: string | null,
  capturedManufacturer: string | null,
  catalogManufacturer: string
): boolean {
  const catMfg = normText(catalogManufacturer);
  if (!catMfg) return false;
  const candidates = [normText(capturedBrand), normText(capturedManufacturer)].filter(
    (v): v is string => v !== null
  );
  if (candidates.length === 0) return false;
  return candidates.some((c) => c === catMfg);
}

function detectCapturedConfiguration(
  name: string | null,
  variant: string | null
): "starter_kit" | "addon_camera" | null {
  const combined = `${name ?? ""} ${variant ?? ""}`.toLowerCase();
  if (
    /\b(?:2|3|4)[-\s]?cam(?:era)?(?:\s+kit)?\b/.test(combined) ||
    /\bstarter\s+kit\b/.test(combined) ||
    /\bwith\s+homebase\b/.test(combined) ||
    /\bcamera\s+kit\b/.test(combined)
  ) {
    return "starter_kit";
  }
  if (/\badd[-\s]?on\b/.test(combined)) {
    return "addon_camera";
  }
  return null;
}

function hasConfigurationConflict(
  catalogConfig: ProductConfiguration | null | undefined,
  capturedConfig: "starter_kit" | "addon_camera" | null
): boolean {
  if (!catalogConfig || !capturedConfig) return false;
  if (catalogConfig === "addon_camera" && capturedConfig === "starter_kit") {
    return true;
  }
  if (catalogConfig === "starter_kit" && capturedConfig === "addon_camera") {
    return true;
  }
  return false;
}

/**
 * Deterministic canonical product matcher operating over canonical Relate records.
 * Rules:
 * - Strong identifiers (`gtin` or exact `manufacturer + model` / exact `brand + mpn` without conflicting IDs)
 *   can yield `exact_match` ONLY when unambiguous (1 unique strong match), no variant mismatch,
 *   and no configuration (kit vs add-on) conflict.
 * - MPN without manufacturer/brand is treated as weak (`MPN_WITHOUT_MANUFACTURER`), never `exact_match`.
 * - Conflicting strong identifiers pointing to different products always yield `possible_match` (`IDENTITY_CONFLICT`).
 * - Name-only match or merchant-scoped SKU match alone yields `possible_match`, never `exact_match`.
 */
export function resolveProductIdentity(
  input: IdentitySignalInput,
  catalogRecords: CatalogProductIdentityRecord[]
): IdentityResolutionResult {
  const capGtin = normGtin(input.gtin);
  const capModel = normToken(input.model);
  const capMpn = normToken(input.mpn);
  const capName = normText(input.name);
  const capVariant = normText(input.variant);
  const capSku = normToken(input.sku);
  const capSeller = normText(input.sellerName);
  const hasAnyBrandInput =
    normText(input.brand) !== null || normText(input.manufacturer) !== null;
  const capturedConfig = detectCapturedConfiguration(input.name, input.variant);

  const strongMatches: IdentityMatchCandidate[] = [];
  const weakMatches: IdentityMatchCandidate[] = [];
  const warnings: string[] = [];

  const gtinMatchedIds = new Set<string>();
  const mpnOrModelMatchedIds = new Set<string>();

  for (const record of catalogRecords) {
    const prod = record.product;
    const catModel = normToken(prod.model);
    const catName = normText(prod.name);
    const catVariant = normText(prod.variant);
    const catGtins = (record.gtins ?? prod.gtins ?? [])
      .map((g) => normGtin(g))
      .filter((g): g is string => g !== null);
    const catMpns = (record.mpns ?? prod.mpns ?? [])
      .map((m) => normToken(m))
      .filter((m): m is string => m !== null);
    const catAliases = (record.aliases ?? prod.aliases ?? [])
      .map((a) => normText(a))
      .filter((a): a is string => a !== null);

    const reasons: string[] = [];
    let hasStrongSignal = false;
    let hasConflictingIdentifier = false;

    // 1. GTIN exact string match (preserving leading zeros)
    if (capGtin && catGtins.includes(capGtin)) {
      hasStrongSignal = true;
      reasons.push("gtin_match");
      gtinMatchedIds.add(prod.productId);
    }

    // 2. Manufacturer/Brand + Model exact match (preserving suffixes)
    const hasBrandMatch = brandMatches(input.brand, input.manufacturer, prod.manufacturer);
    if (capModel && catModel && capModel === catModel) {
      if (hasBrandMatch) {
        hasStrongSignal = true;
        reasons.push("manufacturer_and_model_match");
        mpnOrModelMatchedIds.add(prod.productId);
      } else if (!hasAnyBrandInput) {
        reasons.push("model_without_brand");
      } else {
        hasConflictingIdentifier = true;
      }
    } else if (capModel && catModel && hasBrandMatch && capModel !== catModel) {
      // Explicit conflicting model from the same manufacturer
      hasConflictingIdentifier = true;
    }

    // 3. MPN match — requires compatible brand/manufacturer for strong exact_match
    if (capMpn) {
      const mpnHitsCatalog =
        catMpns.includes(capMpn) || (catModel !== null && capMpn === catModel);
      if (mpnHitsCatalog) {
        if (hasBrandMatch) {
          hasStrongSignal = true;
          reasons.push("mpn_match");
          mpnOrModelMatchedIds.add(prod.productId);
        } else if (!hasAnyBrandInput) {
          reasons.push("mpn_without_brand");
          if (!warnings.includes("MPN_WITHOUT_MANUFACTURER")) {
            warnings.push("MPN_WITHOUT_MANUFACTURER");
          }
        } else {
          // Brand explicitly conflicts with catalog manufacturer even though MPN matched
          hasConflictingIdentifier = true;
        }
      } else if (hasBrandMatch && catMpns.length > 0 && !catMpns.includes(capMpn)) {
        // Explicit conflicting MPN for the same brand
        hasConflictingIdentifier = true;
      }
    }

    // 4. Variant compatibility check
    let hasVariantMismatch = false;
    if (capVariant && catVariant && capVariant !== catVariant) {
      hasVariantMismatch = true;
      reasons.push("variant_mismatch");
    } else if (capVariant && catVariant && capVariant === catVariant) {
      reasons.push("variant_match");
    }

    // 5. Configuration compatibility check (kit vs add-on)
    const configMismatch = hasConfigurationConflict(
      prod.productConfiguration,
      capturedConfig
    );
    if (configMismatch) {
      reasons.push("configuration_mismatch");
      if (!warnings.includes("CONFIGURATION_MISMATCH")) {
        warnings.push("CONFIGURATION_MISMATCH");
      }
    }

    // 6. Merchant-scoped SKU hint (never sufficient for exact match by itself)
    if (capSku) {
      const matchedOffer = record.offers.find((o) => {
        const skuEq = normToken(o.sellerSku) === capSku;
        if (!skuEq) return false;
        if (capSeller) {
          return normText(o.merchantName) === capSeller;
        }
        return true;
      });
      if (matchedOffer) {
        reasons.push(
          capSeller ? "merchant_sku_match" : "unscoped_sku_hint"
        );
      }
    }

    // 7. Product name or alias match (never sufficient for exact match alone)
    const nameMatched =
      capName !== null &&
      ((catName && (capName === catName || capName.includes(catName) || catName.includes(capName))) ||
        catAliases.some((a) => capName === a || capName.includes(a)));

    if (nameMatched) {
      reasons.push(capName === catName ? "exact_name_match" : "partial_name_match");
    }

    if (hasConflictingIdentifier && reasons.length === 0) {
      continue;
    }

    const baseCandidate = {
      productId: prod.productId,
      name: prod.name,
      manufacturer: prod.manufacturer,
      model: prod.model,
      variant: prod.variant,
      productConfiguration: prod.productConfiguration ?? null,
      catalogContext: prod.catalogContext ?? "illustrative",
      dataClassification: prod.dataClassification,
    };

    if (
      hasStrongSignal &&
      !hasConflictingIdentifier &&
      !hasVariantMismatch &&
      !configMismatch
    ) {
      strongMatches.push({
        ...baseCandidate,
        matchStrength: "strong",
        matchReasons: reasons,
      });
    } else if (reasons.length > 0 && !hasConflictingIdentifier) {
      weakMatches.push({
        ...baseCandidate,
        matchStrength: "weak",
        matchReasons: reasons,
      });
    } else if (hasConflictingIdentifier && reasons.length > 0) {
      if (!warnings.includes("CONFLICTING_PRODUCT_IDENTIFIERS")) {
        warnings.push("CONFLICTING_PRODUCT_IDENTIFIERS");
      }
      if (!warnings.includes("IDENTITY_CONFLICT")) {
        warnings.push("IDENTITY_CONFLICT");
      }
      weakMatches.push({
        ...baseCandidate,
        matchStrength: "weak",
        matchReasons: [...reasons, "identifier_conflict_review_required"],
      });
    }
  }

  // Detect cross-product strong identifier conflict (e.g. GTIN -> Product A, MPN/Brand+Model -> Product B)
  if (
    gtinMatchedIds.size > 0 &&
    mpnOrModelMatchedIds.size > 0 &&
    ([...gtinMatchedIds].some((id) => !mpnOrModelMatchedIds.has(id)) ||
      [...mpnOrModelMatchedIds].some((id) => !gtinMatchedIds.has(id)))
  ) {
    if (!warnings.includes("IDENTITY_CONFLICT")) {
      warnings.push("IDENTITY_CONFLICT");
    }
    const mergedCandidates = [...strongMatches, ...weakMatches].map((c) => ({
      ...c,
      matchStrength: "weak" as const,
      matchReasons: c.matchReasons.includes("cross_product_identifier_conflict")
        ? c.matchReasons
        : [...c.matchReasons, "cross_product_identifier_conflict"],
    }));
    const uniqueById = new Map<string, IdentityMatchCandidate>();
    for (const c of mergedCandidates) {
      if (!uniqueById.has(c.productId)) uniqueById.set(c.productId, c);
    }
    return {
      matchStatus: "possible_match",
      matchedProductId: null,
      matchReasons: ["cross_product_identifier_conflict"],
      candidates: [...uniqueById.values()].slice(0, 5),
      warnings,
      explanation:
        "Conflicting strong identifiers point to different catalog products. Review and select the exact product before analyzing.",
    };
  }

  if (strongMatches.length === 1) {
    const matched = strongMatches[0];
    return {
      matchStatus: "exact_match",
      matchedProductId: matched.productId,
      matchReasons: matched.matchReasons,
      candidates: [matched, ...weakMatches].slice(0, 5),
      warnings,
      explanation: `Matched catalog product '${matched.name}'.`,
    };
  }

  if (strongMatches.length > 1) {
    warnings.push("MULTIPLE_STRONG_IDENTIFIER_CANDIDATES");
    return {
      matchStatus: "possible_match",
      matchedProductId: null,
      matchReasons: ["multiple_strong_identifier_candidates"],
      candidates: strongMatches.slice(0, 5),
      warnings,
      explanation:
        "Multiple catalog products match these strong identifiers. Review and choose the exact product before analyzing.",
    };
  }

  if (weakMatches.length > 0) {
    if (weakMatches.some((w) => w.matchReasons.includes("variant_mismatch"))) {
      warnings.push("VARIANT_CONFIRMATION_REQUIRED");
    }
    return {
      matchStatus: "possible_match",
      matchedProductId: null,
      matchReasons: weakMatches[0].matchReasons,
      candidates: weakMatches.slice(0, 5),
      warnings,
      explanation:
        "Potential catalog match found without unambiguous strong identifiers. Confirm the intended product before analyzing.",
    };
  }

  return {
    matchStatus: "unmatched",
    matchedProductId: null,
    matchReasons: [],
    candidates: [],
    warnings,
    explanation: "This product is not yet in the BeforeYouBuy knowledge catalog.",
  };
}
