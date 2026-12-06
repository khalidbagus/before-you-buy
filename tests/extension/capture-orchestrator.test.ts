import { describe, expect, it } from "vitest";
import {
  createCaptureOrchestrator,
  type ExecuteScriptParams,
  type ExecuteScriptResultItem,
  type StorageSessionAdapter,
} from "../../extension/src/capture/capture-orchestrator";
import type { PageExtractionOutcome } from "../../extension/src/capture/extract-product";
import {
  ACTIVE_ATTEMPT_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  type CaptureAttemptRecord,
  type CaptureSessionState,
} from "../../extension/src/state/session";

function makeOutcome(pageUrl: string, name: string, amountMinor: number): PageExtractionOutcome {
  return {
    status: "ok",
    pageUrl,
    candidate: {
      pageUrl,
      capturedAt: "2026-12-06T12:00:00.000Z",
      extractionMethod: "json_ld",
      product: {
        name,
        brand: "CloudCam",
        manufacturer: "CloudCam",
        model: "CC-LITE-2",
        mpn: "CC-LITE-2",
        gtin: null,
        sku: "CC-LITE-2",
        variant: null,
      },
      offer: {
        amountMinor,
        currency: "USD",
        rawPriceText: `$${(amountMinor / 100).toFixed(2)}`,
        availability: "InStock",
        sellerName: "Example Store",
        offerUrl: `${pageUrl}?token=secret123`,
      },
      fieldSources: { name: "json_ld", price: "json_ld" },
      userEditedFields: [],
      warnings: [],
    },
    variantOptions: [],
    offerOptions: [],
    warnings: [],
  };
}

function createMemoryStorageSession() {
  const store = new Map<string, unknown>();
  let setCalls = 0;
  let removeCalls = 0;
  let failNextSet = false;
  let getHook: ((keys: string | string[]) => Promise<void> | void) | null = null;

  const adapter: StorageSessionAdapter = {
    async get(keys) {
      if (getHook) {
        await getHook(keys);
      }
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (store.has(k)) out[k] = store.get(k);
      }
      return out;
    },
    async set(items) {
      setCalls += 1;
      if (failNextSet) {
        failNextSet = false;
        throw new Error("Simulated session storage write failure");
      }
      for (const [k, v] of Object.entries(items)) {
        store.set(k, v);
      }
    },
    async remove(keys) {
      removeCalls += 1;
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) store.delete(k);
    },
  };

  return {
    adapter,
    store,
    getSetCalls: () => setCalls,
    getRemoveCalls: () => removeCalls,
    setFailNextSet: (val: boolean) => {
      failNextSet = val;
    },
    setGetHook: (hook: ((keys: string | string[]) => Promise<void> | void) | null) => {
      getHook = hook;
    },
  };
}

function deferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("M8-W6 Background Capture Orchestrator Race & Validation", () => {
  it("1. Serializes interleaved transitions: A reads -> B becomes active -> A resumes -> A cannot overwrite B", async () => {
    const mem = createMemoryStorageSession();
    const readGateA = deferred<void>();
    let firstGetPaused = false;
    mem.setGetHook(async () => {
      if (!firstGetPaused) {
        firstGetPaused = true;
        await readGateA.promise;
      }
    });

    const orch = createCaptureOrchestrator({
      storageSession: mem.adapter,
      executeScript: async () => [{ result: makeOutcome("https://shop.example.com/b", "Prod B", 9900), frameId: 0 }],
      openSidePanel: async () => undefined,
      now: () => "2026-12-06T12:00:00.000Z",
    });

    // Seed attempt A in storage
    await mem.adapter.set({
      [ACTIVE_ATTEMPT_STORAGE_KEY]: {
        captureId: "attempt-a-12345678",
        tabId: 10,
        windowId: 1,
        pageUrl: "https://shop.example.com/a",
        startedAt: "2026-12-06T11:59:55.000Z",
        valid: true,
      } satisfies CaptureAttemptRecord,
    });

    // A starts handling a message and pauses on storage.get
    const pA = orch.onRuntimeMessage(
      {
        type: "BYB_EXTRACTION_RESULT",
        captureId: "attempt-a-12345678",
        payload: makeOutcome("https://shop.example.com/a", "Prod A", 5500),
      },
      { tabId: 10, windowId: 1, frameId: 0, url: "https://shop.example.com/a" }
    );

    // B is queued behind A via serialized transitions; release A's read AFTER B is queued
    const pB = orch.onToolbarClick({
      id: 10,
      windowId: 1,
      url: "https://shop.example.com/b",
    });

    readGateA.resolve();
    await Promise.all([pA, pB]);

    const finalSession = mem.store.get(SESSION_STORAGE_KEY) as CaptureSessionState;
    expect(finalSession.status).toBe("captured");
    expect(finalSession.extraction?.candidate?.product.name).toBe("Prod B");
    expect(finalSession.extraction?.candidate?.offer.offerUrl).toBe("https://shop.example.com/b");
  });

  it("2. Overlapping same-tab invocations: older extraction A and older injection failure A cannot overwrite newer B", async () => {
    const mem = createMemoryStorageSession();
    const scriptGateA = deferred<ExecuteScriptResultItem[]>();
    let callCount = 0;

    const orch = createCaptureOrchestrator({
      storageSession: mem.adapter,
      executeScript: async (params: ExecuteScriptParams) => {
        if (params.files) return [];
        callCount += 1;
        if (callCount === 1) {
          return scriptGateA.promise;
        }
        return [
          {
            result: makeOutcome("https://shop.example.com/b", "CloudCam Lite B", 7500),
            frameId: 0,
            documentId: "doc-b",
          },
        ];
      },
      openSidePanel: async () => undefined,
      now: () => "2026-12-06T12:00:00.000Z",
    });

    const pA = orch.onToolbarClick({ id: 21, windowId: 1, url: "https://shop.example.com/a" });
    const pB = orch.onToolbarClick({ id: 21, windowId: 1, url: "https://shop.example.com/b" });

    await pB;
    // Now A fails late with an injection/extraction error
    scriptGateA.reject(new Error("Late injection failure on A"));
    await pA;

    const finalSession = mem.store.get(SESSION_STORAGE_KEY) as CaptureSessionState;
    expect(finalSession.status).toBe("captured");
    expect(finalSession.extraction?.candidate?.product.name).toBe("CloudCam Lite B");
  });

  it("3. Navigation and same-URL reload (status=loading) between injection and result invalidate attempt A", async () => {
    const mem = createMemoryStorageSession();
    const scriptGate = deferred<ExecuteScriptResultItem[]>();

    const orch = createCaptureOrchestrator({
      storageSession: mem.adapter,
      executeScript: async (params) => {
        if (params.files) return [];
        return scriptGate.promise;
      },
      openSidePanel: async () => undefined,
      now: () => "2026-12-06T12:00:00.000Z",
    });

    const pClick = orch.onToolbarClick({
      id: 33,
      windowId: 1,
      url: "https://shop.example.com/item",
    });

    // Same-URL reload occurs before extraction finishes
    await orch.onTabUpdated(33, { status: "loading" });

    scriptGate.resolve([
      {
        result: makeOutcome("https://shop.example.com/item", "Stale Reload Item", 7500),
        frameId: 0,
      },
    ]);
    await pClick;

    const finalSession = mem.store.get(SESSION_STORAGE_KEY) as CaptureSessionState;
    expect(finalSession.status).toBe("stale_navigation");
    expect(finalSession.extraction).toBeNull();
  });

  it("4. Rejected stale/non-main-frame/url-mismatch/expired messages cause zero destructive storage writes", async () => {
    const mem = createMemoryStorageSession();
    await mem.adapter.set({
      [ACTIVE_ATTEMPT_STORAGE_KEY]: {
        captureId: "valid-attempt-1234",
        tabId: 44,
        windowId: 2,
        pageUrl: "https://shop.example.com/item",
        startedAt: "2026-12-06T12:00:00.000Z",
        valid: true,
      } satisfies CaptureAttemptRecord,
      [SESSION_STORAGE_KEY]: {
        status: "capturing",
        captureId: "valid-attempt-1234",
        tabId: 44,
        pageUrl: "https://shop.example.com/item",
        extraction: null,
        errorMessage: null,
        updatedAt: "2026-12-06T12:00:00.000Z",
      } satisfies CaptureSessionState,
    });

    const initialSets = mem.getSetCalls();
    const orch = createCaptureOrchestrator({
      storageSession: mem.adapter,
      executeScript: async () => [],
      openSidePanel: async () => undefined,
      now: () => "2026-12-06T12:00:10.000Z",
    });

    // Non-main-frame sender
    const rFrame = await orch.onRuntimeMessage(
      {
        type: "BYB_EXTRACTION_RESULT",
        captureId: "valid-attempt-1234",
        payload: makeOutcome("https://shop.example.com/item", "Iframe Spoof", 100),
      },
      { tabId: 44, windowId: 2, frameId: 1, url: "https://shop.example.com/item" }
    );
    expect(rFrame).toEqual({ accepted: false, reason: "SENDER_FRAME_MISMATCH" });

    // Trusted sender URL mismatch
    const rUrl = await orch.onRuntimeMessage(
      {
        type: "BYB_EXTRACTION_RESULT",
        captureId: "valid-attempt-1234",
        payload: makeOutcome("https://shop.example.com/item", "Spoofed Payload", 100),
      },
      { tabId: 44, windowId: 2, frameId: 0, url: "https://evil.example.com/other" }
    );
    expect(rUrl).toEqual({ accepted: false, reason: "SENDER_URL_MISMATCH" });

    // Stale captureId
    const rStale = await orch.onRuntimeMessage(
      {
        type: "BYB_EXTRACTION_ERROR",
        captureId: "old-attempt-9999",
        errorMessage: "Old error",
      },
      { tabId: 44, windowId: 2, frameId: 0, url: "https://shop.example.com/item" }
    );
    expect(rStale).toEqual({ accepted: false, reason: "SUPERSEDED_CAPTURE_ERROR" });

    // Zero writes occurred from all 3 rejections
    expect(mem.getSetCalls()).toBe(initialSets);
    expect(mem.getRemoveCalls()).toBe(0);

    // Expired attempt check (> 60s)
    const orchExpired = createCaptureOrchestrator({
      storageSession: mem.adapter,
      executeScript: async () => [],
      openSidePanel: async () => undefined,
      now: () => "2026-12-06T12:01:30.000Z",
    });
    const rExpired = await orchExpired.onRuntimeMessage(
      {
        type: "BYB_EXTRACTION_RESULT",
        captureId: "valid-attempt-1234",
        payload: makeOutcome("https://shop.example.com/item", "Expired", 100),
      },
      { tabId: 44, windowId: 2, frameId: 0, url: "https://shop.example.com/item" }
    );
    expect(rExpired).toEqual({ accepted: false, reason: "CAPTURE_ATTEMPT_EXPIRED" });
    expect(mem.getSetCalls()).toBe(initialSets);
  });

  it("5. Recovers cleanly from a transient storage write failure without blocking later captures", async () => {
    const mem = createMemoryStorageSession();
    mem.setFailNextSet(true);

    const orch = createCaptureOrchestrator({
      storageSession: mem.adapter,
      executeScript: async (params) =>
        params.files
          ? []
          : [{ result: makeOutcome("https://shop.example.com/ok", "Recovered Cam", 7500), frameId: 0 }],
      openSidePanel: async () => undefined,
      now: () => "2026-12-06T12:00:00.000Z",
    });

    await expect(
      orch.onToolbarClick({ id: 55, windowId: 1, url: "https://shop.example.com/fail" })
    ).rejects.toThrow("Simulated session storage write failure");

    // Subsequent transition still succeeds
    await orch.onToolbarClick({ id: 55, windowId: 1, url: "https://shop.example.com/ok" });
    const finalSession = mem.store.get(SESSION_STORAGE_KEY) as CaptureSessionState;
    expect(finalSession.status).toBe("captured");
    expect(finalSession.extraction?.candidate?.product.name).toBe("Recovered Cam");
  });
});
