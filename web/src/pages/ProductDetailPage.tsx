import { ArrowLeft, Check, FileText, GitBranch, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { apiClient } from "../api/client";
import type {
  OwnershipAnalysisResponseDto,
  ProductDetailResponse,
} from "../api/contracts";
import { ApiClientError } from "../api/errors";
import { AdvisorPanel } from "../components/advisor/AdvisorPanel";
import { ErrorPanel, LoadingPanel } from "../components/feedback/StatePanels";
import { ProductIllustration } from "../components/ui/ProductIllustration";
import {
  CompatibilityBadge,
  DataClassificationBadge,
  EstimateStatusBadge,
  ReadinessBadge,
  RequirementBadge,
} from "../components/ui/StatusBadges";
import { CostCompositionBar } from "../features/comparison/CostCompositionBar";
import { formatIsoDate } from "../lib/format-date";
import {
  formatEstimateHeadline,
  formatMinorCurrency,
} from "../lib/format-money";
import {
  formatConditionCodeLabel,
  formatOfferAvailabilityLabel,
  formatReasonCodeLabel,
  formatRequirementLabel,
  formatSetupDisplayName,
} from "../lib/labels";
import { useScenario } from "../state/scenario-context";

export function ProductDetailPage() {
  const { productId } = useParams<{ productId: string }>();
  const {
    state,
    setUsageProfile,
    setStoragePreference,
    setHorizonMonths,
    toggleProductSelection,
    openEvidence,
    getSetupRequestSlice,
  } = useScenario();

  const [detail, setDetail] = useState<ProductDetailResponse | null>(null);
  const [seededSetups, setSeededSetups] = useState<
    Array<{ setupId: string; name: string }>
  >([]);
  const [analysis, setAnalysis] =
    useState<OwnershipAnalysisResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const setupSlice = getSetupRequestSlice();
  const setupSliceKey = JSON.stringify(setupSlice);

  useEffect(() => {
    if (!productId) return;
    const controller = new AbortController();
    setLoading(true);
    setNotFound(false);
    setError(null);

    const parsedSetup = JSON.parse(setupSliceKey) as ReturnType<
      typeof getSetupRequestSlice
    >;

    const isCommercialId =
      state.catalogContext === "commercial" ||
      productId.startsWith("prod-comm-");

    Promise.all([
      apiClient.getProduct(productId, controller.signal),
      apiClient.getSetupOptions(
        isCommercialId ? "commercial" : "illustrative",
        controller.signal
      ),
      apiClient.analyzeProduct(
        {
          productId,
          ...parsedSetup,
          integrations: state.integrations,
          includeCompatibility: true,
          horizonMonths: state.horizonMonths,
          currency: state.currency,
          ...(isCommercialId
            ? {
                analysisMode: "verified" as const,
                usageScenario: {
                  usageProfile: state.usageProfile,
                  storagePreference: state.storagePreference,
                },
              }
            : {}),
        },
        controller.signal
      ),
    ])
      .then(([prodRes, setupOptsRes, analyzeRes]) => {
        setDetail(prodRes);
        setSeededSetups(setupOptsRes.seededSetups ?? []);
        setAnalysis(analyzeRes);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof ApiClientError && err.category === "not_found") {
          setNotFound(true);
        } else {
          setError(
            err instanceof ApiClientError
              ? err.message
              : "Failed to load product analysis."
          );
        }
        setLoading(false);
      });

    return () => controller.abort();
  }, [
    productId,
    state.catalogContext,
    state.usageProfile,
    state.storagePreference,
    state.horizonMonths,
    state.currency,
    state.integrations,
    setupSliceKey,
    reloadTick,
  ]);

  if (loading) {
    return <LoadingPanel label="Loading product ownership and compatibility..." />;
  }

  if (notFound) {
    return (
      <ErrorPanel
        title="Product not found"
        message={`No product matching '${productId ?? ""}' exists in the catalog.`}
        action={
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-medium text-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Discover</span>
          </Link>
        }
      />
    );
  }

  if (error || !detail || !analysis) {
    return (
      <ErrorPanel
        title="Unable to analyze product"
        message={error ?? "Analysis data unavailable."}
        onRetry={() => setReloadTick((t) => t + 1)}
      />
    );
  }

  const isSelected = state.selectedProductIds.includes(detail.product.productId);
  const compat = analysis.compatibility;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Discover</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {([12, 36, 60] as const).map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => setHorizonMonths(h)}
              aria-pressed={state.horizonMonths === h}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                state.horizonMonths === h
                  ? "bg-forest text-white"
                  : "border border-border bg-surface text-ink hover:bg-canvas"
              }`}
            >
              {h} months
            </button>
          ))}
        </div>
      </div>

      <section className="rounded-2xl border border-border bg-surface p-6">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div className="flex items-start gap-4">
            <ProductIllustration
              productType={detail.product.productType}
              variant={detail.product.variant}
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold text-ink">
                  {detail.product.name}
                </h1>
                <DataClassificationBadge
                  classification={detail.product.dataClassification}
                />
              </div>
              <p className="mt-1 text-sm text-muted">
                {detail.product.manufacturer} · Model {detail.product.model}
                {detail.product.variant ? ` (${detail.product.variant})` : ""} ·
                Type: {detail.product.productType}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <EstimateStatusBadge
                  status={analysis.baseline.status}
                  estimateEligibility={analysis.estimateEligibility}
                />
                {compat && (
                  <>
                    <CompatibilityBadge status={compat.compatibility.status} />
                    <ReadinessBadge status={compat.readiness.status} />
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => toggleProductSelection(detail.product.productId)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold ${
                isSelected
                  ? "bg-teal-soft text-forest"
                  : "bg-forest text-white hover:bg-forest-hover"
              }`}
            >
              {isSelected ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>In Comparison</span>
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add to Compare</span>
                </>
              )}
            </button>
            <Link
              to={`/explore?productId=${encodeURIComponent(detail.product.productId)}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-4 py-2 text-sm font-medium text-ink hover:border-teal"
            >
              <GitBranch className="h-4 w-4" aria-hidden="true" />
              <span>Explore Graph</span>
            </Link>
          </div>
        </div>

        <div className="mt-6 grid gap-4 border-t border-border pt-6 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-canvas p-4">
            <p className="text-xs font-medium text-muted">
              {analysis.estimateEligibility === "unsupported_feature"
                ? "Hardware acquisition only (feature unsupported)"
                : `Baseline ${analysis.horizonMonths}-month ownership cost`}
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-forest">
              {formatEstimateHeadline(analysis.baseline, analysis.currency)}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-canvas p-4">
            <p className="text-xs font-medium text-muted">
              {analysis.estimateEligibility === "unsupported_feature"
                ? "Personal hardware acquisition only ("
                : "Personal incremental cost ("}
              {formatSetupDisplayName(
                analysis.setupId,
                analysis.setupSource,
                state.customSetup?.name
              )}
              )
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-teal">
              {formatEstimateHeadline(analysis.incremental, analysis.currency)}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <CostCompositionBar
            breakdown={analysis.costBreakdown}
            perspective={state.setupMode === "none" ? "baseline" : "incremental"}
            currency={analysis.currency}
          />
        </div>

        {(analysis.catalogContext === "commercial" || analysis.featureFulfillment) && (
          <div className="mt-5 space-y-3 rounded-xl border border-border bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                  Feature Goal:
                </span>
                <button
                  type="button"
                  aria-pressed={state.usageProfile === "recorded_event_history"}
                  onClick={() => setUsageProfile("recorded_event_history")}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    state.usageProfile === "recorded_event_history"
                      ? "bg-forest text-white"
                      : "border border-border bg-surface text-ink"
                  }`}
                >
                  Review recorded events
                </button>
                <button
                  type="button"
                  aria-pressed={state.usageProfile === "basic_monitoring"}
                  onClick={() => setUsageProfile("basic_monitoring")}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    state.usageProfile === "basic_monitoring"
                      ? "bg-forest text-white"
                      : "border border-border bg-surface text-ink"
                  }`}
                >
                  Live viewing only
                </button>
              </div>
              {state.usageProfile === "recorded_event_history" && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Storage:
                  </span>
                  {(["any", "local", "cloud"] as const).map((pref) => (
                    <button
                      key={pref}
                      type="button"
                      aria-pressed={state.storagePreference === pref}
                      onClick={() => setStoragePreference(pref)}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                        state.storagePreference === pref
                          ? "bg-emerald-800 text-white"
                          : "border border-border bg-surface text-ink"
                      }`}
                    >
                      {pref === "any" ? "Any" : pref === "local" ? "Local" : "Cloud"}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {analysis.featureFulfillment && (
              <div className="space-y-2 border-t border-border pt-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-ink">{analysis.featureFulfillment.summary}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      analysis.featureFulfillment.status === "supported"
                        ? "bg-emerald-100 text-emerald-900"
                        : analysis.featureFulfillment.status === "unsupported"
                          ? "bg-red-100 text-red-900"
                          : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    {analysis.featureFulfillment.status === "supported"
                      ? "Supported"
                      : analysis.featureFulfillment.status === "unsupported"
                        ? "Unsupported"
                        : "Unknown"}
                  </span>
                </div>
                {analysis.acquisitionOnlyNote && (
                  <p className="rounded-md bg-danger-bg/60 px-2.5 py-1.5 text-xs font-medium text-danger-ink">
                    {analysis.acquisitionOnlyNote}
                  </p>
                )}
                {analysis.warnings.some(
                  (w) => w.code === "REFERENCE_PRICE_UNVERIFIED_AVAILABILITY"
                ) && (
                  <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                    Reference price · Estimated using official reference pricing (merchant availability not verified).
                  </p>
                )}
                {analysis.featureFulfillment.storageAlternatives &&
                  analysis.featureFulfillment.storageAlternatives.length > 0 && (
                    <div
                      data-testid="storage-alternatives-list"
                      className="flex flex-wrap gap-2 text-[11px] text-muted"
                    >
                      {analysis.featureFulfillment.storageAlternatives.map((alt, idx) => (
                        <span
                          key={`${alt.pathKind}-${alt.targetId ?? idx}`}
                          className={`rounded-md border px-2 py-0.5 ${
                            alt.selected
                              ? "border-teal bg-teal-soft font-medium text-forest"
                              : "border-border bg-canvas"
                          }`}
                        >
                          {alt.label} (
                          {formatMinorCurrency(
                            alt.estimatedIncrementalMinor,
                            analysis.currency
                          )}
                          {alt.selected ? " · active" : ""})
                        </span>
                      ))}
                    </div>
                  )}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-surface p-6">
          <h2 className="text-base font-semibold text-ink">
            Itemized Ownership Breakdown
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th className="py-2 pr-3">Item</th>
                  <th className="py-2 pr-3">Baseline</th>
                  <th className="py-2 pr-3">Incremental</th>
                  <th className="py-2 text-right">Evidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {analysis.costBreakdown.map((line) => (
                  <tr key={line.costId}>
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-ink">{line.name}</p>
                      <p className="text-xs text-muted">
                        {line.kind.replace("_", " ")}
                        {line.numberOfCharges !== null
                          ? ` · ${line.numberOfCharges} charges`
                          : ""}
                        {line.alreadyOwned ? " · Owned in setup" : ""}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {formatMinorCurrency(
                        line.baselineAmountMinor,
                        analysis.currency
                      )}
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {formatMinorCurrency(
                        line.incrementalAmountMinor,
                        analysis.currency
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      {line.provenance && (
                        <button
                          type="button"
                          onClick={() => {
                            const matchedPrice =
                              analysis.evidence.priceEvidence.find(
                                (p) =>
                                  p.observation.observationId ===
                                  line.provenance?.observationId
                              );
                            openEvidence({
                              title: line.name,
                              subtitle: `Cost breakdown provenance (${line.kind})`,
                              assertionId: line.provenance?.dependencyAssertionId,
                              observationId: line.provenance?.observationId,
                              observedAt: line.provenance?.observedAt,
                              amountMinor: line.unitAmountMinor,
                              currency: line.provenance?.currency,
                              dataClassification:
                                line.provenance?.dataClassification,
                              sources: matchedPrice?.sources ?? [],
                              fallbackSourceIds: line.provenance?.sourceIds,
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-forest hover:bg-canvas"
                        >
                          <FileText className="h-3 w-3" aria-hidden="true" />
                          <span>Evidence</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {analysis.optionalAddons.length > 0 && (
            <div className="mt-5 border-t border-border pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                Optional Add-ons (Excluded from Mandatory TCO)
              </h3>
              <ul className="mt-2 space-y-1.5 text-sm">
                {analysis.optionalAddons.map((addon) => (
                  <li
                    key={addon.dependencyId}
                    className="flex items-center justify-between text-ink"
                  >
                    <span>{addon.targetName}</span>
                    <span className="text-xs text-muted">
                      {formatConditionCodeLabel(addon.conditionCode)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="rounded-xl border border-border bg-surface p-6">
            <h2 className="text-base font-semibold text-ink">
              Merchant Offers ({detail.offers.length})
            </h2>
            <ul className="mt-3 space-y-2.5 text-sm">
              {detail.offers.map((entry) => {
                const latest = entry.priceObservations[0];
                return (
                  <li
                    key={entry.offer.offerId}
                    className="flex items-center justify-between rounded-lg border border-border bg-canvas px-3 py-2.5"
                  >
                    <div>
                      <p className="font-medium text-ink">
                        {entry.merchant.name}
                      </p>
                      <p className="text-xs text-muted">
                        SKU: {entry.offer.sellerSku} ·{" "}
                        {formatOfferAvailabilityLabel(entry.offer.availability)}
                        {latest
                          ? ` · Observed ${formatIsoDate(latest.observation.observedAt)}`
                          : ""}
                      </p>
                    </div>
                    <span className="font-bold tabular-nums text-forest">
                      {latest
                        ? formatMinorCurrency(
                            latest.observation.amountMinor,
                            latest.observation.currency
                          )
                        : "N/A"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          {compat && (
            <div className="rounded-xl border border-border bg-surface p-6">
              <h2 className="text-base font-semibold text-ink">
                Technical Requirements &amp; Readiness
              </h2>
              {compat.requirements.length === 0 ? (
                <p className="mt-2 text-sm text-muted">
                  No modeled technical requirements on this product.
                </p>
              ) : (
                <ul className="mt-3 space-y-2.5 text-sm">
                  {compat.requirements.map((req) => (
                    <li
                      key={`${req.subjectProductId}:${req.requirementId}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-canvas px-3 py-2"
                    >
                      <div>
                        <p className="font-medium text-ink">
                          {formatRequirementLabel(
                            req.key,
                            req.operator,
                            req.expectedValue,
                            req.unit
                          )}
                        </p>
                        <p className="text-xs text-muted">
                          For {req.subjectProductName} &middot;{" "}
                          {formatReasonCodeLabel(req.reasonCode)}
                        </p>
                      </div>
                      <RequirementBadge status={req.status} />
                    </li>
                  ))}
                </ul>
              )}

              {compat.readiness.actions.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-border pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Required Actions
                  </p>
                  {compat.readiness.actions.map((act, idx) => (
                    <div
                      key={`${act.kind}:${idx}`}
                      className="rounded-lg border border-caution/30 bg-caution-bg/50 px-3 py-2 text-xs text-ink"
                    >
                      <p className="font-semibold">{act.title}</p>
                      <p className="mt-0.5 text-muted">{act.description}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <AdvisorPanel
        productIds={[analysis.productId]}
        catalogContext={analysis.catalogContext ?? state.catalogContext}
        seededSetups={seededSetups}
      />
    </div>
  );
}
