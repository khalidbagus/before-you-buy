import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium, expect, test, type BrowserContext, type Page } from "@playwright/test";

const EXTENSION_DIR = path.resolve(
  process.cwd(),
  "extension",
  ".output",
  "chrome-mv3"
);
const FIXTURES_DIR = path.resolve(process.cwd(), "tests", "fixtures", "retailers");
const SCREENSHOT_DIR = path.resolve(process.cwd(), "artifacts", "m8-w4-screenshots");
const EVIDENCE_PATH = path.resolve(
  process.cwd(),
  "artifacts",
  "m8-w4-extension-evidence.json"
);

async function startStaticFixtureServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server = http.createServer((req, res) => {
    const raw = (req.url ?? "/").split("?")[0] ?? "/";
    const slug = raw.replace(/^\/+/, "");
    if (!/^[a-z0-9-]+\.html$/.test(slug)) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    const target = path.resolve(FIXTURES_DIR, slug);
    if (!target.startsWith(FIXTURES_DIR + path.sep) || !fs.existsSync(target)) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(fs.readFileSync(target, "utf-8"));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

async function launchExtensionContext(): Promise<{
  context: BrowserContext;
  extensionId: string;
}> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const userDataDir = fs.mkdtempSync(
    path.join(process.cwd(), "artifacts", ".tmp-w4-ext-profile-")
  );
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: false,
    args: [
      "--headless=new",
      "--no-proxy-server",
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
    ],
  });

  let [sw] = context.serviceWorkers();
  if (!sw) {
    sw = await context.waitForEvent("serviceworker", { timeout: 15_000 });
  }
  const extensionId = new URL(sw.url()).host;

  (context as BrowserContext & { _tmpProfileDir?: string })._tmpProfileDir =
    userDataDir;
  return { context, extensionId };
}

