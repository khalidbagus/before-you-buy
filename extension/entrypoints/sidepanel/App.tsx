import { useEffect, useMemo, useRef, useState } from "react";
import {
  EXTENSION_TRANSPORT_MODE,
  ensureExtensionRuntimeReady,
  extensionApiClient,
  ExtensionApiError,
  getExtensionRuntimeSnapshot,
  LOCAL_API_BASE,
  subscribeExtensionRuntime,
  type CapturePreviewResult,
  type ExtensionOwnershipAnalysisResult,
  type ExtensionRuntimeSnapshot,
  type SetupOptionsSummary,
} from "../../src/api/client";
import type { CaptureCandidatePayload } from "../../src/capture/extract-product";
import {
  formatCaptureWarning,
  formatExtractionMethod,
  formatMatchReason,
} from "../../src/capture/labels";
import { normalizeExtensionPrice } from "../../src/capture/normalize-price";
import { ScenarioGuardController } from "../../src/state/scenario-guard";
import {
  INITIAL_CAPTURE_SESSION,
  SESSION_STORAGE_KEY,
  validateCaptureSessionState,
  type CaptureSessionState,
} from "../../src/state/session";

const HORIZONS = [12, 36, 60] as const;

function formatMinor(minor: number | null | undefined, currency = "USD"): string {
  if (minor === null || minor === undefined) return "Cost unavailable";
  const hasCents = minor % 100 !== 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(minor / 100);
}

function validateSafeCompareAlt(
  matchedId: string,
  catalogContext?: "illustrative" | "commercial"
): string {
  if (catalogContext === "commercial") {
    return matchedId === "prod-comm-tapo-c120"
      ? "prod-comm-ring-indoor-cam-2nd-gen"
      : "prod-comm-tapo-c120";
  }
  return matchedId === "prod-localcam-pro"
    ? "prod-cloudcam-lite"
    : "prod-localcam-pro";
}

function readChromeSession(): Promise<CaptureSessionState> {
  if (typeof browser === "undefined" || !browser.storage?.session) {
    return Promise.resolve(INITIAL_CAPTURE_SESSION);
  }
  return browser.storage.session
    .get(SESSION_STORAGE_KEY)
    .then((res) => validateCaptureSessionState(res[SESSION_STORAGE_KEY]))
    .catch(() => INITIAL_CAPTURE_SESSION);
}

