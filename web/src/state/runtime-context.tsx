import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { RuntimeStatus } from "../../../src/runtime/intelligence-client";
import {
  IntelligenceClientError,
  WorkerIntelligenceClient,
} from "../../../src/runtime/worker-intelligence-client";

export type RuntimeUiStage =
  | "idle"
  | "initializing_engine"
  | "preparing_catalog"
  | "ready"
  | "recovering"
  | "failed";

export type IntelligenceTransportMode = "worker" | "http";

export interface RuntimeCatalogStats {
  productCount: number;
  illustrativeCount: number;
  commercialCount: number;
}

export interface RuntimeSnapshot {
  transportMode: IntelligenceTransportMode;
  stage: RuntimeUiStage;
  status: RuntimeStatus | null;
  error: string | null;
  catalogStats: RuntimeCatalogStats | null;
}

const TRANSPORT_MODE: IntelligenceTransportMode =
  import.meta.env.VITE_INTELLIGENCE_TRANSPORT === "http" ? "http" : "worker";

let singletonClient: WorkerIntelligenceClient | null = null;
let activeInitPromise: Promise<RuntimeStatus> | null = null;
let currentAttemptId = 0;

let currentSnapshot: RuntimeSnapshot = {
  transportMode: TRANSPORT_MODE,
  stage: TRANSPORT_MODE === "http" ? "ready" : "idle",
  status: null,
  error: null,
  catalogStats: null,
};

const listeners = new Set<(snap: RuntimeSnapshot) => void>();

function notify(next: Partial<RuntimeSnapshot>) {
  currentSnapshot = { ...currentSnapshot, ...next };
  for (const fn of listeners) {
    fn(currentSnapshot);
  }
}

export function getTransportMode(): IntelligenceTransportMode {
  return TRANSPORT_MODE;
}

export function getSingletonWorkerClient(): WorkerIntelligenceClient {
  if (!singletonClient) {
    singletonClient = new WorkerIntelligenceClient();
    singletonClient.subscribeFatalFailure((err) => {
      reportWorkerFatalFailure(err);
    });
  }
  return singletonClient;
}

export function reportWorkerFatalFailure(err: unknown): void {
  if (
    err instanceof IntelligenceClientError &&
    (err.code === "WORKER_CRASHED" ||
      err.code === "WORKER_MESSAGE_ERROR" ||
      err.code === "WASM_TRAP" ||
      err.code === "WORKER_TERMINATED" ||
      err.code === "REQUEST_TIMEOUT" ||
      err.isWasmTrap)
  ) {
    currentAttemptId += 1;
    activeInitPromise = null;
    notify({
      stage: "failed",
      status: currentSnapshot.status
        ? {
            ...currentSnapshot.status,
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
  }
}

export async function ensureWorkerRuntimeInitialized(
  isRetry = false
): Promise<RuntimeStatus> {
  if (TRANSPORT_MODE === "http") {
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
    currentSnapshot.stage === "ready" &&
    currentSnapshot.status?.state === "READY"
  ) {
    return currentSnapshot.status;
  }

  if (!isRetry && activeInitPromise) {
    return activeInitPromise;
  }

  const client = getSingletonWorkerClient();
  if (isRetry) {
    client.terminateAndReset();
  }

  const attemptId = ++currentAttemptId;

  notify({
    stage: isRetry ? "recovering" : "initializing_engine",
    error: null,
  });

  let run: Promise<RuntimeStatus> | null = null;
  run = (async () => {
    try {
      // Transition stage cleanly as worker initializes WASM + OPFS catalog
      const stageTimer = setTimeout(() => {
        if (
          attemptId === currentAttemptId &&
          (currentSnapshot.stage === "initializing_engine" ||
            currentSnapshot.stage === "recovering")
        ) {
          notify({ stage: "preparing_catalog" });
        }
      }, 150);

      let status: RuntimeStatus;
      try {
        status = await client.initialize({
          storageMode: "opfs",
          allowMemoryFallback: true,
        });
      } finally {
        clearTimeout(stageTimer);
      }

      if (attemptId !== currentAttemptId) {
        return status;
      }

      let catalogStats: RuntimeCatalogStats | null = null;
      const res = await client.listProducts({ includeOfferSummary: false });
      const products = res.products as Array<{ catalogContext?: string }>;
      catalogStats = {
        productCount: products.length,
        illustrativeCount: products.filter(
          (p) => (p.catalogContext ?? "illustrative") === "illustrative"
        ).length,
        commercialCount: products.filter(
          (p) => p.catalogContext === "commercial"
        ).length,
      };

      if (attemptId !== currentAttemptId) {
        return status;
      }

      notify({
        stage: "ready",
        status,
        error: null,
        catalogStats,
      });
      return status;
    } catch (err) {
      if (attemptId !== currentAttemptId) {
        throw err;
      }
      const message =
        err instanceof Error
          ? err.message
          : "Failed to initialize Relate WASM browser runtime.";
      notify({
        stage: "failed",
        status: null,
        error: message,
      });
      throw err;
    } finally {
      if (activeInitPromise === run) {
        activeInitPromise = null;
      }
    }
  })();

  activeInitPromise = run;
  return run;
}

interface RuntimeContextValue extends RuntimeSnapshot {
  isReady: boolean;
  retry: () => Promise<void>;
}

const RuntimeContext = createContext<RuntimeContextValue | null>(null);

export function RuntimeProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>(currentSnapshot);

  useEffect(() => {
    listeners.add(setSnapshot);
    setSnapshot(currentSnapshot);

    if (TRANSPORT_MODE === "worker" && currentSnapshot.stage === "idle") {
      void ensureWorkerRuntimeInitialized(false).catch(() => {
        // Error state is stored in snapshot
      });
    }

    return () => {
      listeners.delete(setSnapshot);
    };
  }, []);

  const retry = useCallback(async () => {
    try {
      await ensureWorkerRuntimeInitialized(true);
    } catch {
      // Error state is stored in snapshot
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const api: Record<string, unknown> = {
      getSnapshot: () => currentSnapshot,
    };
    if (import.meta.env.VITE_ENABLE_TEST_CONTROLS === "true") {
      api.retry = () => ensureWorkerRuntimeInitialized(true);
      api.simulateFatalWorkerFailure = () => {
        const client = getSingletonWorkerClient();
        const crashErr = new IntelligenceClientError({
          code: "WORKER_CRASHED",
          message: "Simulated dedicated worker termination.",
          statusCode: 500,
        });
        client.terminateAndReset(crashErr);
        reportWorkerFatalFailure(crashErr);
      };
    }
    (window as unknown as { __BYB_RUNTIME__?: unknown }).__BYB_RUNTIME__ = api;
  }, []);

  const value = useMemo<RuntimeContextValue>(
    () => ({
      ...snapshot,
      isReady: snapshot.stage === "ready",
      retry,
    }),
    [snapshot, retry]
  );

  return (
    <RuntimeContext.Provider value={value}>{children}</RuntimeContext.Provider>
  );
}

export function useRuntime(): RuntimeContextValue {
  const ctx = useContext(RuntimeContext);
  if (!ctx) {
    throw new Error("useRuntime must be used inside RuntimeProvider.");
  }
  return ctx;
}
