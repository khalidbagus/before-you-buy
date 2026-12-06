import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileText,
  GitBranch,
  Layers,
  Plus,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { apiClient } from "../api/client";
import type {
  CompatibilityStatus,
  CostBreakdownLineDto,
  IntegrationRequestDto,
  OwnershipAnalysisResponseDto,
  ProductComparisonResponseDto,
  ProductListItem,
  SetupOptionsResponseDto,
  SourceDto,
} from "../api/contracts";
import { ApiClientError } from "../api/errors";
import { AdvisorPanel } from "../components/advisor/AdvisorPanel";
import {
  EmptyPanel,
  ErrorPanel,
  LoadingPanel,
} from "../components/feedback/StatePanels";
import { ProductIllustration } from "../components/ui/ProductIllustration";
import {
  CompatibilityBadge,
  DataClassificationBadge,
  EstimateStatusBadge,
  ReadinessBadge,
  RequirementBadge,
} from "../components/ui/StatusBadges";
import { CostCompositionBar } from "../features/comparison/CostCompositionBar";
import { buildComparisonInsight } from "../lib/format-insight";
import {
  formatEstimateHeadline,
  formatMinorCurrency,
} from "../lib/format-money";
import {
  formatConditionCodeLabel,
  formatExplanationCodeLabel,
  formatFeatureScopeLabel,
  formatIntegrationTargetLabel,
  formatReasonCodeLabel,
  formatRequirementLabel,
  formatSetupDisplayName,
} from "../lib/labels";
import { useScenario } from "../state/scenario-context";

const HORIZONS = [12, 36, 60] as const;

function resolveBreakdownSources(
  line: CostBreakdownLineDto,
  analysis: OwnershipAnalysisResponseDto
): {
  sources: SourceDto[];
  observedAt: string | null;
  verificationStatus: string | null;
  notes: string | null;
} {
  const sources: SourceDto[] = [];
  const seen = new Set<string>();
  const targetSourceIds = new Set(line.provenance?.sourceIds ?? []);

  for (const pe of analysis.evidence.priceEvidence) {
    if (
      pe.observation.observationId === line.provenance?.observationId ||
      pe.subjectId === line.targetId
    ) {
      for (const s of pe.sources) {
        if (!seen.has(s.sourceId)) {
          seen.add(s.sourceId);
          sources.push(s);
        }
      }
    }
  }

  let verificationStatus: string | null = null;
  let notes: string | null = null;
  for (const de of analysis.evidence.dependencyEvidence) {
    if (
      de.assertion.assertionId === line.provenance?.dependencyAssertionId ||
      de.targetId === line.targetId
    ) {
      verificationStatus = de.assertion.verificationStatus;
      notes = de.assertion.notes;
      for (const s of de.sources) {
        if (!seen.has(s.sourceId)) {
          seen.add(s.sourceId);
          sources.push(s);
        }
      }
    }
  }

  if (sources.length === 0 && targetSourceIds.size > 0) {
    for (const ce of analysis.evidence.compatibilityEvidence) {
      for (const s of ce.sources) {
        if (targetSourceIds.has(s.sourceId) && !seen.has(s.sourceId)) {
          seen.add(s.sourceId);
          sources.push(s);
        }
      }
    }
  }

  return {
    sources,
    observedAt: line.provenance?.observedAt ?? null,
    verificationStatus,
    notes,
  };
}

