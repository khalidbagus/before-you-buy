import type { CompareProductsRequest } from "../contracts/schemas.js";
import type { CatalogContext, DataClassification } from "../graph/types/graph.js";
import { ApplicationError } from "./errors.js";
import type {
  OwnershipAnalysisResponse,
  OwnershipAnalysisService,
} from "./ownership-analysis-service.js";

export interface RankedComparisonEntry {
  rank: number;
  productId: string;
  productName: string;
  totalMinor: number;
  deltaFromLowestMinor: number;
  tiedWithProductIds: string[];
}

export interface ExcludedComparisonEntry {
  productId: string;
  productName: string;
  status: string;
  reasons: string[];
}

export interface ComparisonRankingSection {
  ranked: RankedComparisonEntry[];
  excluded: ExcludedComparisonEntry[];
  hasUnresolvedAlternatives: boolean;
  unconditionalLowestProductId: string | null;
  summaryMessage: string;
}

export interface CompatibilityComparisonSummary {
  compatibleProductIds: string[];
  incompatibleProductIds: string[];
  unknownCompatibilityProductIds: string[];
  readyProductIds: string[];
  notReadyProductIds: string[];
  unknownReadinessProductIds: string[];
}

export interface ProductComparisonResponse {
  horizonMonths: number;
  currency: string;
  region: string | null;
  setupId: string | null;
  setupSource: "seeded" | "custom" | "none";
  asOf: string;
  catalogContext: CatalogContext;
  dataClassification: DataClassification;
  analyses: OwnershipAnalysisResponse[];
  baselineRanking: ComparisonRankingSection;
  incrementalRanking: ComparisonRankingSection;
  compatibilitySummary: CompatibilityComparisonSummary | null;
  compatibleOnlyBaselineRanking: ComparisonRankingSection | null;
  compatibleOnlyIncrementalRanking: ComparisonRankingSection | null;
  featureEligibleBaselineRanking: ComparisonRankingSection;
  featureEligibleIncrementalRanking: ComparisonRankingSection;
  featureAndCompatibilityBaselineRanking: ComparisonRankingSection | null;
  featureAndCompatibilityIncrementalRanking: ComparisonRankingSection | null;
}

