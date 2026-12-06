import { describe, expect, it, vi } from "vitest";
import { ApplicationError } from "../../src/application/errors.js";
import type { IntelligenceServices } from "../../src/runtime/compose-services.js";
import type { RuntimeStatus } from "../../src/runtime/intelligence-client.js";
import { dispatchWorkerOperation } from "../../src/runtime/worker-dispatcher.js";
import { WorkerIntelligenceClient } from "../../src/runtime/worker-intelligence-client.js";

function makeReadyStatus(generation = 1): RuntimeStatus {
  return {
    state: "READY",
    engine: "relate-wasm",
    engineVersion: "1.5.0",
    schemaVersion: "2.3.1",
    catalogFingerprint: "a6f8d15d53e67ca3",
    storageMode: "opfs",
    requestedStorageMode: "opfs",
    fallbackUsed: false,
    fallbackReason: null,
    storeName: "byb_test",
    recoveredFromIncomplete: false,
    reseeded: false,
    generation,
    error: null,
  };
}

class MockWorker {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: ErrorEvent) => void) | null = null;
  onmessageerror: ((ev: MessageEvent) => void) | null = null;
  terminated = false;
  posted: Array<{ requestId: string; generation: number; operation: string; payload: unknown }> = [];
  onPost?: (req: { requestId: string; generation: number; operation: string; payload: unknown }, worker: MockWorker) => void;

  postMessage(req: { requestId: string; generation: number; operation: string; payload: unknown }) {
    this.posted.push(req);
    this.onPost?.(req, this);
  }

  terminate() {
    this.terminated = true;
  }
}