export function ComparePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initializedFromUrlRef = useRef(false);

  const {
    state,
    setUsageProfile,
    setStoragePreference,
    setSelectedProductIds,
    toggleProductSelection,
    setHorizonMonths,
    setCostPerspective,
    setIntegrations,
    openEvidence,
    getSetupRequestSlice,
  } = useScenario();

  const [setupOptions, setSetupOptions] =
    useState<SetupOptionsResponseDto | null>(null);
  const [catalogProducts, setCatalogProducts] = useState<ProductListItem[]>([]);
  const [comparison, setComparison] =
    useState<ProductComparisonResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Add-integration draft state
  const [draftTargetId, setDraftTargetId] = useState("");
  const [draftScope, setDraftScope] = useState("voice_and_live_view");
  const [draftMandatory, setDraftMandatory] = useState(true);
  const [addCameraId, setAddCameraId] = useState("");
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);

  // Apply non-sensitive URL params once on initial mount
  useEffect(() => {
    if (initializedFromUrlRef.current) return;
    initializedFromUrlRef.current = true;

    const urlProducts = searchParams.get("products");
    const urlHorizon = searchParams.get("horizon");

    if (urlProducts) {
      const parsed = urlProducts
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id.length > 0)
        .slice(0, 5);
      if (parsed.length > 0) {
        setSelectedProductIds(parsed);
      }
    }

    if (urlHorizon) {
      const h = Number(urlHorizon);
      if (h === 12 || h === 36 || h === 60) {
        setHorizonMonths(h);
      }
    }
  }, [searchParams, setHorizonMonths, setSelectedProductIds]);

  // Keep non-sensitive URL search params synced with selected products and horizon
  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (state.selectedProductIds.length > 0) {
      nextParams.set("products", state.selectedProductIds.join(","));
    }
    nextParams.set("horizon", String(state.horizonMonths));

    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [
    state.selectedProductIds,
    state.horizonMonths,
    searchParams,
    setSearchParams,
  ]);

  // Fetch setup options & camera list for inline selectors
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      apiClient.getSetupOptions(state.catalogContext, controller.signal),
      apiClient.listProducts(
        { productType: "camera", catalogContext: state.catalogContext },
        controller.signal
      ),
    ])
      .then(([opts, prods]) => {
        setSetupOptions(opts);
        setCatalogProducts(prods.products);
        setDraftTargetId(opts.ecosystems[0]?.ecosystemId ?? "");
        if (
          opts.supportedIntegrationFeatureScopes.length > 0 &&
          !opts.supportedIntegrationFeatureScopes.includes(draftScope)
        ) {
          setDraftScope(opts.supportedIntegrationFeatureScopes[0]);
        }
      })
      .catch(() => {
        // Non-fatal for inline selectors; main comparison handles errors
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.catalogContext]);

  const setupSlice = getSetupRequestSlice();
  const setupSliceKey = JSON.stringify(setupSlice);

  // Trigger comparison POST whenever inputs change
  useEffect(() => {
    if (state.selectedProductIds.length < 2) {
      setComparison(null);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const parsedSetup = JSON.parse(setupSliceKey) as ReturnType<
      typeof getSetupRequestSlice
    >;

    apiClient
      .compareProducts(
        {
          products: state.selectedProductIds,
          ...parsedSetup,
          integrations: state.integrations,
          includeCompatibility: true,
          horizonMonths: state.horizonMonths,
          currency: state.currency,
          ...(state.catalogContext === "commercial"
            ? {
                usageScenario: {
                  usageProfile: state.usageProfile,
                  storagePreference: state.storagePreference,
                },
              }
            : {}),
        },
        controller.signal
      )
      .then((res) => {
        setComparison(res);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to run comparison."
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [
    state.catalogContext,
    state.usageProfile,
    state.storagePreference,
    state.selectedProductIds,
    state.horizonMonths,
    state.currency,
    state.integrations,
    setupSliceKey,
    reloadTick,
  ]);

  const unselectedCameras = useMemo(
    () =>
      catalogProducts.filter(
        (p) => !state.selectedProductIds.includes(p.productId)
      ),
    [catalogProducts, state.selectedProductIds]
  );

  const activeRanking = useMemo(() => {
    if (!comparison) return null;
    const hasFeatureExclusions = comparison.analyses.some(
      (a) => a.featureFulfillment && a.featureFulfillment.status !== "supported"
    );
    return state.costPerspective === "incremental"
      ? hasFeatureExclusions
        ? (comparison.featureEligibleIncrementalRanking ?? comparison.incrementalRanking)
        : comparison.incrementalRanking
      : hasFeatureExclusions
        ? (comparison.featureEligibleBaselineRanking ?? comparison.baselineRanking)
        : comparison.baselineRanking;
  }, [comparison, state.costPerspective]);

  const compatibleOnlyRanking = useMemo(() => {
    if (!comparison || state.integrations.length === 0) return null;
    return state.costPerspective === "incremental"
      ? (comparison.featureAndCompatibilityIncrementalRanking ??
          comparison.compatibleOnlyIncrementalRanking)
      : (comparison.featureAndCompatibilityBaselineRanking ??
          comparison.compatibleOnlyBaselineRanking);
  }, [comparison, state.costPerspective, state.integrations.length]);

  const rankByProductId = useMemo(() => {
    const map = new Map<
      string,
      {
        rank: number;
        totalMinor: number;
        deltaFromLowestMinor: number;
        tiedWithProductIds: string[];
      }
    >();
    if (!activeRanking) return map;
    for (const item of activeRanking.ranked) {
      map.set(item.productId, item);
    }
    return map;
  }, [activeRanking]);

  const excludedByProductId = useMemo(() => {
    const map = new Map<string, { status: string; reasons: string[] }>();
    if (!activeRanking) return map;
    for (const ex of activeRanking.excluded) {
      map.set(ex.productId, { status: ex.status, reasons: ex.reasons });
    }
    return map;
  }, [activeRanking]);

  const setupLabel = formatSetupDisplayName(
    state.selectedSetupId,
    state.setupMode,
    state.customSetup?.name
  );

  const comparisonInsight = useMemo(() => {
    if (!comparison) return null;
    return buildComparisonInsight(comparison, state.costPerspective);
  }, [comparison, state.costPerspective]);

  function handleAddIntegration() {
    if (!draftTargetId || !setupOptions) return;
    const isEcosystem = setupOptions.ecosystems.some(
      (e) => e.ecosystemId === draftTargetId
    );
    const targetKind: IntegrationRequestDto["targetKind"] = isEcosystem
      ? "Ecosystem"
      : "Protocol";

    const exists = state.integrations.some(
      (item) =>
        item.targetId === draftTargetId &&
        item.targetKind === targetKind &&
        item.featureScope === draftScope
    );
    if (exists) return;

    setIntegrations([
      ...state.integrations,
      {
        targetId: draftTargetId,
        targetKind,
        featureScope: draftScope,
        mandatory: draftMandatory,
      },
    ]);
  }

  function handleRemoveIntegration(index: number) {
    setIntegrations(state.integrations.filter((_, idx) => idx !== index));
  }

  function handleAddCamera() {
    if (!addCameraId) return;
    if (state.selectedProductIds.length >= 5) return;
    if (!state.selectedProductIds.includes(addCameraId)) {
      setSelectedProductIds([...state.selectedProductIds, addCameraId]);
    }
    setAddCameraId("");
  }

  function formatBreakdownValue(
    amountMinor: number | null,
    currency: string
  ): string {
    if (amountMinor === null) return "Unresolved";
    return formatMinorCurrency(amountMinor, currency);
  }

  return (
    <div className="space-y-6 pb-20">
      {/* Header & Compact Mobile-First Controls */}
      <section className="rounded-xl border border-border bg-surface p-4 sm:p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
              Compare Ownership &amp; Compatibility
            </h1>
            <p className="mt-1 hidden max-w-2xl text-sm text-ink-muted sm:block">
              Side-by-side multi-hop Total Cost of Ownership, hardware
              readiness, and evidence-backed ecosystem compatibility from the
              Relate graph.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/setup"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Setup
            </Link>
            <Link
              to="/"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Browse Catalog
            </Link>
          </div>
        </div>

        {/* Commercial Feature-Based Ownership Profile Bar */}
        {state.catalogContext === "commercial" && (
          <div
            data-testid="feature-profile-controls"
            className="mt-4 flex flex-wrap items-center gap-4 border-t border-border pt-4"
          >
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                Desired Camera Feature
              </span>
              <div
                className="mt-1 inline-flex rounded-lg border border-border bg-canvas p-1"
                role="group"
                aria-label="Desired camera feature"
              >
                <button
                  type="button"
                  data-testid="feature-profile-recorded"
                  aria-pressed={state.usageProfile === "recorded_event_history"}
                  onClick={() => setUsageProfile("recorded_event_history")}
                  className={`rounded-md px-3 py-1 text-xs font-semibold ${
                    state.usageProfile === "recorded_event_history"
                      ? "bg-forest text-white"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Review recorded events
                </button>
                <button
                  type="button"
                  data-testid="feature-profile-basic"
                  aria-pressed={state.usageProfile === "basic_monitoring"}
                  onClick={() => setUsageProfile("basic_monitoring")}
                  className={`rounded-md px-3 py-1 text-xs font-semibold ${
                    state.usageProfile === "basic_monitoring"
                      ? "bg-forest text-white"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Live viewing only
                </button>
              </div>
            </div>

            {state.usageProfile === "recorded_event_history" && (
              <div>
                <span className="block text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  Storage Preference
                </span>
                <div
                  className="mt-1 inline-flex rounded-lg border border-border bg-canvas p-1"
                  role="group"
                  aria-label="Storage preference"
                >
                  {(
                    [
                      { value: "any", label: "Any (lowest cost)" },
                      { value: "local", label: "Local storage" },
                      { value: "cloud", label: "Cloud storage" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      data-testid={`storage-pref-${opt.value}`}
                      aria-pressed={state.storagePreference === opt.value}
                      onClick={() => setStoragePreference(opt.value)}
                      className={`rounded-md px-3 py-1 text-xs font-semibold ${
                        state.storagePreference === opt.value
                          ? "bg-emerald-800 text-white"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Always-Visible Compact Horizon + Setup Summary Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="inline-flex rounded-lg border border-border bg-canvas p-1"
              role="group"
              aria-label="Ownership horizon"
            >
              {HORIZONS.map((h) => (
                <button
                  key={h}
                  type="button"
                  aria-pressed={state.horizonMonths === h}
                  onClick={() => setHorizonMonths(h)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    state.horizonMonths === h
                      ? "bg-forest text-white"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {h} mo
                </button>
              ))}
            </div>

            <Link
              to="/setup"
              className="rounded-lg border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:border-teal"
            >
              Setup: <strong>{setupLabel}</strong>
            </Link>
          </div>

          <button
            type="button"
            aria-expanded={mobileSettingsOpen}
            onClick={() => setMobileSettingsOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-3 py-1.5 text-xs font-semibold text-ink md:hidden"
          >
            <span>Scenario &amp; integration settings</span>
            {mobileSettingsOpen ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Collapsible Advanced Configuration on Mobile / Always Open on Desktop */}
        <div
          className={`${
            mobileSettingsOpen ? "block" : "hidden"
          } md:block mt-4 space-y-4 border-t border-border pt-4`}
        >
          <div className="grid gap-4 md:grid-cols-12">
            {/* Cost Perspective */}
            <div className="md:col-span-6">
              <span className="block text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Cost Perspective
              </span>
              <div
                className="mt-2 inline-flex rounded-lg border border-border bg-canvas p-1"
                role="group"
                aria-label="Cost perspective"
              >
                <button
                  type="button"
                  aria-pressed={state.costPerspective === "incremental"}
                  onClick={() => setCostPerspective("incremental")}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    state.costPerspective === "incremental"
                      ? "bg-forest text-white"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Personal (With Your Setup)
                </button>
                <button
                  type="button"
                  aria-pressed={state.costPerspective === "baseline"}
                  onClick={() => setCostPerspective("baseline")}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    state.costPerspective === "baseline"
                      ? "bg-forest text-white"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  Baseline (No Owned Gear)
                </button>
              </div>
            </div>

            {/* Selected Cameras Strip */}
            <div className="md:col-span-6">
              <span className="block text-xs font-semibold uppercase tracking-wide text-ink-muted">
                Selected Cameras ({state.selectedProductIds.length}/5)
              </span>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {state.selectedProductIds.map((pid) => {
                  const matched = catalogProducts.find(
                    (c) => c.productId === pid
                  );
                  return (
                    <span
                      key={pid}
                      className="inline-flex items-center gap-1.5 rounded-full border border-teal/30 bg-teal-soft px-3 py-1 text-xs font-medium text-forest"
                    >
                      {matched ? matched.name : pid}
                      <button
                        type="button"
                        onClick={() => toggleProductSelection(pid)}
                        aria-label={`Remove ${matched ? matched.name : pid} from comparison`}
                        className="rounded-full p-0.5 hover:bg-teal/15"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </span>
                  );
                })}
                {unselectedCameras.length > 0 &&
                  state.selectedProductIds.length < 5 && (
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="add-compare-camera" className="sr-only">
                        Add camera to comparison
                      </label>
                      <select
                        id="add-compare-camera"
                        value={addCameraId}
                        onChange={(e) => setAddCameraId(e.target.value)}
                        className="rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-ink"
                      >
                        <option value="">Add camera...</option>
                        {unselectedCameras.map((cam) => (
                          <option key={cam.productId} value={cam.productId}>
                            {cam.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleAddCamera}
                        disabled={!addCameraId}
                        className="rounded-lg bg-forest px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-40"
                      >
                        Add
                      </button>
                    </div>
                  )}
              </div>
            </div>
          </div>

          {/* Desired Integrations Bar */}
          <div className="border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Desired Ecosystem Integrations
                </span>
                <p className="text-xs text-ink-muted">
                  Check compatibility against specific ecosystems or protocols
                  with explicit graph evidence.
                </p>
              </div>
              {setupOptions && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Select ecosystem or protocol"
                    value={draftTargetId}
                    onChange={(e) => setDraftTargetId(e.target.value)}
                    className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-ink"
                  >
                    <optgroup label="Ecosystems">
                      {setupOptions.ecosystems.map((e) => (
                        <option key={e.ecosystemId} value={e.ecosystemId}>
                          {e.name}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Protocols">
                      {setupOptions.protocols.map((p) => (
                        <option key={p.protocolId} value={p.protocolId}>
                          {p.name}
                        </option>
                      ))}
                    </optgroup>
                  </select>

                  <select
                    aria-label="Select feature scope"
                    value={draftScope}
                    onChange={(e) => setDraftScope(e.target.value)}
                    className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-ink"
                  >
                    {setupOptions.supportedIntegrationFeatureScopes.map(
                      (scope) => (
                        <option key={scope} value={scope}>
                          {formatFeatureScopeLabel(scope)}
                        </option>
                      )
                    )}
                  </select>

                  <label className="inline-flex items-center gap-1.5 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={draftMandatory}
                      onChange={(e) => setDraftMandatory(e.target.checked)}
                      className="rounded border-border"
                    />
                    Required
                  </label>

                  <button
                    type="button"
                    onClick={handleAddIntegration}
                    className="inline-flex items-center gap-1 rounded-lg border border-teal bg-teal-soft px-3 py-1.5 text-xs font-semibold text-forest hover:bg-teal/15"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Check Integration
                  </button>
                </div>
              )}
            </div>

            {state.integrations.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {state.integrations.map((item, idx) => (
                  <span
                    key={`${item.targetKind}-${item.targetId}-${item.featureScope}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2.5 py-1 text-xs text-ink"
                  >
                    <Layers className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                    <span className="font-semibold">
                      {formatIntegrationTargetLabel(item.targetId)}
                    </span>
                    <span className="text-ink-muted">
                      ({formatFeatureScopeLabel(item.featureScope)})
                    </span>
                    {item.mandatory && (
                      <span className="rounded bg-amber-soft px-1.5 py-0.5 text-[10px] font-semibold text-amber">
                        Required
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveIntegration(idx)}
                      aria-label={`Remove ${item.targetId} integration check`}
                      className="ml-1 rounded p-0.5 text-ink-muted hover:bg-border/40 hover:text-ink"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Main Comparison Body */}
      {state.selectedProductIds.length < 2 ? (
        <EmptyPanel
          title="Select 2 to 5 products to compare"
          message="Choose at least two cameras from the catalog or use the Add camera dropdown above to run a multi-hop Total Cost of Ownership and compatibility comparison."
          action={
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white hover:bg-teal-hover"
            >
              Go to Catalog
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          }
        />
      ) : loading && !comparison ? (
        <LoadingPanel label="Running graph traversal for comparison..." />
      ) : error ? (
        <ErrorPanel
          title="Comparison failed"
          message={error}
          onRetry={() => setReloadTick((n) => n + 1)}
        />
      ) : comparison ? (
        <>
          {/* Consumer-Oriented Insight Banner */}
          {comparisonInsight && (
            <section
              aria-label="What this means for your purchase"
              className="rounded-xl border border-teal/30 bg-teal-soft/50 p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-forest">
                    What this means for your purchase ({state.horizonMonths}{" "}
                    months &middot;{" "}
                    {state.costPerspective === "incremental"
                      ? "With your setup"
                      : "Baseline"}
                    )
                  </span>
                  <p className="text-sm sm:text-base font-bold text-ink">
                    {comparisonInsight.headline}
                  </p>
                  {comparisonInsight.tradeoffDetail && (
                    <p className="text-xs sm:text-sm font-medium text-forest">
                      {comparisonInsight.tradeoffDetail}
                    </p>
                  )}

                  {/* Adjacent Financial + Compatibility Snapshots */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {comparisonInsight.productSnapshots.map((snap) => (
                      <div
                        key={`snap-${snap.productId}`}
                        className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs"
                      >
                        <span className="font-semibold text-ink">
                          {snap.productName}:
                        </span>
                        <span className="font-mono font-bold text-forest tabular-nums">
                          {snap.costText}
                        </span>
                        {snap.compatibilityStatus && (
                          <CompatibilityBadge
                            status={
                              snap.compatibilityStatus as CompatibilityStatus
                            }
                          />
                        )}
                      </div>
                    ))}
                  </div>

                  {comparisonInsight.exclusionNotice && (
                    <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber/30 bg-amber-soft/70 px-3 py-2 text-xs text-amber">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <div>
                        <span className="font-semibold">
                          Excluded from deterministic cost ranking:
                        </span>{" "}
                        {comparisonInsight.exclusionNotice}
                      </div>
                    </div>
                  )}
                </div>
                {loading && (
                  <span className="text-xs font-medium text-teal">
                    Updating&hellip;
                  </span>
                )}
              </div>
            </section>
          )}

          <AdvisorPanel
            productIds={comparison.analyses.map((a) => a.productId)}
            catalogContext={comparison.catalogContext ?? state.catalogContext}
            seededSetups={setupOptions?.seededSetups ?? []}
          />

          {/* Side-by-Side Overview Cards (balanced 2-column for 2 cameras) */}
          <section
            aria-label="Product comparison summary"
            className={
              comparison.analyses.length === 2
                ? "grid gap-5 md:grid-cols-2"
                : "grid gap-5 md:grid-cols-2 xl:grid-cols-3"
            }
          >
            {comparison.analyses.map((analysis) => {
              const ranked = rankByProductId.get(analysis.productId);
              const excluded = excludedByProductId.get(analysis.productId);
              const activeEstimate =
                state.costPerspective === "incremental"
                  ? analysis.incremental
                  : analysis.baseline;
              const baselineMinor = analysis.baseline.totalMinor;
              const incrementalMinor = analysis.incremental.totalMinor;
              const savingsMinor =
                baselineMinor !== null &&
                incrementalMinor !== null &&
                baselineMinor > incrementalMinor
                  ? baselineMinor - incrementalMinor
                  : 0;
              const purchaseLine = analysis.costBreakdown.find(
                (line) => line.kind === "purchase"
              );
              const advertisedMinor =
                purchaseLine?.unitAmountMinor ??
                purchaseLine?.baselineAmountMinor ??
                null;

              return (
                <article
                  key={analysis.productId}
                  data-testid={`compare-card-${analysis.productId}`}
                  className="flex flex-col justify-between rounded-xl border border-border bg-surface p-5 shadow-xs"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <ProductIllustration
                          productType={analysis.product.productType}
                          variant={analysis.product.variant}
                        />
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {ranked ? (
                              <span className="inline-flex items-center rounded-full bg-forest px-2.5 py-0.5 text-xs font-semibold text-white">
                                Cost rank #{ranked.rank}
                              </span>
                            ) : excluded ? (
                              <span className="inline-flex items-center rounded-full bg-amber-soft px-2 py-0.5 text-xs font-semibold text-amber">
                                Unranked ({excluded.status})
                              </span>
                            ) : null}
                            <DataClassificationBadge
                              classification={analysis.dataClassification}
                            />
                          </div>
                          <h2 className="mt-1 text-base font-bold text-ink">
                            <Link
                              to={`/products/${analysis.productId}`}
                              className="hover:text-teal hover:underline"
                            >
                              {analysis.product.name}
                            </Link>
                          </h2>
                          <p className="text-xs text-ink-muted">
                            {analysis.product.manufacturer} &middot;{" "}
                            {analysis.product.model}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          toggleProductSelection(analysis.productId)
                        }
                        aria-label={`Remove ${analysis.product.name}`}
                        className="rounded p-1 text-ink-muted hover:bg-canvas hover:text-ink"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    {/* Financial Totals + Advertised Price + Adjacent Compatibility & Readiness */}
                    <div className="mt-4 rounded-lg border border-border bg-canvas p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-ink-muted">
                          {analysis.estimateEligibility === "unsupported_feature"
                            ? "Hardware Acquisition Only (Feature Unsupported)"
                            : state.costPerspective === "incremental"
                              ? "Personal Total Cost"
                              : "Baseline Total Cost"}
                        </span>
                        <EstimateStatusBadge
                          status={activeEstimate.status}
                          estimateEligibility={analysis.estimateEligibility}
                        />
                      </div>
                      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                        <p className="font-mono text-2xl font-bold text-ink tabular-nums">
                          {formatEstimateHeadline(
                            activeEstimate,
                            analysis.currency
                          )}
                        </p>
                        <span className="text-xs text-ink-muted">
                          {analysis.warnings.some(
                            (w) => w.code === "REFERENCE_PRICE_UNVERIFIED_AVAILABILITY"
                          )
                            ? "Reference MSRP: "
                            : "Advertised: "}
                          <strong className="font-mono text-ink tabular-nums">
                            {formatMinorCurrency(
                              advertisedMinor,
                              analysis.currency
                            )}
                          </strong>
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                        <span>
                          Baseline:{" "}
                          <strong className="font-mono text-ink tabular-nums">
                            {formatEstimateHeadline(
                              analysis.baseline,
                              analysis.currency
                            )}
                          </strong>
                        </span>
                        <span>
                          Personal:{" "}
                          <strong className="font-mono text-ink tabular-nums">
                            {formatEstimateHeadline(
                              analysis.incremental,
                              analysis.currency
                            )}
                          </strong>
                        </span>
                      </div>
                      {savingsMinor > 0 && (
                        <p className="mt-2 text-xs font-semibold text-emerald">
                          Saves{" "}
                          {formatMinorCurrency(savingsMinor, analysis.currency)}{" "}
                          with owned hardware
                        </p>
                      )}
                      {ranked && ranked.deltaFromLowestMinor > 0 && (
                        <p className="mt-1 text-xs text-ink-muted">
                          +
                          {formatMinorCurrency(
                            ranked.deltaFromLowestMinor,
                            analysis.currency
                          )}{" "}
                          vs lowest cost
                        </p>
                      )}

                      {analysis.featureFulfillment && (
                        <div className="mt-3 rounded-lg border border-border bg-surface p-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-ink-muted">
                              Feature support
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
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
                          <p className="mt-1 text-[11px] text-ink-muted">
                            {analysis.featureFulfillment.summary}
                          </p>
                          {analysis.acquisitionOnlyNote && (
                            <p className="mt-1.5 rounded bg-danger-bg/60 px-2 py-1 text-[11px] font-medium text-danger-ink">
                              {analysis.acquisitionOnlyNote}
                            </p>
                          )}
                        </div>
                      )}

                      {analysis.warnings.some(
                        (w) => w.code === "REFERENCE_PRICE_UNVERIFIED_AVAILABILITY"
                      ) && (
                        <p className="mt-2 text-[11px] text-amber-800">
                          Reference price · Estimated using official reference pricing (merchant availability not verified).
                        </p>
                      )}

                      {analysis.compatibility && (
                        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-2.5">
                          <div>
                            <span className="block text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                              Compatibility
                            </span>
                            <div className="mt-1">
                              <CompatibilityBadge
                                status={
                                  analysis.compatibility.compatibility
                                    .status as CompatibilityStatus
                                }
                              />
                            </div>
                          </div>
                          <div>
                            <span className="block text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                              Setup Readiness
                            </span>
                            <div className="mt-1">
                              <ReadinessBadge
                                status={analysis.compatibility.readiness.status}
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Cost Composition Bar */}
                    <div className="mt-4">
                      <CostCompositionBar
                        breakdown={analysis.costBreakdown}
                        perspective={state.costPerspective}
                        currency={analysis.currency}
                      />
                    </div>
                  </div>

                  {/* Quick Links */}
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                    <Link
                      to={`/products/${analysis.productId}`}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-border bg-canvas px-3 py-1.5 text-xs font-semibold text-ink hover:bg-border/30"
                    >
                      Detail &amp; Evidence
                    </Link>
                    <Link
                      to={`/explore?productId=${encodeURIComponent(
                        analysis.productId
                      )}`}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-teal/30 bg-teal-soft px-3 py-1.5 text-xs font-semibold text-teal hover:bg-teal/15"
                    >
                      <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                      Explore Graph
                    </Link>
                  </div>
                </article>
              );
            })}
          </section>

          {/* Itemized Cost Breakdown per Product */}
          <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
            <h2 className="text-lg font-bold text-ink">
              Itemized Cost Breakdown &amp; Ownership Provenance
            </h2>
            <p className="mt-1 text-xs text-ink-muted">
              Every line item is derived from multi-hop Relate traversals. Owned
              hardware reduces incremental quantity to zero when already in your
              setup.
            </p>

            <div className="mt-4 space-y-6">
              {comparison.analyses.map((analysis) => (
                <div
                  key={`breakdown-${analysis.productId}`}
                  className="rounded-lg border border-border"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-canvas px-4 py-2.5">
                    <h3 className="text-sm font-bold text-ink">
                      {analysis.product.name}
                    </h3>
                    <span className="font-mono text-xs text-ink-muted">
                      {analysis.applicableDependencyPaths.length} applicable
                      graph path(s)
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-surface text-ink-muted">
                        <tr>
                          <th className="px-4 py-2 font-semibold">Item</th>
                          <th className="px-4 py-2 font-semibold">Kind</th>
                          <th className="px-4 py-2 font-semibold">Owned</th>
                          <th className="px-4 py-2 text-right font-semibold">
                            Baseline
                          </th>
                          <th className="px-4 py-2 text-right font-semibold">
                            Personal
                          </th>
                          <th className="px-4 py-2 text-right font-semibold">
                            Evidence
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {analysis.costBreakdown.map((line) => {
                          const ev = resolveBreakdownSources(line, analysis);
                          return (
                            <tr key={line.costId} className="hover:bg-canvas/60">
                              <td className="px-4 py-2.5">
                                <div className="font-medium text-ink">
                                  {line.name}
                                </div>
                                {line.issue && (
                                  <div className="mt-0.5 text-[11px] text-amber">
                                    {line.issue.message}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-2.5 capitalize text-ink-muted">
                                {line.kind.replace(/_/g, " ")}
                              </td>
                              <td className="px-4 py-2.5">
                                {line.alreadyOwned ? (
                                  <span className="inline-flex rounded bg-emerald-soft px-2 py-0.5 font-semibold text-emerald">
                                    Owned ({line.alreadyOwnedQuantity})
                                  </span>
                                ) : (
                                  <span className="text-ink-muted">No</span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-ink">
                                {formatBreakdownValue(
                                  line.baselineAmountMinor,
                                  analysis.currency
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-semibold text-ink">
                                {formatBreakdownValue(
                                  line.incrementalAmountMinor,
                                  analysis.currency
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openEvidence({
                                      title: line.name,
                                      subtitle: `${analysis.product.name} · ${line.kind.replace(
                                        /_/g,
                                        " "
                                      )}`,
                                      assertionId:
                                        line.provenance?.dependencyAssertionId,
                                      observationId:
                                        line.provenance?.observationId,
                                      verificationStatus: ev.verificationStatus,
                                      observedAt: ev.observedAt,
                                      currency:
                                        line.provenance?.currency ??
                                        analysis.currency,
                                      amountMinor:
                                        line.unitAmountMinor ??
                                        line.baselineAmountMinor,
                                      dataClassification:
                                        line.provenance?.dataClassification ??
                                        analysis.dataClassification,
                                      sources: ev.sources,
                                      fallbackSourceIds:
                                        line.provenance?.sourceIds,
                                      notes: ev.notes ?? line.issue?.message,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] font-semibold text-teal hover:bg-teal-soft"
                                >
                                  <FileText
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  View Evidence
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Optional Add-ons (Separate Section) */}
          <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
            <h2 className="text-lg font-bold text-ink">
              Optional Add-ons (Excluded from Ownership Total)
            </h2>
            <p className="mt-1 text-xs text-ink-muted">
              Optional upgrades such as local storage media or cloud extensions
              are kept separate from mandatory baseline and personal TCO totals.
            </p>
            <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {comparison.analyses.map((analysis) => (
                <div
                  key={`addons-${analysis.productId}`}
                  className="rounded-lg border border-border bg-canvas p-4"
                >
                  <h3 className="text-sm font-bold text-ink">
                    {analysis.product.name}
                  </h3>
                  {analysis.optionalAddons.length === 0 ? (
                    <p className="mt-2 text-xs text-ink-muted">
                      No optional add-ons modeled for this product.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {analysis.optionalAddons.map((addon) => (
                        <li
                          key={addon.dependencyId}
                          className="rounded border border-border bg-surface p-2.5 text-xs"
                        >
                          <div className="font-semibold text-ink">
                            {addon.targetName}
                          </div>
                          <div className="mt-0.5 text-ink-muted">
                            {addon.targetKind} &middot;{" "}
                            {formatConditionCodeLabel(addon.conditionCode)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Compatibility, Requirements & Readiness Remediation */}
          <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
            <h2 className="text-lg font-bold text-ink">
              Compatibility, Technical Requirements &amp; Readiness Actions
            </h2>
            <p className="mt-1 text-xs text-ink-muted">
              Ecosystem compatibility relies strictly on explicit graph{" "}
              <code className="rounded bg-canvas px-1 font-mono">
                CompatibilityAssertion
              </code>{" "}
              and{" "}
              <code className="rounded bg-canvas px-1 font-mono">SUPPORTS</code>{" "}
              edges. Product readiness evaluates downstream hardware and
              technical requirements.
            </p>

            <div className="mt-4 space-y-6">
              {comparison.analyses.map((analysis) => {
                const compat = analysis.compatibility;
                if (!compat) return null;
                return (
                  <div
                    key={`compat-${analysis.productId}`}
                    className="rounded-lg border border-border p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                      <h3 className="text-sm font-bold text-ink">
                        {analysis.product.name}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2">
                        <CompatibilityBadge status={compat.compatibility.status} />
                        <ReadinessBadge status={compat.readiness.status} />
                      </div>
                    </div>

                    <div className="mt-4 grid gap-4 lg:grid-cols-2">
                      {/* Integrations */}
                      <div>
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                          Requested Ecosystem &amp; Protocol Checks
                        </h4>
                        {compat.integrations.length === 0 ? (
                          <p className="mt-2 text-xs text-ink-muted">
                            No specific integration checks requested. Add an
                            ecosystem check above or in{" "}
                            <Link
                              to="/setup"
                              className="font-semibold text-teal hover:underline"
                            >
                              Your Ecosystem Setup
                            </Link>
                            .
                          </p>
                        ) : (
                          <ul className="mt-2 space-y-2">
                            {compat.integrations.map((integ) => {
                              const matchingEvidence =
                                analysis.evidence.compatibilityEvidence.find(
                                  (ce) =>
                                    integ.supportingAssertionIds.includes(
                                      ce.assertion.assertionId
                                    ) ||
                                    integ.conflictingAssertionIds.includes(
                                      ce.assertion.assertionId
                                    ) ||
                                    ce.targetId === integ.targetId
                                );

                              return (
                                <li
                                  key={`${integ.targetKind}-${integ.targetId}-${integ.featureScope}`}
                                  className="rounded border border-border bg-canvas p-3 text-xs"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-semibold text-ink">
                                      {integ.targetName} (
                                      {formatFeatureScopeLabel(
                                        integ.featureScope
                                      )}
                                      )
                                    </span>
                                    <CompatibilityBadge status={integ.status} />
                                  </div>
                                  <p className="mt-1 text-ink-muted">
                                    {integ.explanation}
                                  </p>
                                  <div className="mt-2 flex items-center justify-between gap-2">
                                    <span className="text-[11px] text-ink-muted">
                                      {formatExplanationCodeLabel(
                                        integ.explanationCode
                                      )}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openEvidence({
                                          title: `${analysis.product.name} · ${integ.targetName}`,
                                          subtitle: `Integration scope: ${integ.featureScope}`,
                                          assertionId:
                                            matchingEvidence?.assertion
                                              .assertionId ??
                                            integ.supportingAssertionIds[0] ??
                                            integ.conflictingAssertionIds[0] ??
                                            null,
                                          verificationStatus:
                                            matchingEvidence?.assertion
                                              .verificationStatus ?? null,
                                          scope: integ.featureScope,
                                          observedAt:
                                            matchingEvidence?.assertion
                                              .recordedAt ?? integ.asOf,
                                          dataClassification:
                                            integ.dataClassification,
                                          sources:
                                            matchingEvidence?.sources ?? [],
                                          fallbackSourceIds: integ.sourceIds,
                                          notes: integ.explanation,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 text-[11px] font-semibold text-teal hover:bg-teal-soft"
                                    >
                                      <FileText
                                        className="h-3 w-3"
                                        aria-hidden="true"
                                      />
                                      View Evidence
                                    </button>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>

                      {/* Requirements & Readiness Actions */}
                      <div>
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                          Technical Requirements &amp; Readiness Actions
                        </h4>
                        {compat.requirements.length === 0 ? (
                          <p className="mt-2 text-xs text-ink-muted">
                            No modeled technical prerequisites along applicable
                            paths.
                          </p>
                        ) : (
                          <ul className="mt-2 space-y-2">
                            {compat.requirements.map((req) => (
                              <li
                                key={`${req.requirementId}-${req.subjectProductId}`}
                                className="rounded border border-border bg-canvas p-2.5 text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-ink">
                                    {formatRequirementLabel(
                                      req.key,
                                      req.operator,
                                      req.expectedValue,
                                      req.unit
                                    )}{" "}
                                    ({req.subjectProductName})
                                  </span>
                                  <RequirementBadge status={req.status} />
                                </div>
                                <div className="mt-1 text-ink-muted">
                                  {formatReasonCodeLabel(req.reasonCode)}{" "}
                                  &middot; Your setup:{" "}
                                  <span className="font-medium text-ink">
                                    {req.actualValue === null
                                      ? "Unconfirmed"
                                      : Array.isArray(req.actualValue)
                                        ? req.actualValue.join(", ")
                                        : String(req.actualValue)}
                                  </span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}

                        {compat.readiness.actions.length > 0 && (
                          <div className="mt-3 space-y-2">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                              Actionable Next Steps
                            </span>
                            {compat.readiness.actions.map((act, idx) => (
                              <div
                                key={`${act.kind}-${idx}`}
                                className="rounded border border-amber/30 bg-amber-soft/60 p-2.5 text-xs"
                              >
                                <div className="font-semibold text-ink">
                                  [{act.priority}] {act.title}
                                </div>
                                <p className="mt-0.5 text-ink-muted">
                                  {act.description}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <p className="mt-3 border-t border-border pt-2.5 text-[11px] text-ink-muted">
                      {compat.advertisedSupports.note}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