function buildRanking(
  analyses: OwnershipAnalysisResponse[],
  kind: "baseline" | "incremental",
  options: { compatibleOnly?: boolean; featureEligibleOnly?: boolean } = {}
): ComparisonRankingSection {
  const compatibleOnly = options.compatibleOnly === true;
  const featureEligibleOnly = options.featureEligibleOnly === true;
  const complete: Array<{
    productId: string;
    productName: string;
    totalMinor: number;
  }> = [];
  const excluded: ExcludedComparisonEntry[] = [];

  for (const analysis of analyses) {
    if (featureEligibleOnly && analysis.featureFulfillment) {
      const fStatus = analysis.featureFulfillment.status;
      if (fStatus !== "supported") {
        excluded.push({
          productId: analysis.productId,
          productName: analysis.product.name,
          status: fStatus,
          reasons: [
            `Excluded from feature-eligible ranking because feature fulfillment status is '${fStatus}': ${analysis.featureFulfillment.summary}`,
          ],
        });
        continue;
      }
    }

    if (compatibleOnly) {
      const compatStatus = analysis.compatibility?.compatibility.status ?? "unknown";
      if (compatStatus !== "compatible") {
        excluded.push({
          productId: analysis.productId,
          productName: analysis.product.name,
          status: compatStatus,
          reasons: [
            `Excluded from compatible-only ranking because compatibility status is '${compatStatus}'.`,
          ],
        });
        continue;
      }
    }

    const estimate = kind === "baseline" ? analysis.baseline : analysis.incremental;
    if (estimate.status === "complete" && estimate.totalMinor !== null) {
      complete.push({
        productId: analysis.productId,
        productName: analysis.product.name,
        totalMinor: estimate.totalMinor,
      });
    } else {
      excluded.push({
        productId: analysis.productId,
        productName: analysis.product.name,
        status: estimate.status,
        reasons:
          estimate.issues.length > 0
            ? estimate.issues.map((i) => `${i.code}: ${i.message}`)
            : [`Estimate status is '${estimate.status}'.`],
      });
    }
  }

  complete.sort((a, b) => {
    const diff = a.totalMinor - b.totalMinor;
    if (diff !== 0) return diff;
    return a.productId.localeCompare(b.productId);
  });

  const lowestTotal = complete.length > 0 ? complete[0].totalMinor : 0;
  const ranked: RankedComparisonEntry[] = [];

  for (let i = 0; i < complete.length; i++) {
    const entry = complete[i];
    const tied = complete
      .filter(
        (other) =>
          other.totalMinor === entry.totalMinor &&
          other.productId !== entry.productId
      )
      .map((other) => other.productId);

    const rank =
      i > 0 && complete[i - 1].totalMinor === entry.totalMinor
        ? ranked[i - 1].rank
        : i + 1;

    ranked.push({
      rank,
      productId: entry.productId,
      productName: entry.productName,
      totalMinor: entry.totalMinor,
      deltaFromLowestMinor: entry.totalMinor - lowestTotal,
      tiedWithProductIds: tied,
    });
  }

  const hasUnresolvedAlternatives =
    (compatibleOnly &&
      analyses.some(
        (a) =>
          (a.compatibility?.compatibility.status ?? "unknown") === "unknown" ||
          (a.compatibility?.compatibility.status === "compatible" &&
            (kind === "baseline" ? a.baseline.status : a.incremental.status) !==
              "complete")
      )) ||
    (featureEligibleOnly &&
      analyses.some(
        (a) =>
          a.featureFulfillment?.status === "unknown" ||
          ((a.featureFulfillment?.status ?? "supported") === "supported" &&
            (kind === "baseline" ? a.baseline.status : a.incremental.status) !==
              "complete")
      )) ||
    excluded.length > 0;

  const topTied = ranked.filter((r) => r.rank === 1);
  const unconditionalLowestProductId =
    !hasUnresolvedAlternatives && topTied.length === 1 ? topTied[0].productId : null;

  const scopeParts: string[] = [];
  if (featureEligibleOnly) scopeParts.push("feature-eligible");
  if (compatibleOnly) scopeParts.push("compatible-only");
  scopeParts.push(kind);
  const scopeLabel = scopeParts.join(" ");
  let summaryMessage: string;
  if (ranked.length === 0) {
    summaryMessage = `No products have a complete ${scopeLabel} ownership estimate.`;
  } else if (hasUnresolvedAlternatives) {
    summaryMessage = `Ranked ${ranked.length} complete ${scopeLabel} estimate(s); ${excluded.length} alternative(s) excluded or unresolved.`;
  } else if (topTied.length > 1) {
    summaryMessage = `Complete ${scopeLabel} estimates tied at ${lowestTotal} minor units between ${topTied
      .map((t) => t.productName)
      .join(" and ")}.`;
  } else {
    summaryMessage = `${topTied[0].productName} has the lowest complete ${scopeLabel} ownership cost (${topTied[0].totalMinor} minor units).`;
  }

  return {
    ranked,
    excluded,
    hasUnresolvedAlternatives,
    unconditionalLowestProductId,
    summaryMessage,
  };
}

