import {
  beginCaptureAttempt,
  buildCapturingSession,
  handleExtractionMessage,
  invalidateOnNavigation,
  invalidateOnTabClosed,
  invalidateOnTabSwitch,
  type ExtractionSenderContext,
} from "./capture-router";
import { sanitizePageUrl } from "./extract-product";
import {
  ACTIVE_ATTEMPT_STORAGE_KEY,
  INITIAL_CAPTURE_SESSION,
  SESSION_STORAGE_KEY,
  validateCaptureAttemptRecord,
  validateCaptureSessionState,
  type CaptureAttemptRecord,
  type CaptureSessionState,
} from "../state/session";

export interface StorageSessionAdapter {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export interface ExecuteScriptResultItem {
  result?: unknown;
  frameId?: number;
  documentId?: string;
}

export interface ExecuteScriptParams {
  target: { tabId: number; frameIds?: number[] };
  files?: string[];
  func?: () => unknown;
}

export interface CaptureTabInfo {
  id?: number;
  windowId?: number;
  url?: string;
}

export interface CaptureOrchestratorDeps {
  storageSession: StorageSessionAdapter | undefined;
  executeScript: (params: ExecuteScriptParams) => Promise<ExecuteScriptResultItem[]>;
  openSidePanel: (windowId: number) => Promise<void>;
  now?: () => string;
}

export function createCaptureOrchestrator(deps: CaptureOrchestratorDeps) {
  const now = deps.now ?? (() => new Date().toISOString());
  let transitionQueue: Promise<void> = Promise.resolve();

  function enqueueTransition<T>(fn: () => Promise<T>): Promise<T> {
    const run = transitionQueue.then(fn, fn);
    transitionQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async function readState(): Promise<{
    activeAttempt: CaptureAttemptRecord | null;
    currentSession: CaptureSessionState;
  }> {
    if (!deps.storageSession) {
      return {
        activeAttempt: null,
        currentSession: INITIAL_CAPTURE_SESSION,
      };
    }
    const res = await deps.storageSession.get([
      ACTIVE_ATTEMPT_STORAGE_KEY,
      SESSION_STORAGE_KEY,
    ]);
    return {
      activeAttempt: validateCaptureAttemptRecord(
        res[ACTIVE_ATTEMPT_STORAGE_KEY]
      ),
      currentSession: validateCaptureSessionState(res[SESSION_STORAGE_KEY]),
    };
  }

  async function writeCoherentState(
    attempt: CaptureAttemptRecord | null,
    session: CaptureSessionState | null
  ): Promise<void> {
    if (!deps.storageSession) {
      throw new Error("Chrome session storage is unavailable.");
    }
    const items: Record<string, unknown> = {};
    if (attempt !== null) {
      items[ACTIVE_ATTEMPT_STORAGE_KEY] = attempt;
    }
    if (session !== null) {
      items[SESSION_STORAGE_KEY] = session;
    }
    if (Object.keys(items).length > 0) {
      await deps.storageSession.set(items);
    }
    if (attempt === null) {
      await deps.storageSession.remove(ACTIVE_ATTEMPT_STORAGE_KEY);
    }
  }

  async function onToolbarClick(tab: CaptureTabInfo): Promise<void> {
    const openPanelPromise =
      tab.windowId !== undefined
        ? deps.openSidePanel(tab.windowId).catch(() => undefined)
        : Promise.resolve();

    const rawUrl = tab.url ?? "";
    const cleanUrl = rawUrl ? sanitizePageUrl(rawUrl) : null;

    if (!tab.id || !cleanUrl) {
      await enqueueTransition(async () => {
        await writeCoherentState(null, {
          status: "restricted",
          captureId: null,
          tabId: tab.id ?? null,
          pageUrl: rawUrl || null,
          extraction: null,
          errorMessage:
            "BeforeYouBuy cannot capture restricted browser pages or non-HTTP(S) URLs. Open a supported product page and click the BeforeYouBuy toolbar icon.",
          updatedAt: now(),
        });
      });
      await openPanelPromise;
      return;
    }

    const tabId = tab.id;
    const windowId = tab.windowId ?? null;
    const attempt = beginCaptureAttempt({
      tabId,
      windowId,
      pageUrl: cleanUrl,
      now: now(),
    });

    await enqueueTransition(async () => {
      await writeCoherentState(attempt, buildCapturingSession(attempt, now()));
    });

    try {
      await openPanelPromise;
      await deps.executeScript({
        target: { tabId, frameIds: [0] },
        files: ["/extract.js"],
      });
      const injectionResults = await deps.executeScript({
        target: { tabId, frameIds: [0] },
        func: () => {
          const g = globalThis as unknown as {
            __BYB_EXTRACT_PRODUCT__?: () => unknown;
          };
          return typeof g.__BYB_EXTRACT_PRODUCT__ === "function"
            ? g.__BYB_EXTRACT_PRODUCT__()
            : null;
        },
      });

      const first = injectionResults?.[0];
      if (!first || first.result === null || first.result === undefined) {
        throw new Error("Extractor returned no outcome.");
      }

      await enqueueTransition(async () => {
        const { activeAttempt } = await readState();
        const res = handleExtractionMessage({
          rawMessage: {
            type: "BYB_EXTRACTION_RESULT",
            captureId: attempt.captureId,
            payload: first.result,
          },
          sender: {
            tabId,
            windowId,
            frameId: first.frameId ?? 0,
            documentId: first.documentId ?? null,
            url: cleanUrl,
          },
          activeAttempt,
          now: now(),
        });
        if (res.accepted && res.nextSession) {
          await writeCoherentState(res.nextAttempt, res.nextSession);
        }
      });
    } catch {
      await enqueueTransition(async () => {
        const { activeAttempt } = await readState();
        if (
          !activeAttempt ||
          !activeAttempt.valid ||
          activeAttempt.captureId !== attempt.captureId
        ) {
          return;
        }
        await writeCoherentState(null, {
          status: "restricted",
          captureId: null,
          tabId,
          pageUrl: cleanUrl,
          extraction: null,
          errorMessage:
            "Browser access to this page was denied or revoked. Navigate to a regular HTTP(S) page and click the BeforeYouBuy toolbar icon again.",
          updatedAt: now(),
        });
      });
    }
  }

  async function onRuntimeMessage(
    rawMessage: unknown,
    sender: ExtractionSenderContext
  ): Promise<{ accepted: boolean; reason?: string }> {
    return enqueueTransition(async () => {
      const { activeAttempt } = await readState();
      const res = handleExtractionMessage({
        rawMessage,
        sender,
        activeAttempt,
        now: now(),
      });
      if (res.accepted && res.nextSession) {
        await writeCoherentState(res.nextAttempt, res.nextSession);
      }
      return { accepted: res.accepted, reason: res.reason };
    });
  }

  async function onTabUpdated(
    tabId: number,
    changeInfo: { url?: string; status?: string }
  ): Promise<void> {
    if (!changeInfo.url && changeInfo.status !== "loading") return;
    await enqueueTransition(async () => {
      const { activeAttempt, currentSession } = await readState();
      const res = invalidateOnNavigation({
        tabId,
        newUrl: changeInfo.url,
        activeAttempt,
        currentSession,
        now: now(),
      });
      const attemptChanged = res.nextAttempt !== activeAttempt;
      if (attemptChanged || res.nextSession) {
        await writeCoherentState(res.nextAttempt, res.nextSession);
      }
    });
  }

  async function onTabActivated(activeTabId: number): Promise<void> {
    await enqueueTransition(async () => {
      const { activeAttempt, currentSession } = await readState();
      const res = invalidateOnTabSwitch({
        activeTabId,
        activeAttempt,
        currentSession,
        now: now(),
      });
      const attemptChanged = res.nextAttempt !== activeAttempt;
      if (attemptChanged || res.nextSession) {
        await writeCoherentState(res.nextAttempt, res.nextSession);
      }
    });
  }

  async function onTabRemoved(closedTabId: number): Promise<void> {
    await enqueueTransition(async () => {
      const { activeAttempt, currentSession } = await readState();
      const res = invalidateOnTabClosed({
        closedTabId,
        activeAttempt,
        currentSession,
        now: now(),
      });
      const attemptChanged = res.nextAttempt !== activeAttempt;
      if (attemptChanged || res.nextSession) {
        await writeCoherentState(res.nextAttempt, res.nextSession);
      }
    });
  }

  return {
    onToolbarClick,
    onRuntimeMessage,
    onTabUpdated,
    onTabActivated,
    onTabRemoved,
  };
}
