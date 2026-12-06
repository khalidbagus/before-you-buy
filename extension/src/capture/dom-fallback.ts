import { normalizeExtensionPrice } from "./normalize-price";

export interface DomFallbackExtractionResult {
  name: string | null;
  brand: string | null;
  manufacturer: string | null;
  model: string | null;
  amountMinor: number | null;
  currency: string | null;
  rawPriceText: string | null;
  canonicalUrl: string | null;
  warnings: string[];
}

function trimAttr(el: Element | null, attr = "content"): string | null {
  if (!el) return null;
  const val = el.getAttribute(attr)?.trim();
  return val && val.length > 0 ? val.slice(0, 240) : null;
}

function isIgnoredPriceContainer(el: Element): boolean {
  let curr: Element | null = el;
  while (curr) {
    const tag = curr.tagName.toLowerCase();
    if (
      tag === "del" ||
      tag === "s" ||
      tag === "strike" ||
      tag === "aside"
    ) {
      return true;
    }
    const cls = (curr.getAttribute("class") ?? "").toLowerCase();
    if (
      cls.includes("installment") ||
      cls.includes("shipping") ||
      cls.includes("related") ||
      cls.includes("was-price")
    ) {
      return true;
    }
    curr = curr.parentElement;
  }
  const text = (el.textContent ?? "").toLowerCase();
  return (
    text.includes("/mo") ||
    text.includes("per month") ||
    text.includes("payments") ||
    text.includes("shipping")
  );
}

/**
 * Conservative DOM fallback extractor.
 * Never grabs crossed-out, installment, shipping, or related-accessory prices.
 */
export function extractDomFallback(doc: Document): DomFallbackExtractionResult {
  const warnings: string[] = [];

  const titleEl =
    doc.querySelector("[data-product-title]") ??
    doc.querySelector("h1");
  const nameFromMeta = trimAttr(doc.querySelector('meta[property="og:title"]'));
  const name = titleEl?.textContent?.trim().slice(0, 240) || nameFromMeta || null;

  const brand =
    doc.querySelector("[data-brand]")?.textContent?.trim().slice(0, 128) ||
    trimAttr(doc.querySelector('meta[name="product:brand"]')) ||
    null;

  const manufacturer =
    trimAttr(doc.querySelector('meta[name="product:manufacturer"]')) || brand;

  const model =
    doc.querySelector("[data-model]")?.textContent?.trim().slice(0, 128) ||
    trimAttr(doc.querySelector('meta[name="product:model"]')) ||
    null;

  const canonicalUrl = trimAttr(doc.querySelector('link[rel="canonical"]'), "href");

  const priceSelectors = [
    "[data-product-price]",
    '[data-testid="product-price"]',
    '[itemprop="price"]',
  ];

  let amountMinor: number | null = null;
  let currency: string | null = null;
  let rawPriceText: string | null = null;

  const explicitCur = trimAttr(
    doc.querySelector('meta[property="product:price:currency"]'),
    "content"
  );

  for (const selector of priceSelectors) {
    const els = [...doc.querySelectorAll(selector)];
    for (const el of els) {
      if (isIgnoredPriceContainer(el)) continue;
      const text =
        el.getAttribute("content")?.trim() ?? el.textContent?.trim() ?? "";
      if (!text) continue;
      const norm = normalizeExtensionPrice(text, explicitCur);
      warnings.push(...norm.warnings);
      if (norm.amountMinor !== null) {
        amountMinor = norm.amountMinor;
        currency = norm.currency;
        rawPriceText = norm.rawText;
        break;
      } else if (!rawPriceText && norm.rawText) {
        rawPriceText = norm.rawText;
      }
    }
    if (amountMinor !== null) break;
  }

  return {
    name,
    brand,
    manufacturer,
    model,
    amountMinor,
    currency,
    rawPriceText,
    canonicalUrl,
    warnings: [...new Set(warnings)],
  };
}