function buildCompatibilitySummary(
  analyses: OwnershipAnalysisResponse[]
): CompatibilityComparisonSummary {
  const compatibleProductIds: string[] = [];
  const incompatibleProductIds: string[] = [];
  const unknownCompatibilityProductIds: string[] = [];
  const readyProductIds: string[] = [];
  const notReadyProductIds: string[] = [];
  const unknownReadinessProductIds: string[] = [];

  for (const analysis of analyses) {
    const compatStatus = analysis.compatibility?.compatibility.status ?? "unknown";
    if (compatStatus === "compatible") {
      compatibleProductIds.push(analysis.productId);
    } else if (compatStatus === "incompatible") {
      incompatibleProductIds.push(analysis.productId);
    } else {
      unknownCompatibilityProductIds.push(analysis.productId);
    }

    const readyStatus = analysis.compatibility?.readiness.status ?? "unknown";
    if (readyStatus === "ready") {
      readyProductIds.push(analysis.productId);
    } else if (readyStatus === "not_ready") {
      notReadyProductIds.push(analysis.productId);
    } else {
      unknownReadinessProductIds.push(analysis.productId);
    }
  }

  return {
    compatibleProductIds,
    incompatibleProductIds,
    unknownCompatibilityProductIds,
    readyProductIds,
    notReadyProductIds,
    unknownReadinessProductIds,
  };
}

export class ProductComparisonService {
  constructor(private readonly analysisService: OwnershipAnalysisService) {}

  async compare(
    request: CompareProductsRequest
  ): Promise<ProductComparisonResponse> {
    const effectiveAsOf = request.asOf ?? new Date().toISOString();
    const includeCompatibility = request.includeCompatibility !== false;
    const currency = request.currency ?? "USD";

    const normalizedItems = request.products.map((item) =>
      typeof item === "string" ? { productId: item } : item
    );

    const analyses: OwnershipAnalysisResponse[] = [];
    for (const item of normalizedItems) {
      const analysis = await this.analysisService.analyze({
        productId: item.productId,
        offerId: item.offerId,
        setupId: request.setupId,
        customSetup: request.customSetup,
        integrations: request.integrations,
        includeCompatibility,
        horizonMonths: request.horizonMonths,
        currency,
        region: request.region,
        asOf: effectiveAsOf,
        analysisMode: request.analysisMode,
        usageScenario: request.usageScenario,
      });
      analyses.push(analysis);
    }

    const contexts = new Set(analyses.map((a) => a.catalogContext));
    if (contexts.size > 1) {
      throw new ApplicationError(
        400,
        "MIXED_CATALOG_CONTEXT",
        "Cannot mix illustrative demo products and verified commercial products in the same comparison."
      );
    }

    const catalogContext: CatalogContext = analyses[0]?.catalogContext ?? "illustrative";

    const dataClassification: DataClassification = analyses.every(
      (a) => a.dataClassification === "verified"
    )
      ? "verified"
      : "illustrative";

    const setupSource = analyses[0]?.setupSource ?? "none";

    return {
      horizonMonths: request.horizonMonths,
      currency,
      region: request.region ?? null,
      setupId: request.setupId ?? null,
      setupSource,
      asOf: effectiveAsOf,
      catalogContext,
      dataClassification,
      analyses,
      baselineRanking: buildRanking(analyses, "baseline"),
      incrementalRanking: buildRanking(analyses, "incremental"),
      compatibilitySummary: includeCompatibility
        ? buildCompatibilitySummary(analyses)
        : null,
      compatibleOnlyBaselineRanking: includeCompatibility
        ? buildRanking(analyses, "baseline", { compatibleOnly: true })
        : null,
      compatibleOnlyIncrementalRanking: includeCompatibility
        ? buildRanking(analyses, "incremental", { compatibleOnly: true })
        : null,
      featureEligibleBaselineRanking: buildRanking(analyses, "baseline", {
        featureEligibleOnly: true,
      }),
      featureEligibleIncrementalRanking: buildRanking(analyses, "incremental", {
        featureEligibleOnly: true,
      }),
      featureAndCompatibilityBaselineRanking: includeCompatibility
        ? buildRanking(analyses, "baseline", {
            compatibleOnly: true,
            featureEligibleOnly: true,
          })
        : null,
      featureAndCompatibilityIncrementalRanking: includeCompatibility
        ? buildRanking(analyses, "incremental", {
            compatibleOnly: true,
            featureEligibleOnly: true,
          })
        : null,
    };
  }
}
