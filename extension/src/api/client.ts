import type { RuntimeStatus } from "../../../src/runtime/intelligence-client";
import {
  IntelligenceClientError,
  WorkerIntelligenceClient,
} from "../../../src/runtime/worker-intelligence-client";
import type { CaptureCandidatePayload } from "../capture/extract-product";

export const LOCAL_API_BASE = "http://127.0.0.1:3000";

export const EXTENSION_TRANSPORT_MODE: "worker" | "http" =
  import.meta.env.VITE_EXTENSION_TRANSPORT === "http" ? "http" : "worker";

export interface CapturePreviewResult {
  captureToken: string;
  matchStatus: "exact_match" | "possible_match" | "unmatched";
  matchedProductId: string | null;
  matchReasons: string[];
  candidates: Array<{
    productId: string;
    name: string;
    manufacturer: string;
    model: string;
    variant: string | null;
    productConfiguration?: string | null;
    catalogContext?: "illustrative" | "commercial";
    dataClassification: "illustrative" | "verified";
    matchStrength: "strong" | "weak";
    matchReasons: string[];
  }>;
  catalogContext: "illustrative" | "commercial" | "unverified_capture";
  dataClassification: "illustrative" | "verified" | "unverified_capture";
  capturedOffer: {
    amountMinor: number | null;
    currency: string | null;
    rawPriceText: string | null;
    availability: string | null;
    sellerName: string | null;
    offerUrl: string | null;
    provenance: "captured_listing";
    verified: false;
  };
  captureMetadata: {
    pageUrl: string;
    capturedAt: string;
    receivedAt: string;
    extractionMethod: "json_ld" | "dom" | "manual";
    userEditedFields: string[];
  };
  analysisAvailable: boolean;
  warnings: string[];
  explanation: string;
}

export interface SetupOptionsSummary {
  ecosystems: Array<{ ecosystemId: string; name: string; vendor: string }>;
  protocols: Array<{ protocolId: string; name: string }>;
  supportedIntegrationFeatureScopes: string[];
  seededSetups: Array<{
    setupId: string;
    name: string;
    region: string;
    currency: string;
    catalogContext?: "illustrative" | "commercial";
  }>;
}

export interface ExtensionOwnershipAnalysisResult {
  productId: string;
  product: {
    productId: string;
    name: string;
    manufacturer: string;
    model: string;
    variant: string | null;
    catalogContext?: "illustrative" | "commercial";
    productConfiguration?: string | null;
    dataClassification: "illustrative" | "verified";
  };
  horizonMonths: number;
  currency: string;
  asOf: string;
  catalogContext?: "illustrative" | "commercial";
  dataClassification: "illustrative" | "verified";
  estimateEligibility?: "eligible" | "unsupported_feature" | "unknown_feature";
  acquisitionOnlyNote?: string | null;
  warnings?: Array<{ code: string; severity: string; message: string }>;
  featureFulfillment?: {
    usageProfile: "basic_monitoring" | "recorded_event_history";
    storagePreference: "any" | "local" | "cloud";
    status: "supported" | "unsupported" | "unknown";
    selectedStoragePath: "local" | "cloud" | "included_local" | "none" | null;
    summary: string;
    reasons: string[];
  };
  baseline: {
    status: "complete" | "incomplete" | "currency_mismatch";
    totalMinor: number | null;
    knownSubtotalMinor: number;
  };
  incremental: {
    status: "complete" | "incomplete" | "currency_mismatch";
    totalMinor: number | null;
    knownSubtotalMinor: number;
  };
  costBreakdown: Array<{
    costId: string;
    kind: string;
    name: string;
    status: string;
    alreadyOwned: boolean;
    baselineAmountMinor: number | null;
    incrementalAmountMinor: number | null;
    unitAmountMinor: number | null;
    numberOfCharges: number | null;
    provenance: {
      observationId: string;
      sourceIds: string[];
      observedAt: string;
      currency: string;
      dataClassification: string;
    } | null;
  }>;
  compatibility?: {
    compatibility: { status: "compatible" | "incompatible" | "unknown" };
    readiness: { status: "ready" | "not_ready" | "unknown" };
  };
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
  assumptions: string[];
}

export interface ExtensionAdvisorResult {
  headline: string;
  sections: Array<{ heading: string; body: string }>;
}

export class ExtensionApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number | null = null,
    public readonly code?: string
  ) {
    super(message);
  }
}

export interface ExtensionRuntimeSnapshot {
  transportMode: "worker" | "http";
  stage: "idle" | "initializing" | "ready" | "failed";
  status: RuntimeStatus | null;
  error: string | null;
}

let extWorkerClient: WorkerIntelligenceClient | null = null;
let extInitPromise: Promise<RuntimeStatus> | null = null;
let extAttemptId = 0;

