import type { AnalyzeProductRequest } from "../contracts/schemas.js";
import { sanitizeCapturedHttpUrl } from "../domain/capture/sanitize-url.js";
import type { CompatibilityAssessment } from "../domain/compatibility/types.js";
import { createIssue, type AnalysisIssue } from "../domain/ownership/issues.js";
import {
  selectEntityPrice,
  selectProductOfferPrice,
} from "../domain/ownership/price-selector.js";
import { calculateTco } from "../domain/ownership/tco-engine.js";
import type {
  CostBreakdownLine,
  CoverageReport,
  FeatureFulfillmentReport,
  NormalizedCostItem,
  OwnershipEstimate,
  StorageAlternativeOption,
} from "../domain/ownership/types.js";
import type { GraphRepository } from "../graph/repository.js";
import type {
  CatalogContext,
  DataClassification,
  OptionalAddonItem,
  ProductEvidenceBundle,
  ProductNode,
} from "../graph/types/graph.js";
import { buildSharedAnalysisContext } from "./analysis-context.js";
import type { CaptureSessionRegistry } from "./capture-session-registry.js";
import { CompatibilityAnalysisService } from "./compatibility-analysis-service.js";
import { ApplicationError } from "./errors.js";

export interface OwnershipAnalysisResponse {
  productId: string;
  product: ProductNode;
  selectedOfferId: string | null;
  setupId: string | null;
  setupSource: "seeded" | "custom" | "none";
  horizonMonths: number;
  currency: string;
  region: string | null;
  asOf: string;
  freshnessPolicy: {
    verifiedMaxAgeDays: number;
    illustrativePolicy: string;
  };
  dataClassification: DataClassification;
  catalogContext: CatalogContext;
  baseline: OwnershipEstimate;
  incremental: OwnershipEstimate;
  costBreakdown: CostBreakdownLine[];
  applicableDependencyPaths: Array<{
    hopDepth: number;
    nodeIds: string[];
    dependencyIds: string[];
    conditionCodes: string[];
  }>;
  featureFulfillment?: FeatureFulfillmentReport;
  estimateEligibility: "eligible" | "unsupported_feature" | "unknown_feature";
  acquisitionOnlyNote: string | null;
  optionalAddons: OptionalAddonItem[];
  evidence: ProductEvidenceBundle;
  unknownCosts: CostBreakdownLine[];
  warnings: AnalysisIssue[];
  assumptions: string[];
  coverage: CoverageReport;
  compatibility?: CompatibilityAssessment;
  capturedRootOfferApplied?: {
    usedForAnalysis: true;
    capturedAmountMinor: number;
    capturedCurrency: string;
    catalogLowestAmountMinor: number | null;
    sellerName: string | null;
    extractionMethod: "json_ld" | "dom" | "manual";
    userEdited: boolean;
    pageUrl: string | null;
    sourceType: "captured_listing";
    verified: false;
  };
}

export interface OwnershipAnalysisConfig {
  priceMaxAgeDays?: number;
  captureRegistry?: CaptureSessionRegistry;
}

export class OwnershipAnalysisService {
  private readonly priceMaxAgeDays: number;
  private readonly captureRegistry?: CaptureSessionRegistry;
  private readonly compatibilityService: CompatibilityAnalysisService;

  constructor(
    private readonly repo: GraphRepository,
    config: OwnershipAnalysisConfig = {}
  ) {
    this.priceMaxAgeDays = config.priceMaxAgeDays ?? 30;
    this.captureRegistry = config.captureRegistry;
    this.compatibilityService = new CompatibilityAnalysisService(repo);
  }

