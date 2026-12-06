import type { EstimateStatus } from "../api/contracts";

/**
 * Format an integer minor currency amount (e.g. 40600 -> "$406" or "$406.00").
 * Never computes TCO arithmetic; formats display values only.
 */
export function formatMinorCurrency(
  amountMinor: number | null | undefined,
  currency = "USD",
  options: { alwaysShowCents?: boolean } = {}
): string {
  if (amountMinor === null || amountMinor === undefined) {
    return "Cost unavailable";
  }

  const major = amountMinor / 100;
  const hasCents = amountMinor % 100 !== 0;
  const fractionDigits = options.alwaysShowCents || hasCents ? 2 : 0;

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(major);
}

export function formatEstimateHeadline(estimate: {
  status: EstimateStatus;
  totalMinor: number | null;
  knownSubtotalMinor: number;
}, currency = "USD"): string {
  if (estimate.status === "currency_mismatch") {
    return "Ownership cost unavailable in the selected currency.";
  }
  if (estimate.status === "incomplete" || estimate.totalMinor === null) {
    if (estimate.knownSubtotalMinor > 0) {
      return `${formatMinorCurrency(estimate.knownSubtotalMinor, currency)} + unknown costs`;
    }
    return "Cost unavailable";
  }
  return formatMinorCurrency(estimate.totalMinor, currency);
}