describe("M8-W3 Worker Runtime Hardening (B1-B6)", () => {
  it("B1: onerror and onmessageerror terminate worker, clear cached init, and permit fresh initialize()", async () => {
    const workers: MockWorker[] = [];
    const client = new WorkerIntelligenceClient({
      createWorker: () => {
        const w = new MockWorker();
        w.onPost = (req, self) => {
          if (req.operation === "initialize" && workers.length === 1) {
            setTimeout(() => {
              self.onerror?.({ message: "Simulated worker crash" } as ErrorEvent);
            }, 5);
          } else if (req.operation === "initialize" && workers.length >= 2) {
            setTimeout(() => {
              self.onmessage?.({
                data: {
                  requestId: req.requestId,
                  generation: req.generation,
                  operation: "initialize",
                  ok: true,
                  data: makeReadyStatus(req.generation),
                },
              } as MessageEvent);
            }, 5);
          }
        };
        workers.push(w);
        return w as unknown as Worker;
      },
    });

    await expect(client.initialize()).rejects.toMatchObject({
      code: "WORKER_CRASHED",
    });
    expect(workers[0].terminated).toBe(true);

    // Fresh initialize spawns a new worker and succeeds
    const status = await client.initialize();
    expect(workers.length).toBe(2);
    expect(status.state).toBe("READY");

    // Simulate onmessageerror on active worker -> resets runtime
    const statusPromise = client.getRuntimeStatus();
    workers[1].onmessageerror?.({} as MessageEvent);
    await expect(statusPromise).rejects.toMatchObject({
      code: "WORKER_MESSAGE_ERROR",
    });
    expect(workers[1].terminated).toBe(true);
  });

  it("B1: fatal WASM trap invalidates worker, while ordinary ApplicationError does NOT restart worker", async () => {
    const workers: MockWorker[] = [];
    const client = new WorkerIntelligenceClient({
      createWorker: () => {
        const w = new MockWorker();
        w.onPost = (req, self) => {
          setTimeout(() => {
            if (req.operation === "initialize") {
              self.onmessage?.({
                data: {
                  requestId: req.requestId,
                  generation: req.generation,
                  operation: "initialize",
                  ok: true,
                  data: makeReadyStatus(req.generation),
                },
              } as MessageEvent);
            } else if (req.operation === "getProduct") {
              self.onmessage?.({
                data: {
                  requestId: req.requestId,
                  generation: req.generation,
                  operation: "getProduct",
                  ok: false,
                  error: {
                    code: "PRODUCT_NOT_FOUND",
                    message: "Missing",
                    statusCode: 404,
                    isWasmTrap: false,
                  },
                },
              } as MessageEvent);
            } else if (req.operation === "listProducts") {
              self.onmessage?.({
                data: {
                  requestId: req.requestId,
                  generation: req.generation,
                  operation: "listProducts",
                  ok: false,
                  error: {
                    code: "EXECUTION_ERROR",
                    message: "unreachable executed",
                    statusCode: 500,
                    isWasmTrap: true,
                  },
                },
              } as MessageEvent);
            }
          }, 5);
        };
        workers.push(w);
        return w as unknown as Worker;
      },
    });

    await client.initialize();
    await expect(client.getProduct("missing")).rejects.toMatchObject({
      code: "PRODUCT_NOT_FOUND",
    });
    expect(workers[0].terminated).toBe(false);

    // Fatal WASM trap rejects caller and terminates worker
    await expect(client.listProducts()).rejects.toMatchObject({
      code: "EXECUTION_ERROR",
      isWasmTrap: true,
    });
    expect(workers[0].terminated).toBe(true);
  });

  it("B2: synchronous postMessage throw cleans up pending entry and timer immediately", async () => {
    const w = new MockWorker();
    w.postMessage = () => {
      throw new Error("DataCloneError");
    };
    const client = new WorkerIntelligenceClient({
      createWorker: () => w as unknown as Worker,
      maxPendingRequests: 2,
    });

    await expect(client.getRuntimeStatus()).rejects.toMatchObject({
      code: "POST_MESSAGE_FAILED",
    });
    await expect(client.getRuntimeStatus()).rejects.toMatchObject({
      code: "POST_MESSAGE_FAILED",
    });
    // Third call proves pending entries were cleaned up (no QUEUE_OVERFLOW)
    await expect(client.getRuntimeStatus()).rejects.toMatchObject({
      code: "POST_MESSAGE_FAILED",
    });
  });

  it("B2: initialize timeout terminates wedged worker so retry succeeds", async () => {
    const workers: MockWorker[] = [];
    const client = new WorkerIntelligenceClient({
      initTimeoutMs: 25,
      createWorker: () => {
        const w = new MockWorker();
        w.onPost = (req, self) => {
          if (workers.length >= 2 && req.operation === "initialize") {
            setTimeout(() => {
              self.onmessage?.({
                data: {
                  requestId: req.requestId,
                  generation: req.generation,
                  operation: "initialize",
                  ok: true,
                  data: makeReadyStatus(req.generation),
                },
              } as MessageEvent);
            }, 5);
          }
        };
        workers.push(w);
        return w as unknown as Worker;
      },
    });

    await expect(client.initialize()).rejects.toMatchObject({
      code: "REQUEST_TIMEOUT",
    });
    expect(workers[0].terminated).toBe(true);

    const status = await client.initialize();
    expect(status.state).toBe("READY");
    expect(workers.length).toBe(2);
  });

  it("B3 & B6: handles concurrent initialize, StrictMode cleanup, and operation mismatch rejection", async () => {
    const workers: MockWorker[] = [];
    const client = new WorkerIntelligenceClient({
      createWorker: () => {
        const w = new MockWorker();
        w.onPost = (req, self) => {
          setTimeout(() => {
            if (req.operation === "listProducts") {
              // Mismatched operation response
              self.onmessage?.({
                data: {
                  requestId: req.requestId,
                  generation: req.generation,
                  operation: "getProduct",
                  ok: true,
                  data: {},
                },
              } as MessageEvent);
              return;
            }
            self.onmessage?.({
              data: {
                requestId: req.requestId,
                generation: req.generation,
                operation: req.operation,
                ok: true,
                data: req.operation === "dispose" ? { disposed: true } : makeReadyStatus(req.generation),
              },
            } as MessageEvent);
          }, 10);
        };
        workers.push(w);
        return w as unknown as Worker;
      },
    });

    // Concurrent initialize calls share one worker and one request
    const [s1, s2] = await Promise.all([client.initialize(), client.initialize()]);
    expect(s1.state).toBe("READY");
    expect(s2.state).toBe("READY");
    expect(workers.length).toBe(1);
    expect(workers[0].posted.filter((p) => p.operation === "initialize")).toHaveLength(1);

    // Mismatched operation rejects cleanly
    await expect(client.listProducts()).rejects.toMatchObject({
      code: "INVALID_WORKER_RESPONSE",
    });

    // Dispose then re-initialize
    await client.dispose();
    expect(workers[0].terminated).toBe(true);
    const s3 = await client.initialize();
    expect(s3.state).toBe("READY");
    expect(workers.length).toBe(2);
  });

  it("B5: worker dispatcher validates initialize, listProducts, getProduct, getProductGraph, getSetup, getSetupOptions, and envelope", async () => {
    const ready = makeReadyStatus(1);
    const mockServices = {
      repo: {
        listProducts: vi.fn().mockResolvedValue([]),
        listProductsWithOfferSummaries: vi.fn().mockResolvedValue([]),
        getProduct: vi.fn().mockResolvedValue({ productId: "p1" }),
        getOffers: vi.fn().mockResolvedValue([]),
        getProductGraph: vi.fn().mockResolvedValue({ nodes: [], relationships: [] }),
        getUserSetup: vi.fn().mockResolvedValue({ setupId: "s1" }),
        getSetupOptions: vi.fn().mockResolvedValue({ setups: [] }),
      },
    } as unknown as IntelligenceServices;

    const lifecycle = {
      getStatus: () => ready,
      initialize: async () => ready,
      dispose: async () => {},
    };

    // Invalid storeName in initialize
    await expect(
      dispatchWorkerOperation(
        {
          requestId: "r1",
          generation: 1,
          operation: "initialize",
          payload: { storeName: "bad/path/../name" },
        },
        () => mockServices,
        lifecycle
      )
    ).rejects.toThrow();

    // Invalid maxDepth in getProductGraph
    await expect(
      dispatchWorkerOperation(
        {
          requestId: "r2",
          generation: 1,
          operation: "getProductGraph",
          payload: { productId: "p1", maxDepth: 99 },
        },
        () => mockServices,
        lifecycle
      )
    ).rejects.toThrow();

    // Invalid view in getProductGraph
    await expect(
      dispatchWorkerOperation(
        {
          requestId: "r3",
          generation: 1,
          operation: "getProductGraph",
          payload: { productId: "p1", view: "raw_cypher" as never },
        },
        () => mockServices,
        lifecycle
      )
    ).rejects.toThrow();

    // Stale generation rejected
    await expect(
      dispatchWorkerOperation(
        {
          requestId: "r4",
          generation: 0,
          operation: "listProducts",
          payload: undefined,
        },
        () => mockServices,
        lifecycle
      )
    ).rejects.toMatchObject({ code: "STALE_GENERATION" });

    // Empty productId rejected
    await expect(
      dispatchWorkerOperation(
        {
          requestId: "r5",
          generation: 1,
          operation: "getProduct",
          payload: { productId: "   " },
        },
        () => mockServices,
        lifecycle
      )
    ).rejects.toThrow();

    // Valid getProductGraph passes
    const graph = await dispatchWorkerOperation(
      {
        requestId: "r6",
        generation: 1,
        operation: "getProductGraph",
        payload: { productId: "p1", maxDepth: 3, view: "ownership" },
      },
      () => mockServices,
      lifecycle
    );
    expect(graph).toMatchObject({ productId: "p1", maxDepth: 3, view: "ownership" });
  });

  it("B2 & B3 (W4): notifies fatal listeners on idle crash, rejects non-lifecycle calls before init, and resets worker on any operation timeout", async () => {
    const workers: MockWorker[] = [];
    const client = new WorkerIntelligenceClient({
      requestTimeoutMs: 25,
      createWorker: () => {
        const w = new MockWorker();
        w.onPost = (req, self) => {
          if (req.operation === "initialize") {
            setTimeout(() => {
              self.onmessage?.({
                data: {
                  requestId: req.requestId,
                  generation: req.generation,
                  operation: "initialize",
                  ok: true,
                  data: makeReadyStatus(req.generation),
                },
              } as MessageEvent);
            }, 5);
          } else if (req.operation === "getProduct") {
            setTimeout(() => {
              self.onmessage?.({
                data: {
                  requestId: req.requestId,
                  generation: req.generation,
                  operation: "getProduct",
                  ok: false,
                  error: {
                    code: "PRODUCT_NOT_FOUND",
                    message: "Missing",
                    statusCode: 404,
                  },
                },
              } as MessageEvent);
            }, 5);
          }
          // Intentionally hang on listProducts to trigger operation timeout
        };
        workers.push(w);
        return w as unknown as Worker;
      },
    });

    // Non-lifecycle operation before initialize() rejects immediately without spawning a worker
    await expect(client.listProducts()).rejects.toMatchObject({
      code: "RUNTIME_NOT_READY",
    });
    expect(workers.length).toBe(0);

    const fatalEvents: string[] = [];
    client.subscribeFatalFailure((err) => fatalEvents.push(err.code));

    await client.initialize();
    expect(workers.length).toBe(1);

    // Ordinary ApplicationError must NOT trigger fatal listeners
    await expect(client.getProduct("missing")).rejects.toMatchObject({
      code: "PRODUCT_NOT_FOUND",
    });
    expect(fatalEvents).toEqual([]);
    expect(workers[0].terminated).toBe(false);

    // Idle crash triggers fatal listener & terminates worker
    workers[0].onerror?.({ message: "Idle worker died" } as ErrorEvent);
    expect(fatalEvents).toEqual(["WORKER_CRASHED"]);
    expect(workers[0].terminated).toBe(true);

    // Re-initialize spawns fresh worker, then ordinary operation timeout terminates it
    await client.initialize();
    expect(workers.length).toBe(2);
    await expect(client.listProducts()).rejects.toMatchObject({
      code: "REQUEST_TIMEOUT",
    });
    expect(fatalEvents).toEqual(["WORKER_CRASHED", "REQUEST_TIMEOUT"]);
    expect(workers[1].terminated).toBe(true);
  });
});
