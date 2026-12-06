/// <reference lib="webworker" />
import wasmUrl from "@relate/relate-wasm/relate_bg.wasm?url";
import { COMMERCIAL_CATALOG } from "../../data/catalog/commercial/commercial-catalog.js";
import { DEMO_CATALOG } from "../../data/catalog/demo-catalog.js";
import { DisabledAdvisorProvider } from "../application/advisor/providers/disabled-provider.js";
import { SCHEMA_VERSION } from "../graph/schema.js";
import {
  buildVersionedStoreName,
  computeCatalogFingerprint,
} from "../graph/seed-plan.js";
import { WasmDatabaseHandle } from "../graph/wasm/wasm-database-handle.js";
import { WasmGraphRepository } from "../graph/wasm/wasm-graph-repository.js";
import {
  createIntelligenceServices,
  type IntelligenceServices,
} from "./compose-services.js";
import type {
  InitializeRuntimeOptions,
  RuntimeStatus,
} from "./intelligence-client.js";
import {
  dispatchWorkerOperation,
  mapToIntelligenceError,
} from "./worker-dispatcher.js";
import type { WorkerRequest, WorkerResponse } from "./worker-protocol.js";

const ENGINE_VERSION = "1.5.0";

let handle: WasmDatabaseHandle | null = null;
let repo: WasmGraphRepository | null = null;
let services: IntelligenceServices | null = null;
let initPromise: Promise<RuntimeStatus> | null = null;
let messageQueue: Promise<void> = Promise.resolve();
let activeSessionToken = 0;

let runtimeStatus: RuntimeStatus = {
  state: "NOT_STARTED",
  engine: "relate-wasm",
  engineVersion: ENGINE_VERSION,
  schemaVersion: SCHEMA_VERSION,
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

async function performInitialize(
  options: InitializeRuntimeOptions = {},
  requestGeneration = 1
): Promise<RuntimeStatus> {
  if (
    runtimeStatus.state === "READY" &&
    services &&
    repo?.isReady &&
    runtimeStatus.generation === requestGeneration
  ) {
    return { ...runtimeStatus };
  }
  if (initPromise) {
    return initPromise;
  }

  const sessionToken = ++activeSessionToken;

  initPromise = (async () => {
    const requestedStorageMode = options.storageMode ?? "opfs";
    const allowMemoryFallback = options.allowMemoryFallback ?? true;
    const catalogs = [DEMO_CATALOG, COMMERCIAL_CATALOG];
    const fingerprint = computeCatalogFingerprint(catalogs);
    const storeName =
      requestedStorageMode === "opfs"
        ? (options.storeName ??
          buildVersionedStoreName(SCHEMA_VERSION, fingerprint))
        : undefined;

    runtimeStatus = {
      ...runtimeStatus,
      state: "INITIALIZING",
      catalogFingerprint: fingerprint,
      requestedStorageMode,
      generation: requestGeneration,
      error: null,
    };

    try {
      if (handle) {
        handle.dispose();
        handle = null;
        repo = null;
        services = null;
      }

      const openedHandle = await WasmDatabaseHandle.open({
        mode: requestedStorageMode,
        storeName,
        allowMemoryFallback,
        wasmInput: wasmUrl,
      });

      if (sessionToken !== activeSessionToken) {
        openedHandle.dispose();
        throw new Error("Worker initialization superseded by disposal or newer session.");
      }

      handle = openedHandle;
      repo = new WasmGraphRepository(handle);
      const existingMeta = await repo.readInitMeta();
      if (
        existingMeta !== null &&
        existingMeta.status === "INITIALIZING"
      ) {
        runtimeStatus = { ...runtimeStatus, state: "RECOVERING" };
      }

      const initResult = await repo.initializeCatalogs(catalogs);
      if (sessionToken !== activeSessionToken) {
        if (handle) {
          handle.dispose();
          handle = null;
        }
        repo = null;
        services = null;
        throw new Error("Worker initialization superseded before completion.");
      }

      services = createIntelligenceServices(repo, {
        priceMaxAgeDays: 30,
        advisorProvider: new DisabledAdvisorProvider(),
      });

      runtimeStatus = {
        state: "READY",
        engine: "relate-wasm",
        engineVersion: ENGINE_VERSION,
        schemaVersion: initResult.schemaVersion,
        catalogFingerprint: initResult.catalogFingerprint,
        storageMode: handle.backingMode,
        requestedStorageMode,
        fallbackUsed: handle.fallbackUsed,
        fallbackReason: handle.fallbackReason,
        storeName: handle.storeName,
        recoveredFromIncomplete: initResult.recoveredFromIncomplete,
        reseeded: initResult.reseeded,
        generation: requestGeneration,
        error: null,
      };
      return { ...runtimeStatus };
    } catch (err) {
      const mapped = mapToIntelligenceError(err);
      if (handle) {
        handle.dispose();
        handle = null;
      }
      repo = null;
      services = null;
      runtimeStatus = {
        ...runtimeStatus,
        state: "FAILED",
        storageMode: null,
        error: mapped,
      };
      throw err;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

async function performDispose(): Promise<void> {
  activeSessionToken += 1;
  if (handle) {
    handle.dispose();
    handle = null;
  }
  repo = null;
  services = null;
  runtimeStatus = {
    ...runtimeStatus,
    state: "DISPOSED",
    storageMode: null,
    error: null,
  };
}

async function handleMessage(event: MessageEvent<WorkerRequest>): Promise<void> {
  const req = event.data;
  const requestId =
    req && typeof req === "object" && typeof req.requestId === "string"
      ? req.requestId
      : "unknown";
  const generation =
    req && typeof req === "object" && typeof req.generation === "number"
      ? req.generation
      : runtimeStatus.generation;
  const operation =
    req && typeof req === "object" && typeof req.operation === "string"
      ? req.operation
      : ("getRuntimeStatus" as const);

  try {
    const data = await dispatchWorkerOperation(req, () => services, {
      getStatus: () => ({ ...runtimeStatus }),
      initialize: (payload, reqGeneration) =>
        performInitialize((payload ?? {}) as InitializeRuntimeOptions, reqGeneration),
      dispose: performDispose,
    });

    const resp = {
      requestId,
      generation,
      operation,
      ok: true,
      data,
    } as WorkerResponse;
    self.postMessage(resp);
  } catch (err) {
    const resp: WorkerResponse = {
      requestId,
      generation,
      operation,
      ok: false,
      error: mapToIntelligenceError(err),
    };
    self.postMessage(resp);
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  messageQueue = messageQueue.then(() => handleMessage(event));
};

self.onmessageerror = () => {
  const resp: WorkerResponse = {
    requestId: "unknown",
    generation: runtimeStatus.generation,
    operation: "getRuntimeStatus",
    ok: false,
    error: {
      code: "WORKER_MESSAGE_ERROR",
      message: "Failed to deserialize message inside Dedicated Intelligence Worker.",
      statusCode: 400,
    },
  };
  self.postMessage(resp);
};
