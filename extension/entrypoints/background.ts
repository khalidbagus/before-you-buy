import { createCaptureOrchestrator } from "../src/capture/capture-orchestrator";
import {
  ACTIVE_ATTEMPT_STORAGE_KEY,
  SESSION_STORAGE_KEY,
} from "../src/state/session";

async function cleanupLegacyLocalCaptureKey(): Promise<void> {
  try {
    if (browser.storage?.local) {
      await browser.storage.local.remove([
        SESSION_STORAGE_KEY,
        ACTIVE_ATTEMPT_STORAGE_KEY,
      ]);
    }
  } catch {
    // Ignore if storage.local is unavailable
  }
}

export default defineBackground(() => {
  void cleanupLegacyLocalCaptureKey();

  const orchestrator = createCaptureOrchestrator({
    storageSession: browser.storage?.session,
    executeScript: async (params) => {
      const res = await browser.scripting.executeScript(
        params as Parameters<typeof browser.scripting.executeScript>[0]
      );
      return (res ?? []) as Array<{
        result?: unknown;
        frameId?: number;
        documentId?: string;
      }>;
    },
    openSidePanel: async (windowId: number) => {
      await browser.sidePanel.open({ windowId });
    },
  });

  browser.action.onClicked.addListener((tab) => {
    void orchestrator.onToolbarClick(tab);
  });

  browser.runtime.onMessage.addListener((rawMessage, sender) => {
    void orchestrator.onRuntimeMessage(rawMessage, {
      tabId: sender.tab?.id ?? null,
      windowId: sender.tab?.windowId ?? null,
      frameId: sender.frameId ?? null,
      documentId: (sender as { documentId?: string }).documentId ?? null,
      url: sender.url ?? sender.tab?.url ?? null,
    });
    return false;
  });

  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    void orchestrator.onTabUpdated(tabId, changeInfo);
  });

  browser.tabs.onActivated.addListener(({ tabId }) => {
    void orchestrator.onTabActivated(tabId);
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    void orchestrator.onTabRemoved(tabId);
  });
});
