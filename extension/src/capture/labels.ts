const MATCH_REASON_LABELS: Record<string, string> = {
  manufacturer_and_model_match: "Matched by brand & model",
  gtin_match: "Matched by barcode (GTIN)",
  mpn_match: "Matched by model/part number",
  mpn_without_brand: "Part number matched (brand missing)",
  model_without_brand: "Model matched (brand missing)",
  merchant_sku_match: "Matched by retailer SKU",
  unscoped_sku_hint: "Retailer SKU hint (merchant unverified)",
  exact_name_match: "Matched by product title",
  partial_name_match: "Partial product title match",
  variant_match: "Variant matched",
  variant_mismatch: "Different variant detected",
  configuration_mismatch: "Kit vs. add-on configuration mismatch",
  cross_product_identifier_conflict: "Conflicting identifiers across products",
  multiple_strong_identifier_candidates: "Multiple matching products found",
  identifier_conflict_review_required: "Identifier conflict requires review",
};

const EXTRACTION_METHOD_LABELS: Record<string, string> = {
  json_ld: "Structured listing data (JSON-LD)",
  dom: "Page text extraction",
  manual: "Manual entry",
};

const WARNING_LABELS: Record<string, string> = {
  PRODUCT_GROUP_VARIANTS_AMBIGUOUS:
    "Multiple product variants detected — choose one before analyzing",
  AGGREGATE_OFFER_MULTIPLE_PRICES:
    "Multiple merchant offers detected — choose one before analyzing",
  AGGREGATE_OFFER_AMBIGUOUS:
    "Price range detected across multiple offers — verify offer selection",
  MULTIPLE_PRODUCT_CANDIDATES:
    "Multiple product listings found on page — select your exact variant",
  MPN_WITHOUT_MANUFACTURER:
    "Part number found without manufacturer — confirm match below",
  IDENTITY_CONFLICT:
    "Conflicting product identifiers found — choose the intended product manually",
  CONFLICTING_PRODUCT_IDENTIFIERS:
    "Model number conflicts with brand/title — confirm match below",
  CONFIGURATION_MISMATCH:
    "Listing configuration (starter kit vs. add-on) differs from catalog entry",
  VARIANT_CONFIRMATION_REQUIRED:
    "Variant differs from catalog entry — please confirm",
  MISSING_CAPTURED_PRICE: "No advertised price detected on page",
  INCONSISTENT_JSONLD_AND_DOM_PRICE:
    "Displayed page price differs from structured metadata — verify before analyzing",
};

export function formatMatchReason(code: string): string {
  return MATCH_REASON_LABELS[code] ?? code.replace(/_/g, " ");
}

export function formatExtractionMethod(method: string): string {
  return EXTRACTION_METHOD_LABELS[method] ?? method;
}

export function formatCaptureWarning(code: string): string {
  if (code.startsWith("OFFER_URL_STRIPPED:")) {
    return "Unsafe offer link removed from captured metadata";
  }
  return WARNING_LABELS[code] ?? code.replace(/_/g, " ").toLowerCase();
}
