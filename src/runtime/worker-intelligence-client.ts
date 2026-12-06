import type { CompatibilityAnalysisResponse } from "../application/compatibility-analysis-service.js";
import type { OwnershipAnalysisResponse } from "../application/ownership-analysis-service.js";
import type { CapturePreviewResponse } from "../application/product-capture-service.js";
import type { ProductComparisonResponse } from "../application/product-comparison-service.js";
import type {
  AnalyzeProductRequest,
  CompareProductsRequest,
  CompatibilityRequest,
  ProductCaptureCandidateRequest,
} from "../contracts/schemas.js";
import type { AdvisorResponse } from "../domain/advisor/types.js";
import type {
  GraphProjection,
  GraphViewMode,
  ProductNode,
  ProductWithOfferSummary,
  SetupOptionsData,
  UserSetupDetail,
} from "../graph/types/graph.js";
import type {
  AdvisorAskRequest,
  AdvisorCapabilitiesResponse,
  AdvisorExplainRequest,
  GetProductDetailResult,
  GetProductGraphInput,
  GetSetupOptionsInput,
  InitializeRuntimeOptions,
  IntelligenceClient,
  IntelligenceError,
  ListProductsInput,
  RuntimeStatus,
} from "./intelligence-client.js";
import type {
  WorkerOperation,
  WorkerOperationMap,
  WorkerRequest,
  WorkerResponse,
  WorkerResultMap,
} from "./worker-protocol.js";

export class IntelligenceClientError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly isWasmTrap: boolean;
  readonly details?: Array<{ path?: string; message: string }>;

  constructor(err: IntelligenceError) {
    super(err.message);
    this.name = "IntelligenceClientError";
    this.code = err.code;
    this.statusCode = err.statusCode ?? 500;
    this.isWasmTrap = Boolean(err.isWasmTrap);
    this.details = err.details;
  }
}

export interface WorkerIntelligenceClientOptions {
  createWorker?: () => Worker;
  initTimeoutMs?: number;
  requestTimeoutMs?: number;
  maxPendingRequests?: number;
}

const DEFAULT_INIT_TIMEOUT_MS = 45_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_PENDING_REQUESTS = 64;

/**
 * Browser-side typed client managing a single Dedicated Module Worker.
 * - Race-safe single `initialize()` per active session generation (React StrictMode safe).
 * - Authoritative client/worker session generation rejects stale responses.
 * - Fatal worker crashes, message serialization failures, WASM traps, and init timeouts
 *   invalidate and terminate the worker via `terminateAndReset()` so callers can retry.
 * - Ordinary application/validation/Cypher errors reject only the calling promise.
 * - Bounded pending request queue with explicit timeout rejection (JS timeouts reject
 *   the caller promise rather than cancelling synchronous WASM execution).
 */
export class WorkerIntelligenceClient implements IntelligenceClient {
  private worker: Worker | null = null;
  private generation = 0;
  private nextRequestId = 1;
  private initPromise: Promise<RuntimeStatus> | null = null;
  private disposePromise: Promise<void> | null = null;
  private readonly createWorkerFn: () => Worker;
  private readonly initTimeoutMs: number;
  private readonly requestTimeoutMs: number;
  private readonly maxPendingRequests: number;
  private readonly fatalListeners = new Set<
    (error: IntelligenceClientError) => void
  >();

  private readonly pending = new Map<
    string,
    {
      generation: number;
      operation: WorkerOperation;
      timer: ReturnType<typeof setTimeout>;
      resolve: (data: unknown) => void;
      reject: (err: Error) => void;
    }
  >();

  constructor(options: WorkerIntelligenceClientOptions = {}) {
    this.createWorkerFn =
      options.createWorker ??
      (() =>
        new Worker(new URL("./intelligence.worker.ts", import.meta.url), {
          type: "module",
        }));
    this.initTimeoutMs = options.initTimeoutMs ?? DEFAULT_INIT_TIMEOUT_MS;
    this.requestTimeoutMs =
      options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.maxPendingRequests =
      options.maxPendingRequests ?? DEFAULT_MAX_PENDING_REQUESTS;
  }

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.generation += 1;
      const gen = this.generation;
      const w = this.createWorkerFn();