let extRuntimeSnapshot: ExtensionRuntimeSnapshot = {
  transportMode: EXTENSION_TRANSPORT_MODE,
  stage: EXTENSION_TRANSPORT_MODE === "http" ? "ready" : "idle",
  status: null,
  error: null,
};

const extListeners = new Set<(snap: ExtensionRuntimeSnapshot) => void>();

function notifyExtRuntime(next: Partial<ExtensionRuntimeSnapshot>): void {
  extRuntimeSnapshot = { ...extRuntimeSnapshot, ...next };
  for (const fn of extListeners) {
    fn(extRuntimeSnapshot);
  }
}

function getExtWorkerClient(): WorkerIntelligenceClient {
  if (!extWorkerClient) {
    extWorkerClient = new WorkerIntelligenceClient();
    extWorkerClient.subscribeFatalFailure((err) => {
      extAttemptId += 1;
      extInitPromise = null;
      notifyExtRuntime({
        stage: "failed",
        status: extRuntimeSnapshot.status
          ? {
              ...extRuntimeSnapshot.status,
              state: "FAILED",
              error: {
                code: err.code,
                message: err.message,
                statusCode: err.statusCode,
                isWasmTrap: err.isWasmTrap,
              },
            }
          : null,
        error: err.message,
      });
    });
  }
  return extWorkerClient;
}

export function getExtensionRuntimeSnapshot(): ExtensionRuntimeSnapshot {
  return extRuntimeSnapshot;
}

export function subscribeExtensionRuntime(
  listener: (snap: ExtensionRuntimeSnapshot) => void
): () => void {
  extListeners.add(listener);
  listener(extRuntimeSnapshot);
  return () => {
    extListeners.delete(listener);
  };
}

export async function ensureExtensionRuntimeReady(
  isRetry = false
): Promise<RuntimeStatus> {
  if (EXTENSION_TRANSPORT_MODE === "http") {
    return {
      state: "READY",
      engine: "relate-wasm",
      engineVersion: "1.5.0",
      schemaVersion: "2.3.1",
      catalogFingerprint: null,
      storageMode: null,
      requestedStorageMode: null,
      fallbackUsed: false,
      fallbackReason: null,
      storeName: null,
      recoveredFromIncomplete: false,
      reseeded: false,
      generation: 0,
      error: null,
    };
  }

  if (
    !isRetry &&
    extRuntimeSnapshot.stage === "ready" &&
    extRuntimeSnapshot.status?.state === "READY"
  ) {
    return extRuntimeSnapshot.status;
  }

  if (!isRetry && extInitPromise) {
    return extInitPromise;
  }

  const client = getExtWorkerClient();
  if (isRetry) {
    client.terminateAndReset();
  }

  const attemptId = ++extAttemptId;
  notifyExtRuntime({ stage: "initializing", error: null });

  let run: Promise<RuntimeStatus> | null = null;
  run = (async () => {
    try {
      const status = await client.initialize({
        storageMode: "memory",
        allowMemoryFallback: false,
      });
      if (attemptId !== extAttemptId) {
        return status;
      }
      notifyExtRuntime({
        stage: "ready",
        status,
        error: null,
      });
      return status;
    } catch (err) {
      if (attemptId === extAttemptId) {
        notifyExtRuntime({
          stage: "failed",
          status: null,
          error:
            err instanceof Error
              ? err.message
              : "Failed to initialize extension-local Relate WASM runtime.",
        });
      }
      throw err;
    } finally {
      if (extInitPromise === run) {
        extInitPromise = null;
      }
    }
  })();

  extInitPromise = run;
  return run;
}

export async function disposeExtensionRuntime(): Promise<void> {
  if (extWorkerClient) {
    await extWorkerClient.dispose();
  }
  extInitPromise = null;
  notifyExtRuntime({ stage: "idle", status: null, error: null });
}

async function runInExtWorker<T>(
  fn: (client: WorkerIntelligenceClient) => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
  try {
    await ensureExtensionRuntimeReady(false);
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const client = getExtWorkerClient();
    if (!signal) {
      return await fn(client);
    }
    return await new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
      signal.addEventListener("abort", onAbort, { once: true });
      fn(client).then(
        (res) => {
          signal.removeEventListener("abort", onAbort);
          resolve(res);
        },
        (err) => {
          signal.removeEventListener("abort", onAbort);
          reject(err);
        }
      );
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    if (err instanceof IntelligenceClientError) {
      throw new ExtensionApiError(err.message, err.statusCode, err.code);
    }
    throw new ExtensionApiError(
      err instanceof Error ? err.message : "Extension intelligence call failed.",
      500
    );
  }
}