export function App() {
  const [backendOk, setBackendOk] = useState<boolean | null>(null);
  const [runtimeSnap, setRuntimeSnap] = useState<ExtensionRuntimeSnapshot>(() =>
    getExtensionRuntimeSnapshot()
  );
  const [setupOptions, setSetupOptions] = useState<SetupOptionsSummary | null>(null);
  const [session, setSession] = useState<CaptureSessionState>(INITIAL_CAPTURE_SESSION);

  // Editable capture review fields
  const [draftName, setDraftName] = useState("");
  const [draftBrand, setDraftBrand] = useState("");
  const [draftModel, setDraftModel] = useState("");
  const [draftVariant, setDraftVariant] = useState("");
  const [draftPriceText, setDraftPriceText] = useState("");
  const [draftCurrency, setDraftCurrency] = useState("USD");
  const [draftSeller, setDraftSeller] = useState("");
  const [userEditedFields, setUserEditedFields] = useState<string[]>([]);
  const [identityEdited, setIdentityEdited] = useState(false);
  const [selectedVariantIndex, setSelectedVariantIndex] = useState<number | null>(null);
  const [selectedOfferIndex, setSelectedOfferIndex] = useState<number | null>(null);
  const [isEditingCapture, setIsEditingCapture] = useState(true);

  // Backend workflow state
  const [captureResult, setCaptureResult] = useState<CapturePreviewResult | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [userConfirmedMatch, setUserConfirmedMatch] = useState(false);

  // Ownership analysis state
  const [horizonMonths, setHorizonMonths] = useState<number>(36);
  const [selectedSetupId, setSelectedSetupId] = useState<string>("");
  const [usageProfile, setUsageProfile] = useState<
    "basic_monitoring" | "recorded_event_history"
  >("recorded_event_history");
  const [storagePreference, setStoragePreference] = useState<
    "any" | "local" | "cloud"
  >("any");
  const [advisorAnswer, setAdvisorAnswer] = useState<{
    headline: string;
    detail: string | null;
    loading: boolean;
  } | null>(null);
  const [analysisPending, setAnalysisPending] = useState(false);
  const scenarioGuardRef = useRef(new ScenarioGuardController());

  async function runQuickAdvisor(
    intent:
      | "explain_cost_drivers"
      | "explain_hardware_or_subscription_dependency"
      | "explain_feature_limitation"
  ) {
    if (!analysis || analysisPending) return;
    const seq = scenarioGuardRef.current.beginAdvisorRequest();
    const capturedAmount = captureResult?.capturedOffer.amountMinor ?? null;
    const capturedCurrency = captureResult?.capturedOffer.currency ?? null;
    const shouldApplyCaptured =
      useCapturedPrice &&
      capturedAmount !== null &&
      capturedCurrency !== null &&
      captureResult !== null;

    setAdvisorAnswer({ headline: "Checking Relate facts...", detail: null, loading: true });
    try {
      const data = await extensionApiClient.explainWithAdvisor({
        intent,
        productIds: [analysis.productId],
        ...(selectedSetupId ? { setupId: selectedSetupId } : {}),
        horizonMonths,
        currency: analysis.currency,
        perspective: "incremental",
        ...(analysis.catalogContext === "commercial"
          ? {
              analysisMode: "verified",
              usageScenario: { usageProfile, storagePreference },
            }
          : {}),
        ...(shouldApplyCaptured
          ? {
              capturedRootOffer: {
                captureToken: captureResult.captureToken,
                boundProductId: analysis.productId,
                amountMinor: capturedAmount,
                currency: capturedCurrency,
                sellerName: captureResult.capturedOffer.sellerName,
                pageUrl: captureResult.captureMetadata.pageUrl,
                capturedAt: captureResult.captureMetadata.capturedAt,
                extractionMethod: captureResult.captureMetadata.extractionMethod,
                userEdited:
                  captureResult.captureMetadata.userEditedFields.includes("price"),
              },
            }
          : {}),
      });
      if (!scenarioGuardRef.current.isAdvisorCurrent(seq)) return;
      setAdvisorAnswer({
        headline: data.headline,
        detail: data.sections[0]?.body ?? null,
        loading: false,
      });
    } catch {
      if (!scenarioGuardRef.current.isAdvisorCurrent(seq)) return;
      setAdvisorAnswer({
        headline: "Unable to query local advisor.",
        detail: null,
        loading: false,
      });
    }
  }
  const [useCapturedPrice, setUseCapturedPrice] = useState(true);
  const [analysis, setAnalysis] =
    useState<ExtensionOwnershipAnalysisResult | null>(null);

  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showEvidence, setShowEvidence] = useState(false);
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);

  async function refreshHealthAndOptions(
    catalogContext?: "illustrative" | "commercial",
    forceRetry = false
  ) {
    try {
      if (EXTENSION_TRANSPORT_MODE === "worker" && forceRetry) {
        await ensureExtensionRuntimeReady(true);
      }
      const h = await extensionApiClient.checkHealth();
      setBackendOk(h.status === "ok" && h.database === "ready");
      const opts = await extensionApiClient.getSetupOptions(catalogContext);
      setSetupOptions(opts);
      setErrorMessage(null);
    } catch (err) {
      setBackendOk(false);
      setErrorMessage(
        err instanceof ExtensionApiError
          ? err.message
          : EXTENSION_TRANSPORT_MODE === "worker"
            ? "Local Relate WASM runtime unavailable."
            : "Local backend unavailable."
      );
    }
  }

  function hydrateDraftFromCandidate(cand: CaptureCandidatePayload | null) {
    setDraftName(cand?.product.name ?? "");
    setDraftBrand(cand?.product.brand ?? cand?.product.manufacturer ?? "");
    setDraftModel(cand?.product.model ?? "");
    setDraftVariant(cand?.product.variant ?? "");
    setDraftPriceText(
      cand?.offer.amountMinor !== null && cand?.offer.amountMinor !== undefined
        ? (cand.offer.amountMinor / 100).toFixed(
            cand.offer.amountMinor % 100 === 0 ? 0 : 2
          )
        : (cand?.offer.rawPriceText ?? "")
    );
    setDraftCurrency(cand?.offer.currency ?? "USD");
    setDraftSeller(cand?.offer.sellerName ?? "");
    setUserEditedFields([]);
    setIdentityEdited(false);
    setSelectedVariantIndex(null);
    setSelectedOfferIndex(null);
    setIsEditingCapture(true);
    setSelectedSetupId("");
    setUsageProfile("recorded_event_history");
    setStoragePreference("any");
    setCaptureResult(null);
    setSelectedProductId(null);
    setUserConfirmedMatch(false);
    setAnalysis(null);
    setErrorMessage(null);
    setShowEvidence(false);
    setShowTechnicalDetails(false);
  }

  useEffect(() => {
    const unsubRuntime = subscribeExtensionRuntime((snap) => {
      setRuntimeSnap(snap);
      if (snap.stage === "failed") {
        setBackendOk(false);
        setErrorMessage(snap.error ?? "Local Relate WASM runtime failed.");
        // Invalidate dead worker-bound capture tokens and stale analysis
        scenarioGuardRef.current.invalidateAll();
        setCaptureResult(null);
        setSelectedProductId(null);
        setUserConfirmedMatch(false);
        setAnalysis(null);
        setAdvisorAnswer(null);
        setAnalysisPending(false);
      } else if (snap.stage === "ready") {
        if (scenarioGuardRef.current.syncRuntimeGeneration(snap.status?.generation ?? 0)) {
          setCaptureResult(null);
          setSelectedProductId(null);
          setUserConfirmedMatch(false);
          setAnalysis(null);
          setAdvisorAnswer(null);
          setAnalysisPending(false);
        }
        setBackendOk(true);
      }
    });
    void refreshHealthAndOptions();
    void readChromeSession().then((initial) => {
      setSession(initial);
      hydrateDraftFromCandidate(initial.extraction?.candidate ?? null);
    });

    if (typeof browser === "undefined" || !browser.storage?.onChanged) {
      return () => {
        unsubRuntime();
      };
    }

    const listener = (
      changes: Record<string, Browser.storage.StorageChange>,
      areaName?: string
    ) => {
      if (areaName && areaName !== "session") return;
      const entry = changes[SESSION_STORAGE_KEY];
      if (!entry?.newValue) return;
      const next = validateCaptureSessionState(entry.newValue);
      setSession((prev) => {
        if (
          prev.updatedAt !== next.updatedAt ||
          prev.status !== next.status ||
          prev.captureId !== next.captureId
        ) {
          scenarioGuardRef.current.invalidateAll();
          if (next.status === "captured") {
            hydrateDraftFromCandidate(next.extraction?.candidate ?? null);
            setAdvisorAnswer(null);
          } else {
            // Clear stale capture, analysis, and advisor state on capturing/navigation/restriction/error
            setCaptureResult(null);
            setSelectedProductId(null);
            setUserConfirmedMatch(false);
            setAnalysis(null);
            setAdvisorAnswer(null);
            setAnalysisPending(false);
            if (next.status !== "stale_navigation") {
              hydrateDraftFromCandidate(null);
            }
          }
        }
        return next;
      });
    };

    browser.storage.onChanged.addListener(listener);
    return () => {
      unsubRuntime();
      browser.storage.onChanged.removeListener(listener);
    };
  }, []);

  const matchedContext: "illustrative" | "commercial" | undefined =
    analysis?.catalogContext ??
    (captureResult?.catalogContext === "commercial" ||
    captureResult?.catalogContext === "illustrative"
      ? captureResult.catalogContext
      : undefined);

  useEffect(() => {
    if (!matchedContext) return;
    void extensionApiClient
      .getSetupOptions(matchedContext)
      .then((opts) => setSetupOptions(opts))
      .catch(() => undefined);
  }, [matchedContext]);

  // Re-run authoritative ownership & compatibility analysis whenever horizon/setup/product/price-mode/feature/runtime changes
  useEffect(() => {
    scenarioGuardRef.current.invalidateAdvisor();
    setAdvisorAnswer(null);
    if (!selectedProductId) {
      setAnalysis(null);
      setAnalysisPending(false);
      return;
    }

    const controller = new AbortController();
    setAnalysisPending(true);
    setBusyMessage("Calculating Relate ownership cost...");
    setErrorMessage(null);

    const capturedAmount = captureResult?.capturedOffer.amountMinor ?? null;
    const capturedCurrency = captureResult?.capturedOffer.currency ?? null;

    const shouldApplyCaptured =
      useCapturedPrice &&
      capturedAmount !== null &&
      capturedCurrency !== null &&
      captureResult !== null;

    const selectedCand =
      captureResult?.candidates.find((c) => c.productId === selectedProductId) ?? null;
    const productContext =
      selectedCand?.catalogContext ??
      (captureResult?.catalogContext === "commercial" ? "commercial" : "illustrative");
    const isCommercialProduct = productContext === "commercial";

    extensionApiClient
      .analyzeMatchedProduct(
        {
          productId: selectedProductId,
          horizonMonths,
          currency: "USD",
          ...(isCommercialProduct
            ? {
                analysisMode: "verified" as const,
                usageScenario: {
                  usageProfile,
                  storagePreference,
                },
              }
            : {}),
          ...(selectedSetupId ? { setupId: selectedSetupId } : {}),
          ...(shouldApplyCaptured
            ? {
                capturedRootOffer: {
                  captureToken: captureResult.captureToken,
                  boundProductId: selectedProductId,
                  amountMinor: capturedAmount,
                  currency: capturedCurrency,
                  sellerName: captureResult.capturedOffer.sellerName,
                  pageUrl: captureResult.captureMetadata.pageUrl,
                  capturedAt: captureResult.captureMetadata.capturedAt,
                  extractionMethod: captureResult.captureMetadata.extractionMethod,
                  userEdited:
                    captureResult.captureMetadata.userEditedFields.includes("price"),
                },
              }
            : {}),
        },
        controller.signal
      )
      .then((res) => {
        setAnalysis(res);
        setAnalysisPending(false);
        setBusyMessage(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setAnalysisPending(false);
        setErrorMessage(
          err instanceof ExtensionApiError
            ? err.message
            : "Failed to analyze matched product."
        );
        setBusyMessage(null);
      });

    return () => controller.abort();
  }, [
    selectedProductId,
    horizonMonths,
    selectedSetupId,
    usageProfile,
    storagePreference,
    useCapturedPrice,
    captureResult,
    runtimeSnap.status?.generation,
  ]);

  const parsedPricePreview = useMemo(() => {
    return normalizeExtensionPrice(draftPriceText, draftCurrency);
  }, [draftPriceText, draftCurrency]);

  const candidateVariants = session.extraction?.variantOptions ?? [];
  const candidateOffers = session.extraction?.offerOptions ?? [];

  const requiresVariantChoice =
    candidateVariants.length > 1 && selectedVariantIndex === null;
  const requiresOfferChoice =
    candidateVariants.length <= 1 &&
    candidateOffers.length > 1 &&
    selectedOfferIndex === null &&
    !userEditedFields.includes("price");
  const confirmBlockedReason = requiresVariantChoice
    ? "Select the exact product variant above before confirming."
    : requiresOfferChoice
      ? "Select the merchant offer above (or enter price) before confirming."
      : null;

  function invalidateStaleCapture(isIdentityField: boolean) {
    scenarioGuardRef.current.invalidateAll();
    if (isIdentityField) {
      setIdentityEdited(true);
    }
    setCaptureResult(null);
    setSelectedProductId(null);
    setUserConfirmedMatch(false);
    setAnalysis(null);
    setAdvisorAnswer(null);
    setAnalysisPending(false);
    setIsEditingCapture(true);
  }

  function markEdited(field: string, isIdentityField = false) {
    setUserEditedFields((prev) =>
      prev.includes(field) ? prev : [...prev, field]
    );
    invalidateStaleCapture(isIdentityField);
  }

  async function handleConfirmAndAnalyze() {
    const baseCandidate = session.extraction?.candidate;
    if (!baseCandidate || confirmBlockedReason) return;

    setBusyMessage("Checking canonical product identity in Relate...");
    setErrorMessage(null);

    const activeVariant =
      selectedVariantIndex !== null ? candidateVariants[selectedVariantIndex] : null;

    const payload: CaptureCandidatePayload = {
      ...baseCandidate,
      product: {
        ...baseCandidate.product,
        name: draftName.trim() || null,
        brand: draftBrand.trim() || null,
        manufacturer: draftBrand.trim() || null,
        model: draftModel.trim() || null,
        variant: draftVariant.trim() || null,
        // Strip stale hidden identifiers if user manually edited product identity
        mpn: identityEdited
          ? (activeVariant?.mpn ?? null)
          : (activeVariant?.mpn ?? baseCandidate.product.mpn),
        gtin: identityEdited
          ? (activeVariant?.gtin ?? null)
          : (activeVariant?.gtin ?? baseCandidate.product.gtin),
        sku: identityEdited
          ? (activeVariant?.sku ?? null)
          : (activeVariant?.sku ?? baseCandidate.product.sku),
      },
      offer: {
        ...baseCandidate.offer,
        amountMinor: parsedPricePreview.amountMinor,
        currency: parsedPricePreview.currency ?? (draftCurrency.trim() || null),
        rawPriceText: draftPriceText.trim() || null,
        sellerName: draftSeller.trim() || null,
      },
      userEditedFields,
    };

    const seq = scenarioGuardRef.current.beginCaptureResolution();
    try {
      const preview = await extensionApiClient.previewCapture(payload);
      if (!scenarioGuardRef.current.isCaptureCurrent(seq)) return;
      setCaptureResult(preview);
      setBusyMessage(null);
      if (preview.matchStatus === "exact_match" && preview.matchedProductId) {
        setSelectedProductId(preview.matchedProductId);
        setUserConfirmedMatch(false);
        setIsEditingCapture(false);
      } else {
        setSelectedProductId(null);
        setUserConfirmedMatch(false);
        setIsEditingCapture(true);
      }
    } catch (err) {
      if (!scenarioGuardRef.current.isCaptureCurrent(seq)) return;
      setBusyMessage(null);
      setErrorMessage(
        err instanceof ExtensionApiError
          ? err.message
          : "Capture resolution request failed."
      );
    }
  }

  function openWebRoute(path: string) {
    if (!path.startsWith("/")) return;
    const url = `${LOCAL_API_BASE}${path}`;
    if (typeof browser !== "undefined" && browser.tabs?.create) {
      void browser.tabs.create({ url });
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  const bannerText =
    matchedContext === "commercial"
      ? "Verified US commercial catalog · Captured listing prices unverified"
      : "Illustrative demo catalog · Captured prices require confirmation";

  return (
    <div className="sp-shell">
      <div className="sp-banner">{bannerText}</div>

      <header className="sp-header">
        <div className="sp-brand">
          <svg
            viewBox="0 0 32 32"
            width="28"
            height="28"
            fill="none"
            aria-hidden="true"
          >
            <rect width="32" height="32" rx="8" fill="#123C35" />
            <circle cx="9" cy="21" r="3" fill="#FFFFFF" />
            <circle cx="15" cy="11" r="3.2" fill="#5EEAD4" />
            <circle cx="23" cy="15" r="4.5" fill="#0D9488" />
          </svg>
          <div>
            <h1 className="sp-title">BeforeYouBuy</h1>
            <p className="sp-tagline">Know what you&apos;re really buying.</p>
          </div>
        </div>
        <span
          data-testid="extension-runtime-pill"
          className={`sp-pill ${
            backendOk === true
              ? "sp-pill-ok"
              : backendOk === false
                ? "sp-pill-bad"
                : "sp-pill-warn"
          }`}
        >
          {EXTENSION_TRANSPORT_MODE === "worker"
            ? backendOk === true
              ? "Powered by Relate WASM"
              : backendOk === false
                ? "Runtime Unavailable"
                : "Preparing local intelligence..."
            : backendOk === true
              ? "Local API Ready"
              : backendOk === false
                ? "Backend Offline"
                : "Checking API"}
        </span>
      </header>
      {EXTENSION_TRANSPORT_MODE === "worker" && (
        <div
          data-testid="extension-runtime-subbar"
          className="sp-muted"
          style={{
            padding: "4px 12px",
            fontSize: "11px",
            borderBottom: "1px solid var(--border)",
            background: "var(--surface)",
          }}
        >
          {backendOk === true
            ? `Temporary local graph · Relate WASM ${runtimeSnap.status?.engineVersion ?? "1.5.0"} · Schema ${runtimeSnap.status?.schemaVersion ?? "2.3.1"}`
            : backendOk === false
              ? "Temporary local graph unavailable — retry below"
              : "Initializing extension-local Relate WASM graph..."}
        </div>
      )}

      <main className="sp-main">
        {backendOk === false && (
          <div className="sp-card" role="alert" data-testid="extension-runtime-error">
            <p style={{ margin: "0 0 8px", fontWeight: 600 }}>
              {EXTENSION_TRANSPORT_MODE === "worker"
                ? "Local Relate WASM runtime unavailable"
                : "Local BeforeYouBuy backend unavailable"}
            </p>
            <p className="sp-muted" style={{ margin: "0 0 8px" }}>
              {EXTENSION_TRANSPORT_MODE === "worker"
                ? (errorMessage ??
                  "The extension-local graph engine could not be initialized.")
                : (
                  <>
                    Start the Relate-backed Fastify server on{" "}
                    <code>http://127.0.0.1:3000</code> before capturing products.
                  </>
                )}
            </p>
            <button
              type="button"
              className="sp-btn"
              onClick={() => void refreshHealthAndOptions(undefined, true)}
            >
              {EXTENSION_TRANSPORT_MODE === "worker" ? "Retry" : "Retry Connection"}
            </button>
          </div>
        )}

        {errorMessage && backendOk !== false && (
          <div className="sp-card" role="alert">
            <span className="sp-pill sp-pill-bad">Error</span>
            <p style={{ margin: "6px 0 0" }}>{errorMessage}</p>
          </div>
        )}

        {/* Pending Capture State */}
        {session.status === "capturing" && (
          <section className="sp-card" role="status" data-testid="capturing-status-card">
            <span className="sp-pill sp-pill-warn">Capturing Current Page</span>
            <p style={{ margin: "8px 0 0" }}>
              Extracting product metadata from the active tab. Previous
              capture-bound analysis has been cleared.
            </p>
          </section>
        )}

        {/* Initial Idle State */}
        {session.status === "idle" && (
          <section className="sp-card">
            <h2 className="sp-section-label">How To Analyze a Product</h2>
            <p style={{ margin: "0 0 8px" }}>
              Open any supported smart-home security camera product page and
              click the <strong>BeforeYouBuy toolbar icon</strong> in Chrome to
              grant temporary page access and review extracted metadata.
            </p>
            <p className="sp-muted" style={{ margin: 0 }}>
              BeforeYouBuy does not monitor background browsing or transmit page
              details until you click <strong>Confirm &amp; Analyze</strong>.
            </p>
          </section>
        )}

        {/* Restricted or Stale Navigation */}
        {(session.status === "restricted" ||
          session.status === "no_product" ||
          session.status === "stale_navigation" ||
          session.status === "extraction_error") && (
          <section className="sp-card" role="status">
            <span className="sp-pill sp-pill-warn">
              {session.status === "stale_navigation"
                ? "New Page — Action Needed"
                : session.status === "restricted"
                  ? "Restricted Page"
                  : "No Product Detected"}
            </span>
            <p style={{ margin: "8px 0 0" }}>{session.errorMessage}</p>
            {session.status === "stale_navigation" && (
              <p className="sp-muted" style={{ margin: "6px 0 0" }}>
                For your privacy, activeTab permission is never broadened across
                navigations. Click the extension toolbar icon again to capture
                this page.
              </p>
            )}
          </section>
        )}

        {/* Compact Confirmed Summary Card (collapses editor & match boilerplate after confirmation so TCO sits near top) */}
        {session.status === "captured" &&
          session.extraction?.candidate &&
          captureResult &&
          selectedProductId &&
          !isEditingCapture && (
            <section className="sp-card" data-testid="confirmed-capture-summary">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                  marginBottom: "4px",
                }}
              >
                <span className="sp-pill sp-pill-ok">
                  {captureResult.matchStatus === "exact_match"
                    ? "Exact Catalog Match"
                    : "Confirmed Match"}
                </span>
                <button
                  type="button"
                  className="sp-btn"
                  onClick={() => setIsEditingCapture(true)}
                >
                  Edit captured listing
                </button>
              </div>
              <div style={{ fontWeight: 700, fontSize: "13px" }}>
                {draftName || analysis?.product.name || "Captured Listing"}
              </div>
              <div className="sp-muted">
                {captureResult.capturedOffer.amountMinor !== null
                  ? formatMinor(
                      captureResult.capturedOffer.amountMinor,
                      captureResult.capturedOffer.currency ?? "USD"
                    )
                  : "Price missing"}
                {draftSeller ? ` · ${draftSeller}` : ""}
              </div>
              {captureResult.matchReasons.length > 0 && (
                <div className="sp-muted" style={{ marginTop: "2px" }}>
                  {captureResult.matchReasons.map(formatMatchReason).join(" · ")}
                </div>
              )}
            </section>
          )}

        {/* Capture Review Form */}
        {session.status === "captured" &&
          session.extraction?.candidate &&
          (!captureResult || !selectedProductId || isEditingCapture) && (
            <section className="sp-card">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                  marginBottom: "8px",
                }}
              >
                <h2 className="sp-section-label" style={{ margin: 0 }}>
                  Review Captured Listing
                </h2>
                <span className="sp-pill sp-pill-info">
                  {formatExtractionMethod(
                    session.extraction.candidate.extractionMethod
                  )}
                </span>
              </div>

              {session.extraction.warnings.length > 0 && (
                <div
                  style={{
                    background: "var(--amber-bg)",
                    color: "var(--amber-ink)",
                    borderRadius: "6px",
                    padding: "6px 8px",
                    fontSize: "11px",
                    marginBottom: "8px",
                  }}
                >
                  {session.extraction.warnings
                    .map((w) => formatCaptureWarning(w))
                    .join(" · ")}
                </div>
              )}

              {/* Variant Disambiguation Selector (when ProductGroup has multiple variants) */}
              {candidateVariants.length > 1 && (
                <div className="sp-field">
                  <label htmlFor="variant-picker">
                    Multiple Product Variants Detected — Select Variant
                  </label>
                  <select
                    id="variant-picker"
                    className="sp-select"
                    value={selectedVariantIndex === null ? "" : String(selectedVariantIndex)}
                    onChange={(e) => {
                      if (e.target.value === "") {
                        setSelectedVariantIndex(null);
                        invalidateStaleCapture(true);
                        return;
                      }
                      const idx = Number(e.target.value);
                      const picked = candidateVariants[idx];
                      if (!picked) return;
                      setSelectedVariantIndex(idx);
                      setDraftName(picked.name ?? "");
                      setDraftBrand(
                        picked.brand ?? picked.manufacturer ?? draftBrand
                      );
                      setDraftModel(picked.model ?? "");
                      const firstOffer = picked.offers[0];
                      if (
                        firstOffer?.amountMinor !== null &&
                        firstOffer?.amountMinor !== undefined
                      ) {
                        setDraftPriceText((firstOffer.amountMinor / 100).toString());
                        setDraftCurrency(firstOffer.currency ?? "USD");
                      }
                      setUserEditedFields(["variant"]);
                      setCaptureResult(null);
                      setSelectedProductId(null);
                      setUserConfirmedMatch(false);
                      setAnalysis(null);
                    }}
                  >
                    <option value="">Choose variant before analyzing...</option>
                    {candidateVariants.map((v, idx) => (
                      <option key={idx} value={idx}>
                        {v.name ?? "Variant"} ({v.model ?? "No model"})
                        {v.offers[0]?.amountMinor !== null &&
                        v.offers[0]?.amountMinor !== undefined
                          ? ` — ${formatMinor(
                              v.offers[0].amountMinor,
                              v.offers[0].currency ?? "USD"
                            )}`
                          : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Multi-offer Selector */}
              {candidateVariants.length <= 1 && candidateOffers.length > 1 && (
                <div className="sp-field">
                  <label htmlFor="offer-picker">
                    Multiple Merchant Offers Detected — Select Offer
                  </label>
                  <select
                    id="offer-picker"
                    className="sp-select"
                    value={selectedOfferIndex === null ? "" : String(selectedOfferIndex)}
                    onChange={(e) => {
                      if (e.target.value === "") {
                        setSelectedOfferIndex(null);
                        invalidateStaleCapture(false);
                        return;
                      }
                      const idx = Number(e.target.value);
                      const picked = candidateOffers[idx];
                      if (!picked) return;
                      setSelectedOfferIndex(idx);
                      if (picked.amountMinor !== null) {
                        setDraftPriceText((picked.amountMinor / 100).toString());
                      }
                      setDraftCurrency(picked.currency ?? "USD");
                      setDraftSeller(picked.sellerName ?? "");
                      setUserEditedFields(["price"]);
                      setCaptureResult(null);
                      setSelectedProductId(null);
                      setUserConfirmedMatch(false);
                      setAnalysis(null);
                    }}
                  >
                    <option value="">Choose offer before analyzing...</option>
                    {candidateOffers.map((off, idx) => (
                      <option key={idx} value={idx}>
                        {off.sellerName ?? "Merchant"}:{" "}
                        {formatMinor(off.amountMinor, off.currency ?? "USD")}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="sp-field">
                <label htmlFor="cap-name">Product Name</label>
                <input
                  id="cap-name"
                  className="sp-input"
                  value={draftName}
                  onChange={(e) => {
                    setDraftName(e.target.value);
                    markEdited("name", true);
                  }}
                />
              </div>

              <div className="sp-grid-2">
                <div className="sp-field">
                  <label htmlFor="cap-brand">Manufacturer / Brand</label>
                  <input
                    id="cap-brand"
                    className="sp-input"
                    value={draftBrand}
                    onChange={(e) => {
                      setDraftBrand(e.target.value);
                      markEdited("brand", true);
                    }}
                  />
                </div>
                <div className="sp-field">
                  <label htmlFor="cap-model">Model</label>
                  <input
                    id="cap-model"
                    className="sp-input"
                    value={draftModel}
                    onChange={(e) => {
                      setDraftModel(e.target.value);
                      markEdited("model", true);
                    }}
                  />
                </div>
              </div>

              <div className="sp-grid-2">
                <div className="sp-field">
                  <label htmlFor="cap-price">Advertised Price</label>
                  <input
                    id="cap-price"
                    className="sp-input"
                    placeholder="e.g. 79.00"
                    value={draftPriceText}
                    onChange={(e) => {
                      setDraftPriceText(e.target.value);
                      markEdited("price", false);
                    }}
                  />
                </div>
                <div className="sp-field">
                  <label htmlFor="cap-currency">Currency</label>
                  <input
                    id="cap-currency"
                    className="sp-input"
                    value={draftCurrency}
                    maxLength={3}
                    onChange={(e) => {
                      setDraftCurrency(e.target.value.toUpperCase());
                      markEdited("currency", false);
                    }}
                  />
                </div>
              </div>

              {confirmBlockedReason && (
                <p
                  className="sp-muted"
                  role="alert"
                  style={{
                    margin: "0 0 8px",
                    color: "var(--amber-ink)",
                    fontWeight: 600,
                  }}
                >
                  {confirmBlockedReason}
                </p>
              )}

              <button
                type="button"
                className="sp-btn sp-btn-primary sp-btn-full"
                disabled={backendOk === false || confirmBlockedReason !== null}
                onClick={() => void handleConfirmAndAnalyze()}
              >
                Confirm &amp; Analyze
              </button>
            </section>
          )}

        {busyMessage && (
          <div className="sp-card" role="status">
            <span className="sp-muted">{busyMessage}</span>
          </div>
        )}

        {/* Identity Resolution Outcomes (shown when ambiguous/unmatched or editing capture) */}
        {captureResult && (!selectedProductId || isEditingCapture) && (
          <section className="sp-card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <h2 className="sp-section-label" style={{ margin: 0 }}>
                Catalog Identity Match
              </h2>
              <span
                className={`sp-pill ${
                  captureResult.matchStatus === "exact_match"
                    ? "sp-pill-ok"
                    : captureResult.matchStatus === "possible_match"
                      ? "sp-pill-warn"
                      : "sp-pill-bad"
                }`}
              >
                {captureResult.matchStatus === "exact_match"
                  ? "Exact Catalog Match"
                  : captureResult.matchStatus === "possible_match"
                    ? "Possible Match (Confirm)"
                    : "Unmatched Product"}
              </span>
            </div>

            <p style={{ margin: "6px 0 0" }}>{captureResult.explanation}</p>

            {captureResult.matchStatus === "possible_match" &&
              captureResult.candidates.length > 0 && (
                <div style={{ marginTop: "8px" }}>
                  <p className="sp-section-label">Select matching catalog entry:</p>
                  <ul className="sp-list">
                    {captureResult.candidates.map((cand) => (
                      <li key={cand.productId} className="sp-list-row">
                        <div>
                          <strong>{cand.name}</strong>
                          <div className="sp-muted">
                            {cand.manufacturer} &middot; {cand.model} (
                            {cand.matchReasons.map(formatMatchReason).join(", ")})
                          </div>
                        </div>
                        <button
                          type="button"
                          className="sp-btn sp-btn-primary"
                          onClick={() => {
                            setSelectedProductId(cand.productId);
                            setUserConfirmedMatch(true);
                            setIsEditingCapture(false);
                          }}
                        >
                          Use
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

            {captureResult.matchReasons.length > 0 && (
              <div className="sp-muted" style={{ marginTop: "6px" }}>
                {captureResult.matchReasons.map(formatMatchReason).join(" · ")}
              </div>
            )}

            {captureResult.matchStatus === "unmatched" && (
              <div
                style={{
                  marginTop: "8px",
                  padding: "8px",
                  borderRadius: "6px",
                  background: "var(--canvas)",
                  border: "1px solid var(--border)",
                }}
              >
                <div style={{ fontWeight: 600 }}>
                  {draftName || "Captured Product"}
                </div>
                <div className="sp-muted">
                  Captured price:{" "}
                  {captureResult.capturedOffer.amountMinor !== null
                    ? formatMinor(
                        captureResult.capturedOffer.amountMinor,
                        captureResult.capturedOffer.currency ?? "USD"
                      )
                    : "Unavailable"}
                </div>
                <div className="sp-muted" style={{ marginTop: "4px" }}>
                  Graph ownership dependencies and compatibility cannot be
                  calculated for unmodeled products.
                </div>
              </div>
            )}
          </section>
        )}

        {/* Authoritative Graph-Backed Ownership & Compatibility Result */}
        {analysis && (
          <>
            <section className="sp-card sp-card-tinted">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "6px",
                  marginBottom: "8px",
                }}
              >
                <div>
                  <h2 style={{ margin: 0, fontSize: "15px" }}>
                    {analysis.product.name}
                  </h2>
                  <p className="sp-muted" style={{ margin: 0 }}>
                    {userConfirmedMatch
                      ? "User-confirmed match"
                      : "Canonical Relate match"}{" "}
                    &middot;{" "}
                    {analysis.dataClassification === "illustrative"
                      ? "Illustrative demo"
                      : "Verified"}
                  </p>
                </div>
              </div>

              {/* Horizon Switcher */}
              <div
                className="sp-segmented"
                role="group"
                aria-label="Ownership horizon"
                style={{ marginBottom: "8px" }}
              >
                {HORIZONS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={horizonMonths === h}
                    onClick={() => setHorizonMonths(h)}
                  >
                    {h} mo
                  </button>
                ))}
              </div>

              {/* Feature Profile & Storage Preference (Commercial Feature-Based TCO) */}
              {(analysis.catalogContext === "commercial" ||
                analysis.featureFulfillment) && (
                <div
                  style={{
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    padding: "8px",
                    marginBottom: "8px",
                  }}
                >
                  <div className="sp-field" style={{ marginBottom: "6px" }}>
                    <label htmlFor="ext-usage-profile">Feature Goal</label>
                    <select
                      id="ext-usage-profile"
                      className="sp-select"
                      value={usageProfile}
                      onChange={(e) =>
                        setUsageProfile(
                          e.target.value as
                            | "basic_monitoring"
                            | "recorded_event_history"
                        )
                      }
                    >
                      <option value="recorded_event_history">
                        Review recorded events
                      </option>
                      <option value="basic_monitoring">
                        Live viewing only
                      </option>
                    </select>
                  </div>
                  {usageProfile === "recorded_event_history" && (
                    <div className="sp-field" style={{ marginBottom: "6px" }}>
                      <label htmlFor="ext-storage-pref">Storage Preference</label>
                      <select
                        id="ext-storage-pref"
                        className="sp-select"
                        value={storagePreference}
                        onChange={(e) =>
                          setStoragePreference(
                            e.target.value as "any" | "local" | "cloud"
                          )
                        }
                      >
                        <option value="any">Any (lowest-cost option)</option>
                        <option value="local">Local storage only</option>
                        <option value="cloud">Cloud storage only</option>
                      </select>
                    </div>
                  )}
                  {analysis.featureFulfillment && (
                    <div style={{ fontSize: "11px" }}>
                      <span
                        className={`sp-pill ${
                          analysis.featureFulfillment.status === "supported"
                            ? "sp-pill-ok"
                            : analysis.featureFulfillment.status === "unsupported"
                              ? "sp-pill-bad"
                              : "sp-pill-warn"
                        }`}
                      >
                        Feature: {analysis.featureFulfillment.status}
                      </span>
                      <p className="sp-muted" style={{ margin: "4px 0 0" }}>
                        {analysis.featureFulfillment.summary}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Seeded Setup Selector */}
              <div className="sp-field" style={{ marginBottom: "8px" }}>
                <label htmlFor="ext-setup-select">Home Setup Preset</label>
                <select
                  id="ext-setup-select"
                  className="sp-select"
                  value={selectedSetupId}
                  onChange={(e) => setSelectedSetupId(e.target.value)}
                >
                  <option value="">None (Assume no prior equipment)</option>
                  {(setupOptions?.seededSetups ?? []).map((s) => (
                    <option key={s.setupId} value={s.setupId}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <span className="sp-muted">
                  Extension setup presets stay local to the extension side panel
                  (separate from your web app session).
                </span>
              </div>

              {/* Captured vs Catalog Price Toggle when different or captured */}
              {analysis.capturedRootOfferApplied && (
                <div
                  style={{
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    padding: "8px",
                    marginBottom: "8px",
                    fontSize: "11px",
                  }}
                >
                  <div>
                    <strong>Captured listing price used:</strong>{" "}
                    <span className="sp-money">
                      {formatMinor(
                        analysis.capturedRootOfferApplied.capturedAmountMinor,
                        analysis.capturedRootOfferApplied.capturedCurrency
                      )}
                    </span>{" "}
                    (unverified capture)
                  </div>
                  {analysis.capturedRootOfferApplied.catalogLowestAmountMinor !==
                    null && (
                    <div className="sp-muted">
                      Catalog reference price:{" "}
                      {formatMinor(
                        analysis.capturedRootOfferApplied.catalogLowestAmountMinor,
                        analysis.currency
                      )}{" "}
                      &middot;{" "}
                      <button
                        type="button"
                        onClick={() => setUseCapturedPrice((v) => !v)}
                        style={{
                          background: "none",
                          border: "none",
                          padding: 0,
                          color: "var(--teal)",
                          fontWeight: 600,
                          cursor: "pointer",
                          textDecoration: "underline",
                        }}
                      >
                        {useCapturedPrice
                          ? "Switch to catalog price"
                          : "Use captured price"}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Totals */}
              <div className="sp-grid-2">
                <div
                  style={{
                    background: "var(--surface)",
                    borderRadius: "8px",
                    padding: "8px",
                    border: "1px solid var(--border)",
                  }}
                >
                  <div className="sp-muted">
                    {analysis.estimateEligibility === "unsupported_feature"
                      ? `Hardware only (${analysis.horizonMonths}m)`
                      : `Baseline (${analysis.horizonMonths}m)`}
                  </div>
                  <div className="sp-money" style={{ fontSize: "20px" }}>
                    {analysis.baseline.status === "currency_mismatch"
                      ? "Unavailable"
                      : formatMinor(
                          analysis.baseline.totalMinor,
                          analysis.currency
                        )}
                  </div>
                </div>
                <div
                  style={{
                    background: "var(--surface)",
                    borderRadius: "8px",
                    padding: "8px",
                    border: "1px solid var(--border)",
                  }}
                >
                  <div className="sp-muted">With Your Setup</div>
                  <div
                    className="sp-money"
                    style={{ fontSize: "20px", color: "var(--teal)" }}
                  >
                    {analysis.incremental.status === "currency_mismatch"
                      ? "Unavailable"
                      : formatMinor(
                          analysis.incremental.totalMinor,
                          analysis.currency
                        )}
                  </div>
                </div>
              </div>

              {/* Compatibility & Readiness */}
              {analysis.compatibility && (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "6px",
                    marginTop: "8px",
                  }}
                >
                  <span
                    className={`sp-pill ${
                      analysis.compatibility.compatibility.status ===
                      "compatible"
                        ? "sp-pill-ok"
                        : analysis.compatibility.compatibility.status ===
                            "incompatible"
                          ? "sp-pill-bad"
                          : "sp-pill-warn"
                    }`}
                  >
                    Compatibility: {analysis.compatibility.compatibility.status}
                  </span>
                  <span
                    className={`sp-pill ${
                      analysis.compatibility.readiness.status === "ready"
                        ? "sp-pill-ok"
                        : analysis.compatibility.readiness.status ===
                            "not_ready"
                          ? "sp-pill-bad"
                          : "sp-pill-warn"
                    }`}
                  >
                    Readiness: {analysis.compatibility.readiness.status}
                  </span>
                </div>
              )}
            </section>

            {/* Ownership Dependencies */}
            <section className="sp-card">
              <h2 className="sp-section-label">
                Ownership Cost Breakdown &amp; Dependencies
              </h2>
              <ul className="sp-list">
                {analysis.costBreakdown.map((line) => (
                  <li key={line.costId} className="sp-list-row">
                    <div>
                      <div style={{ fontWeight: 600 }}>{line.name}</div>
                      <div className="sp-muted">
                        {line.kind.replace(/_/g, " ")}
                        {line.alreadyOwned ? " · Owned ($0)" : ""}
                        {line.provenance?.sourceIds.includes("captured-listing")
                          ? " · Captured listing"
                          : " · Relate catalog"}
                      </div>
                    </div>
                    <span className="sp-money">
                      {formatMinor(
                        selectedSetupId
                          ? line.incrementalAmountMinor
                          : line.baselineAmountMinor,
                        analysis.currency
                      )}
                    </span>
                  </li>
                ))}
              </ul>

              <div style={{ marginTop: "8px" }}>
                <button
                  type="button"
                  className="sp-btn sp-btn-full"
                  aria-expanded={showEvidence}
                  onClick={() => setShowEvidence((v) => !v)}
                >
                  {showEvidence ? "Hide Provenance Details" : "View Evidence & Provenance"}
                </button>
              </div>

              {showEvidence && (
                <div
                  style={{
                    marginTop: "8px",
                    padding: "8px",
                    borderRadius: "6px",
                    background: "var(--canvas)",
                    border: "1px solid var(--border)",
                    fontSize: "11px",
                  }}
                >
                  <div>
                    <strong>Analysis Timestamp:</strong> {analysis.asOf}
                  </div>
                  <div>
                    <strong>Capture Method:</strong>{" "}
                    {captureResult?.captureMetadata.extractionMethod
                      ? formatExtractionMethod(
                          captureResult.captureMetadata.extractionMethod
                        )
                      : "Catalog record"}
                  </div>
                  {analysis.capturedRootOfferApplied && (
                    <div>
                      <strong>Root Offer Provenance:</strong> Unverified
                      captured listing price; dependencies &amp; subscriptions use
                      Relate catalog records.
                    </div>
                  )}
                  <div style={{ marginTop: "6px" }}>
                    <button
                      type="button"
                      className="sp-btn"
                      onClick={() => setShowTechnicalDetails((v) => !v)}
                    >
                      {showTechnicalDetails
                        ? "Hide Technical Details"
                        : "Technical details"}
                    </button>
                    {showTechnicalDetails && (
                      <div className="sp-muted" style={{ marginTop: "4px" }}>
                        <div>
                          Raw match codes:{" "}
                          {captureResult?.matchReasons.join(", ") || "none"}
                        </div>
                        <div>
                          Raw method:{" "}
                          {captureResult?.captureMetadata.extractionMethod ??
                            "catalog"}
                        </div>
                        {captureResult && captureResult.warnings.length > 0 && (
                          <div>
                            Raw warnings: {captureResult.warnings.join(", ")}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Lightweight Contextual Advisor Quick Actions */}
            <section className="sp-card" data-testid="ext-advisor-card">
              <h2 className="sp-section-label">Ask BeforeYouBuy</h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "8px" }}>
                <button
                  type="button"
                  className="sp-btn"
                  style={{ fontSize: "11px", padding: "4px 8px" }}
                  disabled={analysisPending}
                  onClick={() => runQuickAdvisor("explain_cost_drivers")}
                >
                  Explain cost
                </button>
                <button
                  type="button"
                  className="sp-btn"
                  style={{ fontSize: "11px", padding: "4px 8px" }}
                  disabled={analysisPending}
                  onClick={() => runQuickAdvisor("explain_hardware_or_subscription_dependency")}
                >
                  Plans &amp; hubs
                </button>
                <button
                  type="button"
                  className="sp-btn"
                  style={{ fontSize: "11px", padding: "4px 8px" }}
                  disabled={analysisPending}
                  onClick={() => runQuickAdvisor("explain_feature_limitation")}
                >
                  Storage limits
                </button>
              </div>
              {advisorAnswer && (
                <div style={{ fontSize: "11px", lineHeight: 1.4 }}>
                  <div style={{ fontWeight: 600 }}>{advisorAnswer.headline}</div>
                  {advisorAnswer.detail && (
                    <p className="sp-muted" style={{ margin: "4px 0 0" }}>
                      {advisorAnswer.detail}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Validated Deep Links into Full Web Application (HTTP development mode only) */}
            {EXTENSION_TRANSPORT_MODE === "http" && (
              <section className="sp-card">
                <h2 className="sp-section-label">Explore in BeforeYouBuy Web App</h2>
                <div className="sp-grid-2">
                  <button
                    type="button"
                    className="sp-btn"
                    onClick={() =>
                      openWebRoute(
                        `/products/${encodeURIComponent(analysis.productId)}?catalog=${encodeURIComponent(analysis.catalogContext ?? "illustrative")}`
                      )
                    }
                  >
                    Product Detail
                  </button>
                  <button
                    type="button"
                    className="sp-btn"
                    onClick={() =>
                      openWebRoute(
                        `/explore?productId=${encodeURIComponent(analysis.productId)}&catalog=${encodeURIComponent(analysis.catalogContext ?? "illustrative")}`
                      )
                    }
                  >
                    Graph Explorer
                  </button>
                  <button
                    type="button"
                    className="sp-btn"
                    onClick={() =>
                      openWebRoute(
                        `/compare?products=${encodeURIComponent(
                          `${analysis.productId},${validateSafeCompareAlt(analysis.productId, analysis.catalogContext)}`
                        )}&horizon=${horizonMonths}&catalog=${encodeURIComponent(analysis.catalogContext ?? "illustrative")}`
                      )
                    }
                  >
                    Compare Alternatives
                  </button>
                  <button
                    type="button"
                    className="sp-btn"
                    onClick={() =>
                      openWebRoute(
                        `/setup?catalog=${encodeURIComponent(analysis.catalogContext ?? "illustrative")}`
                      )
                    }
                  >
                    My Ecosystem
                  </button>
                </div>
                <p className="sp-muted" style={{ margin: "6px 0 0" }}>
                  The full web application uses standard catalog pricing rather than
                  temporary captured listing overrides.
                </p>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