      w.onmessage = (event: MessageEvent<WorkerResponse>) => {
        if (gen !== this.generation) return;
        const resp = event.data;
        if (
          !resp ||
          typeof resp !== "object" ||
          typeof resp.requestId !== "string"
        ) {
          return;
        }
        const entry = this.pending.get(resp.requestId);
        if (!entry) return;

        this.pending.delete(resp.requestId);
        clearTimeout(entry.timer);

        // Generation-aware stale-response rejection
        if (
          resp.generation !== this.generation ||
          entry.generation !== this.generation
        ) {
          entry.reject(
            new IntelligenceClientError({
              code: "STALE_GENERATION",
              message: "Discarded stale response from an older worker generation.",
              statusCode: 409,
            })
          );
          return;
        }

        // Operation correlation validation
        if (resp.operation !== entry.operation) {
          entry.reject(
            new IntelligenceClientError({
              code: "INVALID_WORKER_RESPONSE",
              message: `Worker response operation '${String(resp.operation)}' did not match '${entry.operation}'.`,
              statusCode: 500,
            })
          );
          return;
        }

        if (resp.ok === true) {
          entry.resolve(resp.data);
          return;
        }

        if (
          resp.ok === false &&
          resp.error &&
          typeof resp.error === "object" &&
          typeof resp.error.code === "string" &&
          typeof resp.error.message === "string"
        ) {
          const clientErr = new IntelligenceClientError(resp.error);
          if (clientErr.isWasmTrap) {
            // Fatal WASM trap invalidates the worker runtime after rejecting the caller
            this.handleFatalWorkerFailure(
              new IntelligenceClientError({
                code: "WASM_TRAP",
                message: clientErr.message,
                statusCode: 500,
                isWasmTrap: true,
              }),
              gen
            );
          }
          entry.reject(clientErr);
          return;
        }

        entry.reject(
          new IntelligenceClientError({
            code: "INVALID_WORKER_RESPONSE",
            message: "Worker returned a malformed response envelope.",
            statusCode: 500,
          })
        );
      };

      w.onerror = (event: ErrorEvent) => {
        if (gen !== this.generation) return;
        this.handleFatalWorkerFailure(
          new IntelligenceClientError({
            code: "WORKER_CRASHED",
            message: event.message || "Dedicated intelligence worker failed.",
            statusCode: 500,
          }),
          gen
        );
      };

      w.onmessageerror = () => {
        if (gen !== this.generation) return;
        this.handleFatalWorkerFailure(
          new IntelligenceClientError({
            code: "WORKER_MESSAGE_ERROR",
            message: "Failed to deserialize message from Dedicated Intelligence Worker.",
            statusCode: 500,
          }),
          gen
        );
      };

