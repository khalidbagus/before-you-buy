const CURRENCY_DECIMALS: Record<string, number> = {
  USD: 2,
  EUR: 2,
  GBP: 2,
  CAD: 2,
  AUD: 2,
  SGD: 2,
  JPY: 0,
  KRW: 0,
};

export interface ExtensionNormalizedPrice {
  amountMinor: number | null;
  currency: string | null;
  rawText: string | null;
  warnings: string[];
}

function symbolToCurrency(symbol: string | undefined): string | null {
  if (symbol === "$") return "USD";
  if (symbol === "€") return "EUR";
  if (symbol === "£") return "GBP";
  if (symbol === "¥") return "JPY";
  return null;
}

function scaleDigits(intDigits: string, fracDigits: string, decimals: number): number | null {
  if (!/^\d+$/.test(intDigits) || (fracDigits !== "" && !/^\d+$/.test(fracDigits))) {
    return null;
  }
  const combined = `${intDigits}${fracDigits.padEnd(decimals, "0").slice(0, decimals)}`;
  const n = Number(combined);
  if (!Number.isSafeInteger(n) || n < 0 || n > 100_000_000) return null;
  return n;
}

export function normalizeExtensionPrice(
  rawInput: string | number | null | undefined,
  explicitCurrencyRaw?: string | null
): ExtensionNormalizedPrice {
  const warnings: string[] = [];
  const explicitCur =
    typeof explicitCurrencyRaw === "string" &&
    /^[A-Z]{3}$/.test(explicitCurrencyRaw.trim().toUpperCase())
      ? explicitCurrencyRaw.trim().toUpperCase()
      : null;

  if (rawInput === null || rawInput === undefined) {
    return { amountMinor: null, currency: explicitCur, rawText: null, warnings };
  }

  const rawText = typeof rawInput === "number" ? String(rawInput) : rawInput.trim().slice(0, 64);
  if (!rawText) {
    return { amountMinor: null, currency: explicitCur, rawText: null, warnings };
  }

  if (/\d\s*[-–—]\s*[$€£¥]?\s*\d/.test(rawText)) {
    warnings.push("PRICE_RANGE_AMBIGUOUS");
    return { amountMinor: null, currency: explicitCur, rawText, warnings };
  }

  const match = rawText.match(
    /^\s*(?:([A-Z]{3})\s*)?([$€£¥])?\s*(-?\d{1,3}(?:,\d{3})*|-?\d+)(?:\.(\d+))?\s*(?:([A-Z]{3}))?\s*$/
  );

  if (!match) {
    warnings.push("UNPARSEABLE_PRICE_FORMAT");
    return { amountMinor: null, currency: explicitCur, rawText, warnings };
  }

  const intPart = (match[3] ?? "").replace(/,/g, "");
  const fracPart = match[4] ?? "";
  if (intPart.startsWith("-")) {
    warnings.push("NEGATIVE_PRICE_REJECTED");
    return { amountMinor: null, currency: explicitCur, rawText, warnings };
  }

  const currency =
    explicitCur ?? match[1] ?? match[5] ?? symbolToCurrency(match[2]);

  if (!currency) {
    warnings.push("MISSING_CURRENCY");
    return { amountMinor: null, currency: null, rawText, warnings };
  }

  const decimals = CURRENCY_DECIMALS[currency];
  if (decimals === undefined) {
    warnings.push("UNSUPPORTED_CURRENCY_PRECISION");
    return { amountMinor: null, currency, rawText, warnings };
  }

  if (fracPart.length > decimals && !/^0+$/.test(fracPart.slice(decimals))) {
    warnings.push("PRICE_SUBMINOR_PRECISION");
    return { amountMinor: null, currency, rawText, warnings };
  }

  const minor = scaleDigits(intPart, fracPart.slice(0, decimals), decimals);
  if (minor === null) {
    warnings.push("PRICE_OUT_OF_RANGE");
    return { amountMinor: null, currency, rawText, warnings };
  }

  return { amountMinor: minor, currency, rawText, warnings };
}