  async analyze(request: AnalyzeProductRequest): Promise<OwnershipAnalysisResponse> {
    const context = await buildSharedAnalysisContext(this.repo, {
      productId: request.productId,
      setupId: request.setupId,
      customSetup: request.customSetup,
      asOf: request.asOf,
      region: request.region,
      analysisMode: request.analysisMode,
      usageScenario: request.usageScenario,
    });

    const { product, effectiveAsOf, setup, dependencyResolution: depResult } = context;

    const offers = await this.repo.getOffers(request.productId);
    const featureAssertions = await this.repo.getFeatureAssertions(product.productId);
    if (request.offerId) {
      const belongs = offers.some((o) => o.offer.offerId === request.offerId);
      if (!belongs) {
        const ownerProductId = await this.repo.getOfferProductId(request.offerId);
        if (!ownerProductId) {
          throw new ApplicationError(
            404,
            "OFFER_NOT_FOUND",
            `Offer '${request.offerId}' does not exist.`
          );
        }
        throw new ApplicationError(
          400,
          "OFFER_PRODUCT_MISMATCH",
          `Offer '${request.offerId}' belongs to product '${ownerProductId}', not '${request.productId}'.`
        );
      }
    }

    const currency = request.currency ?? "USD";
    const priceContext = {
      currency,
      region: request.region,
      asOf: effectiveAsOf,
      analysisMode: context.analysisMode,
      maxAgeDays: this.priceMaxAgeDays,
      billingPreference: request.usageScenario?.billingPreference,
      horizonMonths: request.horizonMonths,
    };

    const selectorIssues: AnalysisIssue[] = [];
    const costItems: NormalizedCostItem[] = [];

    // 1. Root product acquisition price (request-scoped captured listing OR catalog offer)
    const rootSelection = selectProductOfferPrice({
      productId: product.productId,
      offers,
      requestedOfferId: request.offerId,
      context: priceContext,
    });

    const catalogLowestAmountMinor =
      rootSelection.status === "selected" ? rootSelection.unitAmountMinor : null;

    let effectiveSelectedOfferId = rootSelection.selectedOfferId;
    let capturedRootOfferApplied:
      | OwnershipAnalysisResponse["capturedRootOfferApplied"]
      | undefined;

    if (request.capturedRootOffer && !request.offerId) {
      const cap = request.capturedRootOffer;
      if (cap.boundProductId && cap.boundProductId !== product.productId) {
        throw new ApplicationError(
          400,
          "CAPTURED_OFFER_PRODUCT_MISMATCH",
          `Captured listing offer is bound to '${cap.boundProductId}' and cannot override '${product.productId}'.`
        );
      }
      if (cap.captureToken) {
        if (!this.captureRegistry) {
          throw new ApplicationError(
            400,
            "CAPTURE_TOKEN_INVALID",
            "Capture session registry is unavailable to verify captureToken."
          );
        }
        const verifiedBinding = this.captureRegistry.verify(cap.captureToken);
        if (!verifiedBinding) {
          throw new ApplicationError(
            400,
            "CAPTURE_TOKEN_INVALID",
            "Capture token is invalid or expired. Re-confirm the captured listing."
          );
        }
        if (!verifiedBinding.allowedProductIds.includes(product.productId)) {
          throw new ApplicationError(
            400,
            "CAPTURED_OFFER_PRODUCT_MISMATCH",
            "Captured listing price is bound to a different product and cannot override this product's purchase price."
          );
        }
        if (
          verifiedBinding.amountMinor !== null &&
          (cap.amountMinor !== verifiedBinding.amountMinor ||
            cap.currency !== verifiedBinding.currency)
        ) {
          throw new ApplicationError(
            400,
            "CAPTURED_OFFER_TAMPERED",
            "Captured listing price does not match the confirmed capture session."
          );
        }
      }
      const sanitizedPage = sanitizeCapturedHttpUrl(cap.pageUrl);
      effectiveSelectedOfferId = null;

      if (cap.currency !== currency) {
        costItems.push({
          kind: "unresolved",
          costId: `purchase:${product.productId}`,
          targetKind: "Product",
          targetId: product.productId,
          name: product.name,
          role: "purchase",
          baselineRequired: true,
          incrementalRequired: true,
          alreadyOwnedQuantity: 0,
          issue: {
            code: "CURRENCY_MISMATCH",
            severity: "error",
            message: `Captured listing currency '${cap.currency}' does not match requested currency '${currency}'.`,
            targetKind: "Product",
            targetId: product.productId,
            appliesToBaseline: true,
            appliesToIncremental: true,
          },
        });
      } else {
        costItems.push({
          kind: "one_time",
          costId: `purchase:${product.productId}`,
          targetKind: "Product",
          targetId: product.productId,
          name: product.name,
          role: "purchase",
          unitAmountMinor: cap.amountMinor,
          baselineQuantity: 1,
          incrementalQuantity: 1,
          alreadyOwnedQuantity: 0,
          provenance: {
            targetKind: "Product",
            targetId: product.productId,
            dependencyAssertionId: null,
            offerId: null,
            observationId: "captured-root-offer",
            sourceIds: ["captured-listing"],
            sourceUrls: [sanitizedPage.url],
            observedAt: cap.capturedAt ?? effectiveAsOf,
            currency: cap.currency,
            dataClassification: "illustrative",
          },
        });

        capturedRootOfferApplied = {
          usedForAnalysis: true,
          capturedAmountMinor: cap.amountMinor,
          capturedCurrency: cap.currency,
          catalogLowestAmountMinor,
          sellerName: cap.sellerName ?? null,
          extractionMethod: cap.extractionMethod ?? "json_ld",
          userEdited: cap.userEdited ?? false,
          pageUrl: sanitizedPage.url,
          sourceType: "captured_listing",
          verified: false,
        };
      }
    } else if (
      rootSelection.status === "selected" &&
      rootSelection.unitAmountMinor !== null &&
      rootSelection.provenance
    ) {
      selectorIssues.push(...rootSelection.issues);
      costItems.push({
        kind: "one_time",
        costId: `purchase:${product.productId}`,
        targetKind: "Product",
        targetId: product.productId,
        name: product.name,
        role: "purchase",
        unitAmountMinor: rootSelection.unitAmountMinor,
        baselineQuantity: 1,
        incrementalQuantity: 1,
        alreadyOwnedQuantity: 0,
        provenance: rootSelection.provenance,
      });
    } else {
      costItems.push({
        kind: "unresolved",
        costId: `purchase:${product.productId}`,
        targetKind: "Product",
        targetId: product.productId,
        name: product.name,
        role: "purchase",
        baselineRequired: true,
        incrementalRequired: true,
        alreadyOwnedQuantity: 0,
        issue: rootSelection.issues[0],
      });
    }

    // 2. Resolved mandatory dependencies
    for (const dep of depResult.resolvedDependencies) {
      if (dep.targetKind === "Product") {
        const depOffers = await this.repo.getOffers(dep.targetId);
        const selected = selectProductOfferPrice({
          productId: dep.targetId,
          offers: depOffers,
          dependencyAssertionId: dep.assertionIds[0] ?? null,
          context: priceContext,
        });

        if (
          selected.status === "selected" &&
          selected.unitAmountMinor !== null &&
          selected.provenance
        ) {
          selectorIssues.push(...selected.issues);
          costItems.push({
            kind: "one_time",
            costId: `dep:${dep.targetKind}:${dep.targetId}`,
            targetKind: "Product",
            targetId: dep.targetId,
            name: dep.targetName,
            role: "mandatory_hardware",
            unitAmountMinor: selected.unitAmountMinor,
            baselineQuantity: dep.baselineQuantity,
            incrementalQuantity: dep.incrementalQuantity,
            alreadyOwnedQuantity: dep.alreadyOwnedQuantity,
            provenance: selected.provenance,
          });
        } else {
          costItems.push({
            kind: "unresolved",
            costId: `dep:${dep.targetKind}:${dep.targetId}`,
            targetKind: "Product",
            targetId: dep.targetId,
            name: dep.targetName,
            role: "mandatory_hardware",
            baselineRequired: dep.baselineQuantity > 0,
            incrementalRequired: dep.incrementalQuantity > 0,
            alreadyOwnedQuantity: dep.alreadyOwnedQuantity,
            issue: selected.issues[0],
          });
        }
      } else if (dep.targetKind === "Subscription") {
        const subPrices = await this.repo.getSubscriptionPrices(dep.targetId);
        const selected = selectEntityPrice({
          targetKind: "Subscription",
          targetId: dep.targetId,
          observations: subPrices,
          dependencyAssertionId: dep.assertionIds[0] ?? null,
          context: priceContext,
        });

        if (
          selected.status === "selected" &&
          selected.unitAmountMinor !== null &&
          selected.provenance
        ) {
          selectorIssues.push(...selected.issues);
          costItems.push({
            kind: "recurring",
            costId: `dep:${dep.targetKind}:${dep.targetId}`,
            targetKind: "Subscription",
            targetId: dep.targetId,
            name: dep.targetName,
            role: "subscription",
            unitAmountMinor: selected.unitAmountMinor,
            billingIntervalMonths: selected.billingIntervalMonths,
            freeTrialMonths: Number(dep.targetProperties.freeTrialMonths ?? 0),
            baselineQuantity: dep.baselineQuantity,
            incrementalQuantity: dep.incrementalQuantity,
            alreadyOwnedQuantity: dep.alreadyOwnedQuantity,
            provenance: selected.provenance,
          });
        } else {
          costItems.push({
            kind: "unresolved",
            costId: `dep:${dep.targetKind}:${dep.targetId}`,
            targetKind: "Subscription",
            targetId: dep.targetId,
            name: dep.targetName,
            role: "subscription",
            baselineRequired: dep.baselineQuantity > 0,
            incrementalRequired: dep.incrementalQuantity > 0,
            alreadyOwnedQuantity: dep.alreadyOwnedQuantity,
            issue: selected.issues[0],
          });
        }
      } else {
        const itemPrices = await this.repo.getCostItemPrices(dep.targetId);
        const selected = selectEntityPrice({
          targetKind: "CostItem",
          targetId: dep.targetId,
          observations: itemPrices,
          dependencyAssertionId: dep.assertionIds[0] ?? null,
          context: priceContext,
        });

        const firstReplacementMonth =
          typeof dep.targetProperties.firstReplacementMonth === "number"
            ? dep.targetProperties.firstReplacementMonth
            : null;
        const replacementIntervalMonths =
          typeof dep.targetProperties.replacementIntervalMonths === "number"
            ? dep.targetProperties.replacementIntervalMonths
            : null;

        if (
          selected.status === "selected" &&
          selected.unitAmountMinor !== null &&
          selected.provenance
        ) {
          const isReplacement =
            String(dep.targetProperties.itemType ?? "").includes("replacement") ||
            firstReplacementMonth !== null ||
            replacementIntervalMonths !== null;

          if (isReplacement) {
            costItems.push({
              kind: "replacement",
              costId: `dep:${dep.targetKind}:${dep.targetId}`,
              targetKind: "CostItem",
              targetId: dep.targetId,
              name: dep.targetName,
              role: "replacement",
              unitAmountMinor: selected.unitAmountMinor,
              firstReplacementMonth,
              replacementIntervalMonths,
              baselineQuantityPerEvent: dep.baselineQuantity,
              incrementalQuantityPerEvent: dep.incrementalQuantity,
              alreadyOwnedQuantity: dep.alreadyOwnedQuantity,
              provenance: selected.provenance,
            });
          } else {
            costItems.push({
              kind: "one_time",
              costId: `dep:${dep.targetKind}:${dep.targetId}`,
              targetKind: "CostItem",
              targetId: dep.targetId,
              name: dep.targetName,
              role: "consumable",
              unitAmountMinor: selected.unitAmountMinor,
              baselineQuantity: dep.baselineQuantity,
              incrementalQuantity: dep.incrementalQuantity,
              alreadyOwnedQuantity: dep.alreadyOwnedQuantity,
              provenance: selected.provenance,
            });
          }
        } else {
          costItems.push({
            kind: "unresolved",
            costId: `dep:${dep.targetKind}:${dep.targetId}`,
            targetKind: "CostItem",
            targetId: dep.targetId,
            name: dep.targetName,
            role: "replacement",
            baselineRequired: dep.baselineQuantity > 0,
            incrementalRequired: dep.incrementalQuantity > 0,
            alreadyOwnedQuantity: dep.alreadyOwnedQuantity,
            issue: selected.issues[0],
          });
        }
      }
    }

    const resolverErrorsAlreadyInCostItems: AnalysisIssue[] = [];
    for (const unresolved of depResult.unresolvedTargets) {
      costItems.push({
        kind: "unresolved",
        costId: `unresolved:${unresolved.targetKind}:${unresolved.targetId}:${unresolved.issue.code}`,
        targetKind: unresolved.targetKind,
        targetId: unresolved.targetId,
        name: unresolved.targetName,
        role:
          unresolved.targetKind === "Subscription"
            ? "subscription"
            : unresolved.targetKind === "CostItem"
              ? "replacement"
              : "mandatory_hardware",
        baselineRequired: unresolved.baselineRequired,
        incrementalRequired: unresolved.incrementalRequired,
        alreadyOwnedQuantity: unresolved.alreadyOwnedQuantity,
        issue: unresolved.issue,
      });
      resolverErrorsAlreadyInCostItems.push(unresolved.issue);
    }

    const residualResolverIssues = depResult.issues.filter(
      (issue) => !resolverErrorsAlreadyInCostItems.includes(issue)
    );

    // Deterministic alternative-path selection (e.g., local microSD vs cloud subscription):
    // never double-charge mutually exclusive storage fulfillment paths.
    const extraAssumptions: string[] = [];
    const extraWarnings: AnalysisIssue[] = [];
    let selectedStoragePath: "local" | "cloud" | "included_local" | "none" | null = null;

    const applicablePaths = depResult.evaluatedPaths.filter(
      (p) => p.applicable && !p.truncated && !p.hasCycle
    );
    const localRecordingTargets = new Set<string>();
    const cloudRecordingTargets = new Set<string>();
    for (const p of applicablePaths) {
      const leafId = p.nodeIds[p.nodeIds.length - 1];
      if (!leafId) continue;
      if (p.conditionCodes.includes("RECORDED_EVENT_HISTORY_LOCAL")) {
        localRecordingTargets.add(leafId);
      }
      if (
        p.conditionCodes.includes("RECORDED_EVENT_HISTORY_CLOUD") ||
        p.conditionCodes.includes("RECORDED_EVENT_HISTORY_CLOUD_ONLY")
      ) {
        cloudRecordingTargets.add(leafId);
      }
    }

    const estimateItemIncrementalTotal = (item: NormalizedCostItem): number => {
      if (item.kind === "one_time") {
        return item.unitAmountMinor * item.incrementalQuantity;
      }
      if (item.kind === "recurring") {
        const billableMonths = Math.max(0, request.horizonMonths - item.freeTrialMonths);
        const interval = item.billingIntervalMonths ?? 1;
        const charges = billableMonths === 0 ? 0 : Math.ceil(billableMonths / interval);
        return item.unitAmountMinor * charges * item.incrementalQuantity;
      }
      return Number.MAX_SAFE_INTEGER;
    };

    let filteredCostItems = costItems;
    let chosenPathConditionExclude: "RECORDED_EVENT_HISTORY_LOCAL" | "RECORDED_EVENT_HISTORY_CLOUD" | null = null;

    if (localRecordingTargets.size > 0 && cloudRecordingTargets.size > 0) {
      const localItems = costItems.filter(
        (i) => i.role !== "purchase" && localRecordingTargets.has(i.targetId)
      );
      const cloudItems = costItems.filter(
        (i) => i.role !== "purchase" && cloudRecordingTargets.has(i.targetId)
      );
      const localTotal = localItems.reduce(
        (acc, i) => acc + estimateItemIncrementalTotal(i),
        0
      );
      const cloudTotal = cloudItems.reduce(
        (acc, i) => acc + estimateItemIncrementalTotal(i),
        0
      );

      // Tie-break deterministically toward local when equal or cheaper; exclude losing alternative
      if (localTotal <= cloudTotal) {
        selectedStoragePath = "local";
        chosenPathConditionExclude = "RECORDED_EVENT_HISTORY_CLOUD";
        filteredCostItems = costItems.filter(
          (i) => i.role === "purchase" || !cloudRecordingTargets.has(i.targetId)
        );
        extraAssumptions.push(
          `Selected local storage path over ${request.horizonMonths} months ($${(localTotal / 100).toFixed(2)}) and excluded optional cloud subscription ($${(cloudTotal / 100).toFixed(2)}) to avoid double-charging.`
        );
      } else {
        selectedStoragePath = "cloud";
        chosenPathConditionExclude = "RECORDED_EVENT_HISTORY_LOCAL";
        filteredCostItems = costItems.filter(
          (i) => i.role === "purchase" || !localRecordingTargets.has(i.targetId)
        );
        extraAssumptions.push(
          `Selected cloud subscription path over ${request.horizonMonths} months ($${(cloudTotal / 100).toFixed(2)}) and excluded local microSD hardware ($${(localTotal / 100).toFixed(2)}) because cloud is lower over this horizon.`
        );
      }
    } else if (localRecordingTargets.size > 0) {
      selectedStoragePath = "local";
    } else if (cloudRecordingTargets.size > 0) {
      selectedStoragePath = "cloud";
    }

    const filteredApplicablePaths = chosenPathConditionExclude
      ? applicablePaths.filter((p) => !p.conditionCodes.includes(chosenPathConditionExclude))
      : applicablePaths;

    // Separate feature fulfillment report (additive for commercial or feature-profile requests)
    let featureFulfillment: FeatureFulfillmentReport | undefined;
    const isCommercial = product.catalogContext === "commercial";
    const usageProfile = context.usageScenario.usageProfile;
    const storagePref = context.usageScenario.storagePreference ?? "any";

    if (isCommercial || usageProfile) {
      const effectiveProfile = usageProfile ?? "recorded_event_history";
      if (effectiveProfile === "basic_monitoring") {
        featureFulfillment = {
          usageProfile: "basic_monitoring",
          storagePreference: storagePref,
          status: "supported",
          selectedStoragePath: "none",
          summary:
            "Core live viewing and motion alerts are supported without an ongoing storage subscription.",
          reasons: [
            "Feature profile 'basic_monitoring' excludes optional recorded-history storage upgrades.",
          ],
        };
      } else {
        // recorded_event_history — driven by Relate FeatureAssertion nodes + evaluated paths
        const historyAssertions = featureAssertions.filter(
          (fa) => fa.assertion.featureCode === "recorded_event_history"
        );
        const assertionIds = historyAssertions.map((fa) => fa.assertion.assertionId);
        const assertionSourceIds = [
          ...new Set(historyAssertions.flatMap((fa) => fa.sources.map((s) => s.sourceId))),
        ];

        const localAssertion = historyAssertions.find(
          (fa) =>
            fa.assertion.fulfillmentMode === "local_storage_option" ||
            fa.assertion.fulfillmentMode === "hub_option" ||
            fa.assertion.fulfillmentMode === "built_in"
        );
        const cloudAssertion = historyAssertions.find(
          (fa) => fa.assertion.fulfillmentMode === "subscription_option"
        );

        const storageAlternatives: StorageAlternativeOption[] = [];
        if (localRecordingTargets.size > 0) {
          const localItems = costItems.filter(
            (i) => i.role !== "purchase" && localRecordingTargets.has(i.targetId)
          );
          const localTotal = localItems.reduce(
            (acc, i) => acc + estimateItemIncrementalTotal(i),
            0
          );
          const primaryLocal = localItems[0];
          storageAlternatives.push({
            pathKind: "local",
            label: primaryLocal ? primaryLocal.name : "Local microSD storage",
            targetKind: primaryLocal?.targetKind === "CostItem" ? "CostItem" : null,
            targetId: primaryLocal?.targetId ?? null,
            estimatedIncrementalMinor: localTotal,
            billingIntervalMonths: null,
            selected: selectedStoragePath === "local",
            notes: localAssertion?.assertion.notes ?? null,
          });
        } else if (
          localAssertion &&
          localAssertion.assertion.fulfillmentMode === "hub_option" &&
          localAssertion.assertion.supportStatus === "supported"
        ) {
          storageAlternatives.push({
            pathKind: "included_local",
            label: "Included local hub storage (HomeBase 3 16 GB built-in)",
            targetKind: localAssertion.assertion.targetKind,
            targetId: localAssertion.assertion.targetId,
            estimatedIncrementalMinor: 0,
            billingIntervalMonths: null,
            selected: true,
            notes: localAssertion.assertion.notes,
          });
        }

        if (cloudRecordingTargets.size > 0) {
          const cloudItems = costItems.filter(
            (i) => i.role !== "purchase" && cloudRecordingTargets.has(i.targetId)
          );
          const cloudTotal = cloudItems.reduce(
            (acc, i) => acc + estimateItemIncrementalTotal(i),
            0
          );
          const primaryCloud = cloudItems[0];
          storageAlternatives.push({
            pathKind: "cloud",
            label: primaryCloud ? primaryCloud.name : "Cloud recording subscription",
            targetKind:
              primaryCloud?.targetKind === "Subscription" ? "Subscription" : null,
            targetId: primaryCloud?.targetId ?? null,
            estimatedIncrementalMinor: cloudTotal,
            billingIntervalMonths:
              primaryCloud?.kind === "recurring"
                ? primaryCloud.billingIntervalMonths
                : null,
            selected: selectedStoragePath === "cloud",
            notes: cloudAssertion?.assertion.notes ?? null,
          });
        }

        if (storagePref === "local") {
          if (localAssertion?.assertion.supportStatus === "unsupported") {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "unsupported",
              selectedStoragePath: "none",
              summary:
                localAssertion.assertion.notes ??
                `${product.name} does not support local-only recorded-event history.`,
              reasons: [
                "Relate FeatureAssertion marks local-only recorded-event history as unsupported.",
              ],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
            extraWarnings.push(
              createIssue({
                code: "FEATURE_UNSUPPORTED",
                severity: "warning",
                message: featureFulfillment.summary,
                targetKind: "Product",
                targetId: product.productId,
              })
            );
          } else if (
            localAssertion?.assertion.fulfillmentMode === "hub_option" &&
            localAssertion.assertion.supportStatus === "supported"
          ) {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "supported",
              selectedStoragePath: "included_local",
              summary:
                localAssertion.assertion.notes ??
                "Recorded-event history is included locally on the required hub with $0 recurring monthly fees.",
              reasons: [
                "Hub provides local event storage without a mandatory cloud subscription.",
              ],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
          } else if (selectedStoragePath === "local") {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "supported",
              selectedStoragePath: "local",
              summary:
                "Recorded-event history is fulfilled via local microSD storage with $0 recurring monthly subscription fees.",
              reasons: ["microSD local recording path selected."],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
          } else {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "unknown",
              selectedStoragePath: null,
              summary: "Local recorded-event history support is not confirmed in the catalog.",
              reasons: [],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
          }
        } else if (storagePref === "cloud") {
          if (cloudAssertion?.assertion.supportStatus === "unknown") {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "unknown",
              selectedStoragePath:
                localAssertion?.assertion.fulfillmentMode === "hub_option" &&
                localAssertion.assertion.supportStatus === "supported"
                  ? "included_local"
                  : null,
              summary:
                cloudAssertion.assertion.notes ??
                `No verified cloud-only subscription plan is modeled for ${product.name}.`,
              reasons: [
                "Relate FeatureAssertion marks cloud-only subscription pricing as unknown.",
              ],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
            extraWarnings.push(
              createIssue({
                code: "FEATURE_UNKNOWN",
                severity: "warning",
                message: featureFulfillment.summary,
                targetKind: "Product",
                targetId: product.productId,
              })
            );
          } else if (
            selectedStoragePath === "cloud" ||
            cloudAssertion?.assertion.supportStatus === "supported"
          ) {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "supported",
              selectedStoragePath: "cloud",
              summary:
                "Recorded-event history is supported with the selected cloud subscription (activation not assessed).",
              reasons: ["Cloud video history subscription path selected."],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
          } else {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "unknown",
              selectedStoragePath: null,
              summary: "Cloud recorded-event history support is not confirmed in the catalog.",
              reasons: [],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
          }
        } else {
          // storagePref === "any"
          if (
            localAssertion?.assertion.fulfillmentMode === "hub_option" &&
            localAssertion.assertion.supportStatus === "supported"
          ) {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "supported",
              selectedStoragePath: "included_local",
              summary:
                localAssertion.assertion.notes ??
                "Recorded-event history is included locally on the required hub with $0 recurring monthly fees.",
              reasons: [
                "Hub provides local event storage without a mandatory cloud subscription.",
              ],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
          } else if (selectedStoragePath === "local") {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "supported",
              selectedStoragePath: "local",
              summary:
                "Recorded-event history is fulfilled via local microSD storage with $0 recurring monthly subscription fees.",
              reasons: ["microSD local recording path selected."],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
          } else if (selectedStoragePath === "cloud") {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "supported",
              selectedStoragePath: "cloud",
              summary:
                "Recorded-event history is supported with the selected cloud subscription (activation not assessed).",
              reasons: ["Cloud video history subscription path selected."],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
          } else {
            featureFulfillment = {
              usageProfile: "recorded_event_history",
              storagePreference: storagePref,
              status: "unknown",
              selectedStoragePath: null,
              summary: "Recorded-event history path is not explicitly modeled.",
              reasons: [],
              featureAssertionIds: assertionIds,
              sourceIds: assertionSourceIds,
              storageAlternatives,
            };
          }
        }
      }
    }

    const tco = calculateTco({
      horizonMonths: request.horizonMonths,
      currency,
      dataClassification: product.dataClassification,
      catalogCoverage: product.catalogCoverage,
      costItems: filteredCostItems,
      resolverIssues: residualResolverIssues,
      selectorIssues,
    });

    const includeCompat = request.includeCompatibility !== false;

    const [optionalAddons, evidence, compatibility] = await Promise.all([
      this.repo.getOptionalAddons(request.productId),
      this.repo.getEvidenceForProduct(request.productId),
      includeCompat
        ? this.compatibilityService.analyzeWithContext(context, {
            integrations: (request.integrations ?? []).map((i) => ({
              ...i,
              mandatory: i.mandatory ?? true,
            })),
            productFirmwareVersion: request.productFirmwareVersion,
          })
        : Promise.resolve(undefined),
    ]);

    const combinedWarnings = [
      ...tco.warnings,
      ...selectorIssues.filter((issue) => issue.severity === "warning"),
      ...extraWarnings,
    ];
    const combinedAssumptions = [
      ...tco.assumptions,
      ...extraAssumptions,
      ...(capturedRootOfferApplied
        ? [
            "Root purchase price reflects the user-confirmed captured listing offer (unverified, request-scoped); downstream dependencies and recurring subscriptions continue to use Relate catalog pricing.",
          ]
        : []),
    ];

    const estimateEligibility: OwnershipAnalysisResponse["estimateEligibility"] =
      featureFulfillment?.status === "unsupported"
        ? "unsupported_feature"
        : featureFulfillment?.status === "unknown"
          ? "unknown_feature"
          : "eligible";
    const acquisitionOnlyNote =
      estimateEligibility === "unsupported_feature"
        ? `Hardware acquisition total only: ${product.name} does not support the requested ${featureFulfillment?.usageProfile ?? "feature"} (${featureFulfillment?.storagePreference ?? "any"}) configuration.`
        : estimateEligibility === "unknown_feature"
          ? `Feature support for ${product.name} is unverified for the requested configuration.`
          : null;

    return {
      productId: product.productId,
      product,
      selectedOfferId: effectiveSelectedOfferId,
      setupId: setup.setupId,
      setupSource: setup.sourceKind,
      horizonMonths: request.horizonMonths,
      currency,
      region: request.region ?? null,
      asOf: effectiveAsOf,
      freshnessPolicy: {
        verifiedMaxAgeDays: this.priceMaxAgeDays,
        illustrativePolicy:
          isCommercial
            ? `Commercial US catalog enforces a strict ${this.priceMaxAgeDays}-day price freshness window.`
            : "Synthetic illustrative fixtures remain eligible unless validUntil has passed.",
      },
      catalogContext: product.catalogContext ?? "illustrative",
      dataClassification: product.dataClassification,
      baseline: tco.baseline,
      incremental: tco.incremental,
      costBreakdown: tco.costBreakdown,
      applicableDependencyPaths: filteredApplicablePaths.map((p) => ({
        hopDepth: p.hopDepth,
        nodeIds: p.nodeIds,
        dependencyIds: p.dependencyIds,
        conditionCodes: p.conditionCodes,
      })),
      ...(featureFulfillment ? { featureFulfillment } : {}),
      estimateEligibility,
      acquisitionOnlyNote,
      optionalAddons,
      evidence,
      unknownCosts: tco.unknownCosts,
      warnings: combinedWarnings,
      assumptions: combinedAssumptions,
      coverage: tco.coverage,
      ...(capturedRootOfferApplied ? { capturedRootOfferApplied } : {}),
      ...(compatibility
        ? {
            compatibility: {
              compatibility: compatibility.compatibility,
              readiness: compatibility.readiness,
              requirements: compatibility.requirements,
              hardwareDependencies: compatibility.hardwareDependencies,
              integrations: compatibility.integrations,
              advertisedSupports: compatibility.advertisedSupports,
              issues: compatibility.issues,
              evidence: compatibility.evidence,
              coverage: compatibility.coverage,
              assumptions: compatibility.assumptions,
            },
          }
        : {}),
    };
  }
}