      this.worker = w;
    }
    return this.worker;
  }

  subscribeFatalFailure(
    listener: (error: IntelligenceClientError) => void
  ): () => void {
    this.fatalListeners.add(listener);
    return () => {
      this.fatalListeners.delete(listener);
    };
  }

  private handleFatalWorkerFailure(
    error: IntelligenceClientError,
    affectedGeneration?: number
  ): void {
    if (
      affectedGeneration !== undefined &&
      affectedGeneration !== this.generation
    ) {
      return;
    }
    this.terminateAndReset(error);
    for (const listener of this.fatalListeners) {
      try {
        listener(error);
      } catch {
        // Ignore listener errors during fatal notification
      }
    }
  }

  private rejectAllPending(err: Error): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  private send<K extends WorkerOperation>(
    operation: K,
    payload: WorkerOperationMap[K],
    timeoutMsOverride?: number
  ): Promise<WorkerResultMap[K]> {
    if (this.pending.size >= this.maxPendingRequests) {
      return Promise.reject(
        new IntelligenceClientError({
          code: "QUEUE_OVERFLOW",
          message: `Pending request limit (${this.maxPendingRequests}) exceeded.`,
          statusCode: 429,
        })
      );
    }

    if (
      operation !== "initialize" &&
      operation !== "getRuntimeStatus" &&
      operation !== "dispose" &&
      !this.worker
    ) {
      return Promise.reject(
        new IntelligenceClientError({
          code: "RUNTIME_NOT_READY",
          message: "Intelligence worker has not been initialized.",
          statusCode: 503,
        })
      );
    }

    const worker = this.ensureWorker();
    const requestId = `byb-w2-${this.nextRequestId++}`;
    const currentGen = this.generation;
    const timeoutMs = timeoutMsOverride ?? this.requestTimeoutMs;

    const req: WorkerRequest<K> = {
      requestId,
      generation: currentGen,
      operation,
      payload,
    };

    return new Promise<WorkerResultMap[K]>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(requestId)) {
          this.pending.delete(requestId);
          const timeoutError = new IntelligenceClientError({
            code: "REQUEST_TIMEOUT",
            message: `Worker operation '${operation}' timed out after ${timeoutMs}ms.`,
            statusCode: 504,
          });
          // Any unresponsive timeout invalidates & terminates the wedged worker
          this.handleFatalWorkerFailure(timeoutError, currentGen);
          reject(timeoutError);
        }
      }, timeoutMs);

      this.pending.set(requestId, {
        generation: currentGen,
        operation,
        timer,
        resolve: (data) => resolve(data as WorkerResultMap[K]),
        reject,
      });

      try {
        worker.postMessage(req);
      } catch (err) {
        this.pending.delete(requestId);
        clearTimeout(timer);
        reject(
          new IntelligenceClientError({
            code: "POST_MESSAGE_FAILED",
            message:
              err instanceof Error
                ? `Failed to dispatch worker message: ${err.message}`
                : "Failed to dispatch worker message.",
            statusCode: 500,
          })
        );
      }
    });
  }

  async initialize(
    options?: InitializeRuntimeOptions
  ): Promise<RuntimeStatus> {
    if (this.disposePromise) {
      await this.disposePromise;
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    const initGeneration = this.worker ? this.generation : this.generation + 1;
    const promise = this.send("initialize", options, this.initTimeoutMs)
      .then((status) => {
        if (this.generation !== initGeneration) {
          throw new IntelligenceClientError({
            code: "STALE_GENERATION",
            message: "Initialization completed for a superseded worker generation.",
            statusCode: 409,
          });
        }
        return status;
      })
      .catch((err) => {
        if (this.initPromise === promise) {
          this.initPromise = null;
        }
        throw err;
      });
    this.initPromise = promise;
    return promise;
  }

  getRuntimeStatus(): Promise<RuntimeStatus> {
    return this.send("getRuntimeStatus", undefined);
  }

  async dispose(): Promise<void> {
    if (this.disposePromise) {
      return this.disposePromise;
    }
    this.initPromise = null;
    if (!this.worker) return;

    const run = (async () => {
      try {
        await this.send("dispose", undefined, 5_000);
      } catch {
        // Ignore errors during disposal
      } finally {
        this.terminateAndReset();
        this.disposePromise = null;
      }
    })();
    this.disposePromise = run;
    return run;
  }

  /**
   * Forces immediate worker termination (rejecting all in-flight requests)
   * and increments generation so subsequent calls spawn a fresh worker.
   */
  terminateAndReset(reason?: IntelligenceClientError): void {
    this.initPromise = null;
    this.generation += 1;
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.rejectAllPending(
      reason ??
        new IntelligenceClientError({
          code: "WORKER_TERMINATED",
          message: "Dedicated intelligence worker was terminated.",
          statusCode: 503,
        })
    );
  }

  listProducts(input?: ListProductsInput): Promise<{
    products: ProductNode[] | ProductWithOfferSummary[];
  }> {
    return this.send("listProducts", input);
  }

  getProduct(productId: string): Promise<GetProductDetailResult> {
    return this.send("getProduct", { productId });
  }

  getProductGraph(input: GetProductGraphInput): Promise<
    GraphProjection & { productId: string; maxDepth: number; view: GraphViewMode }
  > {
    return this.send("getProductGraph", input);
  }

  getSetup(setupId: string): Promise<UserSetupDetail> {
    return this.send("getSetup", { setupId });
  }

  getSetupOptions(input?: GetSetupOptionsInput): Promise<SetupOptionsData> {
    return this.send("getSetupOptions", input);
  }

  analyzeOwnership(
    request: AnalyzeProductRequest
  ): Promise<OwnershipAnalysisResponse> {
    return this.send("analyzeOwnership", request);
  }

  compareProducts(
    request: CompareProductsRequest
  ): Promise<ProductComparisonResponse> {
    return this.send("compareProducts", request);
  }

  analyzeCompatibility(
    request: CompatibilityRequest
  ): Promise<CompatibilityAnalysisResponse> {
    return this.send("analyzeCompatibility", request);
  }

  resolveCapture(
    request: ProductCaptureCandidateRequest
  ): Promise<CapturePreviewResponse> {
    return this.send("resolveCapture", request);
  }

  getAdvisorCapabilities(): Promise<AdvisorCapabilitiesResponse> {
    return this.send("getAdvisorCapabilities", undefined);
  }

  explain(request: AdvisorExplainRequest): Promise<AdvisorResponse> {
    return this.send("explain", request);
  }

  ask(request: AdvisorAskRequest): Promise<AdvisorResponse> {
    return this.send("ask", request);
  }
}
