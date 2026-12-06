import type {
  DiagnosticOperation,
  DiagnosticRequest,
  DiagnosticResponse,
  InitializePayload,
  WorkerStatus,
} from "./protocol";

class WasmPocClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    string,
    {
      resolve: (resp: DiagnosticResponse) => void;
      reject: (err: Error) => void;
    }
  >();

  ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL("./worker.ts", import.meta.url), {
        type: "module",
      });
      this.worker.onmessage = (event: MessageEvent<DiagnosticResponse>) => {
        const resp = event.data;
        const entry = this.pending.get(resp.requestId);
        if (entry) {
          this.pending.delete(resp.requestId);
          entry.resolve(resp);
        }
      };
      this.worker.onerror = (event: ErrorEvent) => {
        const err = new Error(event.message || "Worker error");
        for (const [, entry] of this.pending) {
          entry.reject(err);
        }
        this.pending.clear();
      };
    }
    return this.worker;
  }

  terminateWorker(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      for (const [, entry] of this.pending) {
        entry.reject(new Error("Worker terminated"));
      }
      this.pending.clear();
    }
  }

  async call<T = unknown>(
    operation: DiagnosticOperation,
    payload?: unknown
  ): Promise<DiagnosticResponse<T>> {
    const worker = this.ensureWorker();
    const requestId = `req-${this.nextId++}`;
    const req: DiagnosticRequest = { requestId, operation, payload };
    return new Promise<DiagnosticResponse<T>>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: (resp) => resolve(resp as DiagnosticResponse<T>),
        reject,
      });
      worker.postMessage(req);
    });
  }
}

const client = new WasmPocClient();

declare global {
  interface Window {
    __BYB_WASM_POC__: {
      call: <T = unknown>(
        operation: DiagnosticOperation,
        payload?: unknown
      ) => Promise<DiagnosticResponse<T>>;
      terminateWorker: () => void;
      recreateWorker: () => void;
    };
  }
}

window.__BYB_WASM_POC__ = {
  call: (op, payload) => client.call(op, payload),
  terminateWorker: () => client.terminateWorker(),
  recreateWorker: () => {
    client.terminateWorker();
    client.ensureWorker();
  },
};

const statusBadge = document.getElementById("status-badge")!;
const statusOut = document.getElementById("status-output")!;
const diagOut = document.getElementById("diagnostic-output")!;

function renderStatus(s: WorkerStatus | null) {
  statusBadge.textContent = s?.initialized
    ? `READY (${s.backingMode}${s.fallbackUsed ? " fallback" : ""})`
    : "UNINITIALIZED";
  statusOut.textContent = JSON.stringify(s ?? {}, null, 2);
}

async function runAction(
  op: DiagnosticOperation,
  payload?: unknown
): Promise<void> {
  const resp = await client.call(op, payload);
  diagOut.textContent = JSON.stringify(resp, null, 2);
  const st = await client.call<WorkerStatus>("getStatus");
  if (st.ok && st.data) {
    renderStatus(st.data);
  }
}

document.getElementById("btn-init-memory")?.addEventListener("click", () => {
  void runAction("initialize", { mode: "memory" } satisfies InitializePayload);
});

document.getElementById("btn-init-opfs")?.addEventListener("click", () => {
  void runAction("initialize", {
    mode: "opfs",
    storeName: "byb_w0_poc",
    allowMemoryFallback: true,
  } satisfies InitializePayload);
});

document.getElementById("btn-run-fixtures")?.addEventListener("click", () => {
  void runAction("executeFixtures");
});

document.getElementById("btn-get-graph")?.addEventListener("click", () => {
  void runAction("getGraph", { productId: "prod-mattercam-outdoor" });
});

document.getElementById("btn-tx")?.addEventListener("click", () => {
  void runAction("runTransactionExperiments");
});

document.getElementById("btn-dispose")?.addEventListener("click", () => {
  void runAction("dispose");
});
