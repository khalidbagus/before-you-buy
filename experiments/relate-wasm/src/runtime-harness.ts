import {
  WorkerIntelligenceClient,
} from "../../../src/runtime/worker-intelligence-client";
import type { InitializeRuntimeOptions } from "../../../src/runtime/intelligence-client";

let client = new WorkerIntelligenceClient({
  createWorker: () =>
    new Worker(
      new URL("../../../src/runtime/intelligence.worker.ts", import.meta.url),
      { type: "module" }
    ),
});

declare global {
  interface Window {
    __BYB_W2_RUNTIME__: {
      getClient: () => WorkerIntelligenceClient;
      initialize: (options?: InitializeRuntimeOptions) => Promise<unknown>;
      recreateClient: () => WorkerIntelligenceClient;
    };
  }
}

window.__BYB_W2_RUNTIME__ = {
  getClient: () => client,
  initialize: (options) => client.initialize(options),
  recreateClient: () => {
    client.terminateAndReset();
    client = new WorkerIntelligenceClient({
      createWorker: () =>
        new Worker(
          new URL(
            "../../../src/runtime/intelligence.worker.ts",
            import.meta.url
          ),
          { type: "module" }
        ),
    });
    return client;
  },
};

const stateEl = document.getElementById("w2-state")!;
const outEl = document.getElementById("w2-output")!;

document.getElementById("btn-w2-init")?.addEventListener("click", async () => {
  const status = await client.initialize({ storageMode: "memory" });
  stateEl.textContent = status.state;
  outEl.textContent = JSON.stringify(status, null, 2);
});

document.getElementById("btn-w2-dispose")?.addEventListener("click", async () => {
  await client.dispose();
  stateEl.textContent = "DISPOSED";
  outEl.textContent = JSON.stringify({ disposed: true }, null, 2);
});