async function fetchJson<T>(
  path: string,
  init: RequestInit = {},
  signal?: AbortSignal
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${LOCAL_API_BASE}${path}`, {
      ...init,
      signal,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ExtensionApiError(
      "Cannot reach BeforeYouBuy backend on http://127.0.0.1:3000. Start the local server with `npm start`.",
      null
    );
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const errObj = parsed as { error?: { message?: string } } | null;
    throw new ExtensionApiError(
      errObj?.error?.message ?? `Request failed (${response.status}).`,
      response.status
    );
  }

  return parsed as T;
}

export const extensionApiClient = {
  checkHealth: async (
    signal?: AbortSignal
  ): Promise<{ status: string; database: string }> => {
    if (EXTENSION_TRANSPORT_MODE === "http") {
      return fetchJson<{ status: string; database: string }>(
        "/health",
        {},
        signal
      );
    }
    return runInExtWorker(async (client) => {
      const status = await client.getRuntimeStatus();
      const ready = status.state === "READY";
      return {
        status: ready ? "ok" : "unavailable",
        database: ready ? "ready" : "unavailable",
      };
    }, signal);
  },

  getSetupOptions: async (
    catalogContext?: "illustrative" | "commercial",
    signal?: AbortSignal
  ): Promise<SetupOptionsSummary> => {
    if (EXTENSION_TRANSPORT_MODE === "http") {
      return fetchJson<SetupOptionsSummary>(
        catalogContext
          ? `/api/setup-options?catalogContext=${encodeURIComponent(catalogContext)}`
          : "/api/setup-options",
        {},
        signal
      );
    }
    return runInExtWorker(
      (client) =>
        client.getSetupOptions({
          catalogContext,
        }) as unknown as Promise<SetupOptionsSummary>,
      signal
    );
  },

  previewCapture: async (
    payload: CaptureCandidatePayload,
    signal?: AbortSignal
  ): Promise<CapturePreviewResult> => {
    if (EXTENSION_TRANSPORT_MODE === "http") {
      return fetchJson<CapturePreviewResult>(
        "/api/capture",
        { method: "POST", body: JSON.stringify(payload) },
        signal
      );
    }
    return runInExtWorker(
      (client) =>
        client.resolveCapture(
          payload as unknown as Parameters<typeof client.resolveCapture>[0]
        ) as unknown as Promise<CapturePreviewResult>,
      signal
    );
  },

  analyzeMatchedProduct: async (
    params: {
      productId: string;
      horizonMonths: number;
      currency: string;
      setupId?: string;
      analysisMode?: "illustrative" | "verified";
      usageScenario?: {
        usageProfile?: "basic_monitoring" | "recorded_event_history";
        storagePreference?: "any" | "local" | "cloud";
      };
      capturedRootOffer?: {
        captureToken?: string;
        boundProductId?: string;
        amountMinor: number;
        currency: string;
        sellerName?: string | null;
        pageUrl?: string | null;
        capturedAt?: string;
        extractionMethod?: "json_ld" | "dom" | "manual";
        userEdited?: boolean;
      };
    },
    signal?: AbortSignal
  ): Promise<ExtensionOwnershipAnalysisResult> => {
    if (EXTENSION_TRANSPORT_MODE === "http") {
      return fetchJson<ExtensionOwnershipAnalysisResult>(
        "/api/analyze",
        {
          method: "POST",
          body: JSON.stringify({
            ...params,
            includeCompatibility: true,
          }),
        },
        signal
      );
    }
    return runInExtWorker(
      (client) =>
        client.analyzeOwnership({
          ...params,
          includeCompatibility: true,
        } as unknown as Parameters<typeof client.analyzeOwnership>[0]) as unknown as Promise<ExtensionOwnershipAnalysisResult>,
      signal
    );
  },

  explainWithAdvisor: async (
    params: {
      intent:
        | "explain_cost_drivers"
        | "explain_hardware_or_subscription_dependency"
        | "explain_feature_limitation";
      productIds: string[];
      setupId?: string;
      horizonMonths: number;
      currency: string;
      perspective: "baseline" | "incremental";
      analysisMode?: "illustrative" | "verified";
      usageScenario?: {
        usageProfile?: "basic_monitoring" | "recorded_event_history";
        storagePreference?: "any" | "local" | "cloud";
      };
      capturedRootOffer?: {
        captureToken?: string;
        boundProductId?: string;
        amountMinor: number;
        currency: string;
        sellerName?: string | null;
        pageUrl?: string | null;
        capturedAt?: string;
        extractionMethod?: "json_ld" | "dom" | "manual";
        userEdited?: boolean;
      };
    },
    signal?: AbortSignal
  ): Promise<ExtensionAdvisorResult> => {
    if (EXTENSION_TRANSPORT_MODE === "http") {
      return fetchJson<ExtensionAdvisorResult>(
        "/api/advisor/explain",
        {
          method: "POST",
          body: JSON.stringify(params),
        },
        signal
      );
    }
    return runInExtWorker(
      (client) =>
        client.explain(
          params as unknown as Parameters<typeof client.explain>[0]
        ) as unknown as Promise<ExtensionAdvisorResult>,
      signal
    );
  },
};