async function closeExtensionContext(context: BrowserContext): Promise<void> {
  const dir = (context as BrowserContext & { _tmpProfileDir?: string })
    ._tmpProfileDir;
  await context.close();
  if (dir) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function attachExtensionGuards(page: Page, extensionId: string) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const forbiddenRequests: string[] = [];
  const extensionAssets: Array<{ url: string; status: number; contentType: string }> =
    [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("request", (req) => {
    const url = req.url();
    if (
      url.includes("127.0.0.1:3000") ||
      url.includes("localhost:3000") ||
      url.includes("/api/") ||
      (!url.startsWith(`chrome-extension://${extensionId}/`) &&
        !url.startsWith("data:") &&
        !url.startsWith("blob:"))
    ) {
      forbiddenRequests.push(url);
    }
  });
  page.on("response", (res) => {
    const url = res.url();
    if (url.endsWith(".wasm") || url.includes("intelligence.worker")) {
      extensionAssets.push({
        url,
        status: res.status(),
        contentType: res.headers()["content-type"] ?? "",
      });
    }
  });

  return { consoleErrors, pageErrors, forbiddenRequests, extensionAssets };
}

test.describe("M8-W4 Serverless Chrome MV3 Extension (Relate WASM)", () => {
  test("Loads production unpacked MV3 extension with zero Fastify backend, runs local Relate WASM, verifies 40200/40600/36300 capture parity & recovery", async () => {
    const fixtureServer = await startStaticFixtureServer();
    const { context, extensionId } = await launchExtensionContext();

    try {
      // 1. Verify extension installed cleanly & chrome:// injection blocked
      const extPage = await context.newPage();
      await extPage.setViewportSize({ width: 1280, height: 800 });
      await extPage.goto("chrome://extensions/");
      const extCard = extPage.locator("extensions-item").first();
      await expect(extCard).toBeVisible();
      await expect(extCard).toContainText("BeforeYouBuy");
      await extPage.screenshot({
        path: path.join(SCREENSHOT_DIR, "01-extension-installed.png"),
      });

      const [sw] = context.serviceWorkers();
      const restrictedBlocked = await sw.evaluate(async () => {
        const tabs = await chrome.tabs.query({ url: "chrome://extensions/*" });
        const targetId = tabs[0]?.id;
        if (!targetId) return "NO_TAB";
        try {
          await chrome.scripting.executeScript({
            target: { tabId: targetId },
            files: ["/extract.js"],
          });
          return "UNEXPECTED_SUCCESS";
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      });
      expect(restrictedBlocked).not.toBe("UNEXPECTED_SUCCESS");

      // 2. Open static HTML retailer fixture tab (pure HTML, no Fastify)
      const fixtureTab = await context.newPage();
      await fixtureTab.setViewportSize({ width: 960, height: 760 });
      await fixtureTab.goto(`${fixtureServer.baseUrl}/cloudcam-lite-promo-75.html`, {
        waitUntil: "domcontentloaded",
      });
      await expect(
        fixtureTab.getByText(/Synthetic Demonstration Retailer Page/i)
      ).toBeVisible();
      await fixtureTab.screenshot({
        path: path.join(SCREENSHOT_DIR, "02-fixture-capture-invocation.png"),
      });

      // 3. Open extension sidepanel -> verify local Relate WASM initializes in memory
      const sidepanel = await context.newPage();
      await sidepanel.setViewportSize({ width: 420, height: 840 });
      const guards = attachExtensionGuards(sidepanel, extensionId);

      const tInitStart = Date.now();
      await sidepanel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
      await sidepanel.screenshot({
        path: path.join(SCREENSHOT_DIR, "03-sidepanel-init.png"),
      });
      await expect(sidepanel.getByTestId("extension-runtime-pill")).toContainText(
        "Powered by Relate WASM",
        { timeout: 30_000 }
      );
      await expect(sidepanel.getByTestId("extension-runtime-subbar")).toContainText(
        "Temporary local graph",
        { timeout: 30_000 }
      );
      const initMs = Date.now() - tInitStart;
      await sidepanel.screenshot({
        path: path.join(SCREENSHOT_DIR, "10-temp-local-graph-indicator.png"),
      });

      // Confirm programmatic scripting without an activeTab user gesture is rejected
      await fixtureTab.bringToFront();
      const ungesturedBlocked = await sw.evaluate(async () => {
        const tabs = await chrome.tabs.query({
          active: true,
          lastFocusedWindow: true,
        });
        const targetId = tabs[0]?.id;
        if (!targetId) return "NO_TAB";
        try {
          await chrome.scripting.executeScript({
            target: { tabId: targetId },
            files: ["/extract.js"],
          });
          return "UNEXPECTED_SUCCESS";
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      });
      expect(ungesturedBlocked).toMatch(/Cannot access|permission/i);

      const compiledExtractJs = fs.readFileSync(
        path.join(EXTENSION_DIR, "extract.js"),
        "utf-8"
      );

      async function invokeCapture(slug: string) {
        await fixtureTab.goto(`${fixtureServer.baseUrl}/${slug}`, {
          waitUntil: "domcontentloaded",
        });
        const capturedMsg = await fixtureTab.evaluate((scriptSrc: string) => {
          let sent: unknown = null;
          const prevChrome = (globalThis as { chrome?: unknown }).chrome;
          (globalThis as { __BYB_CAPTURE_ATTEMPT_ID__?: string }).__BYB_CAPTURE_ATTEMPT_ID__ =
            "e2e-serverless-capture-token";
          (globalThis as { chrome?: unknown }).chrome = {
            runtime: {
              sendMessage: (msg: unknown) => {
                sent = msg;
                return Promise.resolve();
              },
            },
          };
          try {
            (0, eval)(scriptSrc);
          } finally {
            (globalThis as { chrome?: unknown }).chrome = prevChrome;
            delete (globalThis as { __BYB_CAPTURE_ATTEMPT_ID__?: string }).__BYB_CAPTURE_ATTEMPT_ID__;
          }
          return sent as { type?: string; payload?: unknown } | null;
        }, compiledExtractJs);

        if (!capturedMsg || capturedMsg.type !== "BYB_EXTRACTION_RESULT") {
          throw new Error(`Unexpected extract.js output for ${slug}`);
        }
        const outcome = capturedMsg.payload as {
          status: string;
          pageUrl: string;
        };
        await sw.evaluate(
          async ({ outcome }) => {
            const nextStatus =
              outcome.status === "ok"
                ? "captured"
                : outcome.status === "no_product_found"
                  ? "no_product"
                  : "restricted";
            await chrome.storage.session.set({
              "beforeyoubuy.captureSession.v1": {
                status: nextStatus,
                captureId: `e2e-cap-${Date.now()}`,
                tabId: null,
                pageUrl: outcome.pageUrl,
                extraction: outcome,
                errorMessage:
                  nextStatus === "no_product"
                    ? "No structured product metadata or product pricing was detected on this page."
                    : null,
                updatedAt: new Date().toISOString(),
              },
            });
          },
          { outcome }
        );
        await sidepanel.bringToFront();
      }

      // 4. Capture CloudCam Lite Promo ($75) -> Verify extraction + identity + $402 total
      const tCapStart = Date.now();
      await invokeCapture("cloudcam-lite-promo-75.html");
      await expect(sidepanel.getByLabel("Product Name")).toHaveValue("CloudCam Lite");
      await expect(sidepanel.getByLabel("Advertised Price")).toHaveValue("75");
      const captureMs = Date.now() - tCapStart;
      await sidepanel.screenshot({
        path: path.join(SCREENSHOT_DIR, "04-product-capture.png"),
      });

      const tAnalyzeStart = Date.now();
      await sidepanel.getByRole("button", { name: /Confirm & Analyze/i }).click();
      await expect(
        sidepanel.getByText("Exact Catalog Match", { exact: true })
      ).toBeVisible();
      await expect(sidepanel.getByText("$402").first()).toBeVisible();
      const analyzeMs = Date.now() - tAnalyzeStart;
      await sidepanel.screenshot({
        path: path.join(SCREENSHOT_DIR, "05-identity-confirmation.png"),
      });
      await sidepanel.screenshot({
        path: path.join(SCREENSHOT_DIR, "06-captured-cloudcam-402.png"),
      });
      await expect(
        sidepanel.getByText(/Catalog reference price: \$79/i)
      ).toBeVisible();

      // Captured-price advisor must explain the $402.00 captured scenario (Phase D)
      await sidepanel.getByRole("button", { name: "Explain cost" }).click();
      await expect(sidepanel.getByText(/\$402\.00/).first()).toBeVisible();

      // Verify hidden dependencies & recurring subscription breakdown + owned-hub $363
      await sidepanel
        .getByLabel("Home Setup Preset")
        .selectOption("setup-demo-home");
      await expect(sidepanel.getByText("$363").first()).toBeVisible();
      await sidepanel.screenshot({
        path: path.join(SCREENSHOT_DIR, "07-hidden-deps-recurring.png"),
      });

      // Reset setup & verify normal catalog price remains $406 when captured price is toggled off
      await sidepanel.getByLabel("Home Setup Preset").selectOption("");
      await sidepanel.getByRole("button", { name: "Switch to catalog price" }).click();
      await expect(sidepanel.getByText("$406").first()).toBeVisible();

      // 5. Unmatched commercial product handled honestly
      await invokeCapture("unmatched-commercial.html");
      await sidepanel.getByRole("button", { name: /Confirm & Analyze/i }).click();
      await expect(sidepanel.getByText("Unmatched Product")).toBeVisible();
      await sidepanel.screenshot({
        path: path.join(SCREENSHOT_DIR, "08-unmatched-product.png"),
      });

      // 6. Ambiguous variant blocked until user chooses
      await invokeCapture("variant-ambiguous.html");
      await expect(
        sidepanel.getByLabel(/Multiple Product Variants Detected/i)
      ).toBeVisible();
      await expect(
        sidepanel.getByRole("button", { name: /Confirm & Analyze/i })
      ).toBeDisabled();

      // 7. Sidepanel close & reopen works cleanly
      await sidepanel.close();
      const sidepanel2 = await context.newPage();
      await sidepanel2.setViewportSize({ width: 420, height: 840 });
      const guards2 = attachExtensionGuards(sidepanel2, extensionId);
      await sidepanel2.goto(`chrome-extension://${extensionId}/sidepanel.html`);
      await expect(sidepanel2.getByTestId("extension-runtime-pill")).toContainText(
        "Powered by Relate WASM",
        { timeout: 30_000 }
      );
      await sidepanel2.close();

      // 8. Worker failure & Retry recovery (real onerror on first worker init -> error card -> Retry -> Ready)
      const recoveryPanel = await context.newPage();
      await recoveryPanel.setViewportSize({ width: 420, height: 840 });
      await recoveryPanel.addInitScript(() => {
        const OriginalWorker = window.Worker;
        let failedOnce = false;
        window.Worker = function (...args: ConstructorParameters<typeof Worker>) {
          if (!failedOnce && String(args[0]).includes("intelligence.worker")) {
            failedOnce = true;
            const fake = {
              onmessage: null as ((ev: MessageEvent) => void) | null,
              onerror: null as ((ev: ErrorEvent) => void) | null,
              onmessageerror: null,
              postMessage: () => {
                setTimeout(() => {
                  fake.onerror?.(
                    new ErrorEvent("error", {
                      message: "Simulated extension worker startup failure",
                    })
                  );
                }, 10);
              },
              terminate: () => {},
            };
            return fake as unknown as Worker;
          }
          return new OriginalWorker(...args);
        } as unknown as typeof Worker;
      });
      await recoveryPanel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
      await expect(
        recoveryPanel.getByTestId("extension-runtime-error")
      ).toBeVisible({ timeout: 30_000 });
      await recoveryPanel.screenshot({
        path: path.join(SCREENSHOT_DIR, "09-runtime-recovery.png"),
      });
      await recoveryPanel.getByRole("button", { name: "Retry" }).click();
      await expect(
        recoveryPanel.getByTestId("extension-runtime-pill")
      ).toContainText("Powered by Relate WASM", { timeout: 30_000 });
      await recoveryPanel.close();

      // 9. Assert zero localhost/backend requests and zero errors
      expect(guards.forbiddenRequests).toEqual([]);
      expect(guards.consoleErrors).toEqual([]);
      expect(guards.pageErrors).toEqual([]);
      expect(guards2.forbiddenRequests).toEqual([]);
      expect(guards2.consoleErrors).toEqual([]);

      const wasmAsset = guards.extensionAssets.find((a) =>
        a.url.endsWith(".wasm")
      );
      const workerAsset = guards.extensionAssets.find((a) =>
        a.url.includes("intelligence.worker")
      );
      expect(wasmAsset?.url).toMatch(
        new RegExp(`^chrome-extension://${extensionId}/assets/.*\\.wasm$`)
      );
      expect(wasmAsset?.status).toBe(200);
      expect(workerAsset?.url).toMatch(
        new RegExp(`^chrome-extension://${extensionId}/assets/intelligence\\.worker-.*\\.js$`)
      );
      expect(workerAsset?.status).toBe(200);

      const evidence = {
        recordedAt: new Date().toISOString(),
        extensionId,
        initMs,
        captureMs,
        analyzeMs,
        wasmAsset,
        workerAsset,
        forbiddenRequests: guards.forbiddenRequests,
        consoleErrors: guards.consoleErrors,
        pageErrors: guards.pageErrors,
        screenshots: fs.readdirSync(SCREENSHOT_DIR).sort(),
      };
      fs.writeFileSync(EVIDENCE_PATH, JSON.stringify(evidence, null, 2), "utf-8");
    } finally {
      await closeExtensionContext(context);
      await fixtureServer.close();
    }
  });
});
