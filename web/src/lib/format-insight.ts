import type {
  ComparisonRankingSectionDto,
  ProductComparisonResponseDto,
} from "../api/contracts";
import { formatMinorCurrency } from "./format-money";
import type { CostPerspective } from "./storage";

export interface ComparisonInsightSummary {
  headline: string;
  tradeoffDetail: string | null;
  exclusionNotice: string | null;
  productSnapshots: Array<{
    productId: string;
    productName: string;
    costText: string;
    compatibilityStatus: string | null;
    readinessStatus: string | null;
  }>;
}

export function buildComparisonInsight(
  comparison: ProductComparisonResponseDto,
  perspective: CostPerspective
): ComparisonInsightSummary {
  const hasCompatibilityIntegrationsField = comparison.analyses.some(
    (a) => a.compatibility?.integrations !== undefined
  );
  const hasRequestedIntegrations = hasCompatibilityIntegrationsField
    ? comparison.analyses.some(
        (a) => (a.compatibility?.integrations?.length ?? 0) > 0
      )
    : comparison.compatibleOnlyBaselineRanking !== null ||
      comparison.compatibleOnlyIncrementalRanking !== null;

  const hasFeatureExclusions = comparison.analyses.some(
    (a) => a.featureFulfillment && a.featureFulfillment.status !== "supported"
  );

  const activeRanking: ComparisonRankingSectionDto =
    perspective === "incremental"
      ? hasFeatureExclusions
        ? (comparison.featureEligibleIncrementalRanking ?? comparison.incrementalRanking)
        : comparison.incrementalRanking
      : hasFeatureExclusions
        ? (comparison.featureEligibleBaselineRanking ?? comparison.baselineRanking)
        : comparison.baselineRanking;

  const compatibleRanking: ComparisonRankingSectionDto | null = hasRequestedIntegrations
    ? perspective === "incremental"
      ? (comparison.featureAndCompatibilityIncrementalRanking ??
          comparison.compatibleOnlyIncrementalRanking)
      : (comparison.featureAndCompatibilityBaselineRanking ??
          comparison.compatibleOnlyBaselineRanking)
    : null;

  const scopeLabel =
    perspective === "incremental" ? "personal ownership" : "baseline";
  const currency = comparison.currency;

  const analysisById = new Map(
    comparison.analyses.map((a) => [a.productId, a])
  );

  let headline: string;
  if (activeRanking.ranked.length === 0) {
    headline = `No compared products have a complete ${scopeLabel} cost estimate yet.`;
  } else {
    const first = activeRanking.ranked[0];
    const tiedTop = activeRanking.ranked.filter((r) => r.rank === 1);
    const formattedTotal = formatMinorCurrency(first.totalMinor, currency);

    if (tiedTop.length > 1) {
      const names = tiedTop.map((r) => r.productName).join(" and ");
      headline = `${names} tie for the lowest complete feature-eligible ${scopeLabel} cost at ${formattedTotal} over ${comparison.horizonMonths} months.`;
    } else if (activeRanking.hasUnresolvedAlternatives) {
      headline = `${first.productName} has the lowest complete feature-eligible ${scopeLabel} cost at ${formattedTotal} over ${comparison.horizonMonths} months, though other alternatives are excluded or unresolved.`;
    } else {
      headline = `${first.productName} has the lowest complete feature-eligible ${scopeLabel} cost at ${formattedTotal} over ${comparison.horizonMonths} months.`;
    }
  }

  let tradeoffDetail: string | null = null;
  if (
    activeRanking.ranked.length > 0 &&
    compatibleRanking !== null
  ) {
    const overallLowest = activeRanking.ranked[0];
    const overallAnalysis = analysisById.get(overallLowest.productId);
    const overallCompatStatus =
      overallAnalysis?.compatibility?.compatibility.status ?? null;

    if (compatibleRanking.ranked.length > 0) {
      const compatLowest = compatibleRanking.ranked[0];
      if (compatLowest.productId !== overallLowest.productId) {
        const diffMinor = compatLowest.totalMinor - overallLowest.totalMinor;
        const overallCost = formatMinorCurrency(
          overallLowest.totalMinor,
          currency
        );
        const compatCost = formatMinorCurrency(
          compatLowest.totalMinor,
          currency
        );
        const diffFormatted = formatMinorCurrency(Math.abs(diffMinor), currency);
        const compatNote =
          overallCompatStatus === "incompatible"
            ? "incompatible with your requested integration"
            : "not confirmed compatible with your requested integration";

        tradeoffDetail = `${overallLowest.productName} (${overallCost}) is ${diffFormatted} lower than compatible ${compatLowest.productName} (${compatCost}), but ${overallLowest.productName} is ${compatNote}.`;
      } else if (overallCompatStatus === "compatible") {
        tradeoffDetail = `${overallLowest.productName} is both the lowest complete ${scopeLabel} cost and compatible with your requested integration(s).`;
      }
    } else {
      tradeoffDetail =
        "None of the compared products have both a complete cost estimate and confirmed compatibility for all requested integrations.";
    }
  }

  let exclusionNotice: string | null = null;
  if (activeRanking.excluded.length > 0) {
    exclusionNotice = activeRanking.excluded
      .map((ex) => {
        const reason = ex.reasons[0] ?? "unresolved costs";
        const label =
          ex.status === "unsupported"
            ? "unsupported for requested feature"
            : ex.status === "unknown"
              ? "unconfirmed feature/cost support"
              : ex.status;
        return `${ex.productName} is excluded from feature-eligible cost ranking (${label}: ${reason}).`;
      })
      .join(" ");
  }

  const productSnapshots = comparison.analyses.map((a) => {
    const est = perspective === "incremental" ? a.incremental : a.baseline;
    const costText =
      est.status === "complete" && est.totalMinor !== null
        ? formatMinorCurrency(est.totalMinor, currency)
        : est.knownSubtotalMinor > 0
          ? `${formatMinorCurrency(est.knownSubtotalMinor, currency)} + unknown costs`
          : "Cost unavailable";
    return {
      productId: a.productId,
      productName: a.product.name,
      costText,
      compatibilityStatus: a.compatibility?.compatibility.status ?? null,
      readinessStatus: a.compatibility?.readiness.status ?? null,
    };
  });

  return {
    headline,
    tradeoffDetail,
    exclusionNotice,
    productSnapshots,
  };
}
