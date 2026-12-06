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

export interface NormalizedCapturedPrice {
  amountMinor: number | null;
  currency: string | null;
  rawText: string | null;
  warnings: string[];
}

function inferCurrencyFromSymbol(symbol: string | undefined): string | null {
  if (!symbol) return null;
  if (symbol === "$") return "USD";
  if (symbol === "€") return "EUR";
  if (symbol === "£") return "GBP";
  if (symbol === "¥") return "JPY";
  return null;
}

/**
 * Converts a price string or decimal number to validated safe integer minor units
 * using exact decimal digit scaling (avoiding binary floating-point multiplication).
 */
export function normalizeCapturedPrice(input: {
  rawPrice: string | number | null | undefined;
  currency?: string | null;
}): NormalizedCapturedPrice {
  const warnings: string[] = [];
  const explicitCurrency =
    typeof input.currency === "string" && /^[A-Z]{3}$/.test(input.currency.trim().toUpperCase())
      ? input.currency.trim().toUpperCase()
      : null;

  if (input.rawPrice === null || input.rawPrice === undefined) {
    return {
      amountMinor: null,
      currency: explicitCurrency,
      rawText: null,
      warnings,
    };
  }

  const rawText =
    typeof input.rawPrice === "number"
      ? String(input.rawPrice)
      : input.rawPrice.trim();

  if (rawText.length === 0) {
    return {
      amountMinor: null,
      currency: explicitCurrency,
      rawText: null,
      warnings,
    };
  }

  // Reject price ranges cleanly
  if (/\d\s*[-–—]\s*[$€£¥]?\s*\d/.test(rawText)) {
    warnings.push("PRICE_RANGE_AMBIGUOUS");
    return {
      amountMinor: null,
      currency: explicitCurrency,
      rawText,
      warnings,
    };
  }

  // Match optional leading currency code or symbol, digits (with US thousands commas), and optional decimals
  const match = rawText.match(
    /^\s*(?:([A-Z]{3})\s*)?([$€£¥])?\s*(-?\d{1,3}(?:,\d{3})*|-?\d+)(?:\.(\d+))?\s*(?:([A-Z]{3}))?\s*$/
  );

  if (!match) {
    // Handle European comma decimal e.g. "79,00 EUR" or "€79,99"
    const euMatch = rawText.match(
      /^\s*(?:([A-Z]{3})\s*)?([$€£])?\s*(\d+),(\d{2})\s*(?:([A-Z]{3}))?\s*$/
    );
    if (!euMatch) {
      warnings.push("UNPARSEABLE_PRICE_FORMAT");
      return {
        amountMinor: null,
        currency: explicitCurrency,
        rawText,
        warnings,
      };
    }
    const inferredCur =
      explicitCurrency ??
      euMatch[1] ??
      euMatch[5] ??
      inferCurrencyFromSymbol(euMatch[2]);
    if (!inferredCur) {
      warnings.push("MISSING_CURRENCY");
      return { amountMinor: null, currency: null, rawText, warnings };
    }
    const scaled = scaleIntegerFraction(euMatch[3], euMatch[4], CURRENCY_DECIMALS[inferredCur] ?? 2);
    if (scaled === null) {
      warnings.push("PRICE_OUT_OF_RANGE_OR_PRECISION");
      return { amountMinor: null, currency: inferredCur, rawText, warnings };
    }
    return { amountMinor: scaled, currency: inferredCur, rawText, warnings };
  }

  const codePrefix = match[1];
  const symbol = match[2];
  const intPartRaw = match[3].replace(/,/g, "");
  const fracPartRaw = match[4] ?? "";
  const codeSuffix = match[5];

  if (intPartRaw.startsWith("-")) {
    warnings.push("NEGATIVE_PRICE_REJECTED");
    return { amountMinor: null, currency: explicitCurrency, rawText, warnings };
  }

  const currency =
    explicitCurrency ??
    codePrefix ??
    codeSuffix ??
    inferCurrencyFromSymbol(symbol);

  if (!currency) {
    warnings.push("MISSING_CURRENCY");
    return {
      amountMinor: null,
      currency: null,
      rawText,
      warnings,
    };
  }

  if (!(currency in CURRENCY_DECIMALS)) {
    warnings.push("UNSUPPORTED_CURRENCY_PRECISION");
    return {
      amountMinor: null,
      currency,
      rawText,
      warnings,
    };
  }

  const decimals = CURRENCY_DECIMALS[currency];
  if (fracPartRaw.length > decimals) {
    // Reject extra sub-cent fractional precision if non-zero
    const extraDigits = fracPartRaw.slice(decimals);
    if (!/^0+$/.test(extraDigits)) {
      warnings.push("PRICE_SUBMINOR_PRECISION");
      return { amountMinor: null, currency, rawText, warnings };
    }
  }

  const scaled = scaleIntegerFraction(intPartRaw, fracPartRaw.slice(0, decimals), decimals);
  if (scaled === null) {
    warnings.push("PRICE_OUT_OF_RANGE");
    return { amountMinor: null, currency, rawText, warnings };
  }

  return {
    amountMinor: scaled,
    currency,
    rawText,
    warnings,
  };
}

function scaleIntegerFraction(
  intDigits: string,
  fracDigits: string,
  decimals: number
): number | null {
  if (!/^\d+$/.test(intDigits) || (fracDigits !== "" && !/^\d+$/.test(fracDigits))) {
    return null;
  }
  const paddedFrac = fracDigits.padEnd(decimals, "0").slice(0, decimals);
  const combined = `${intDigits}${paddedFrac}`;
  const parsed = Number(combined);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 100_000_000) {
    return null;
  }
  return parsed;
}
