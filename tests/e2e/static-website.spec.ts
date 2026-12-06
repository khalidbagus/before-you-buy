import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const SCREENSHOT_DIR = path.resolve(process.cwd(), "artifacts", "m8-w3-screenshots");
const EVIDENCE_PATH = path.resolve(process.cwd(), "artifacts", "m8-w3-static-evidence.json");

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

function attachNetworkAndErrorGuards(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const forbiddenRequests: string[] = [];
  const runtimeAssets: Array<{ url: string; status: number; contentType: string }> = [];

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
    if (url.includes("127.0.0.1:3000") || url.includes("/api/")) {
      forbiddenRequests.push(url);
    }
    if (!url.startsWith("http://127.0.0.1:4174") && !url.startsWith("data:") && !url.startsWith("blob:")) {
      forbiddenRequests.push(url);
    }
  });
  page.on("response", (res) => {
    const url = res.url();
    if (url.endsWith(".wasm") || url.includes("intelligence.worker")) {
      runtimeAssets.push({
        url,
        status: res.status(),
        contentType: res.headers()["content-type"] ?? "",
      });
    }
  });

  return { consoleErrors, pageErrors, forbiddenRequests, runtimeAssets };
}

test.describe("M8-W3 Production Static Browser-Native Website Verification", () => {
  test("Full production workflows, OPFS persistence, commercial correctness, runtime recovery, mobile & screenshots (Fastify stopped)", async ({
    browser,
  }) => {
    ensureDir(SCREENSHOT_DIR);

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const guards = attachNetworkAndErrorGuards(page);

    // 1. First visit & initial loading -> Discover ready
    const tColdStart = Date.now();
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "01-initial-loading.png"),
      fullPage: false,
    });

    await expect(page.getByTestId("runtime-status-pill")).toContainText(
      /Powered by Relate WASM.*Persistent OPFS/i,
      { timeout: 30_000 }
    );
    const coldInitAndDiscoverMs = Date.now() - tColdStart;

    await expect(page.getByRole("heading", { name: "CloudCam Lite" })).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "02-discover-ready.png"),
      fullPage: false,
    });

    // Navigate to Product Detail
    await page.locator('a[href="/products/prod-cloudcam-lite"]').first().click();
    await expect(page).toHaveURL(/\/products\/prod-cloudcam-lite/);
    await expect(page.getByRole("heading", { name: /CloudCam Lite/i })).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "05-product-detail.png"),
      fullPage: false,
    });

    // 2. Illustrative comparison (CloudCam Lite vs LocalCam Pro + horizons)
    await page.goto("/compare?products=prod-cloudcam-lite,prod-localcam-pro&horizon=36");
    await expect(page.getByTestId("compare-card-prod-cloudcam-lite")).toContainText("$406");
    await expect(page.getByTestId("compare-card-prod-localcam-pro")).toContainText("$129");
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "03-illustrative-compare.png"),
      fullPage: false,
    });

    // Horizon change -> 12m ($214)
    await page.getByRole("button", { name: "12 mo" }).click();
    await expect(page.getByTestId("compare-card-prod-cloudcam-lite")).toContainText("$214");
    await page.getByRole("button", { name: "36 mo" }).click();
    await expect(page.getByTestId("compare-card-prod-cloudcam-lite")).toContainText("$406");

    // 3. Commercial feature comparison (Ring unsupported local, reference_msrp, Tapo local)
    await page.goto(
      "/compare?catalog=commercial&products=prod-comm-ring-indoor-cam-2nd-gen,prod-comm-tapo-c120,prod-comm-eufycam-s330-addon&horizon=36"
    );
    await expect(page.getByTestId("compare-card-prod-comm-tapo-c120")).toBeVisible();
    await page.getByTestId("feature-profile-recorded").click();
    await page.getByRole("button", { name: "Local storage" }).click();

    await expect(
      page.getByTestId("compare-card-prod-comm-ring-indoor-cam-2nd-gen")
    ).toContainText(/Hardware Acquisition Only \(Feature Unsupported\)/i);
    await expect(
      page.getByTestId("compare-card-prod-comm-ring-indoor-cam-2nd-gen")
    ).toContainText(/Hardware only — feature unsupported/i);
    await expect(
      page.getByTestId("compare-card-prod-comm-ring-indoor-cam-2nd-gen")
    ).toContainText(/Reference MSRP:/i);
    await expect(
      page.getByTestId("compare-card-prod-comm-ring-indoor-cam-2nd-gen")
    ).toContainText(/Reference price/i);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "04-commercial-compare-unsupported.png"),
      fullPage: false,
    });

    // 4. Custom Ecosystem & Compatibility (/setup)
    await page.getByTestId("feature-profile-basic").click();
    await page.getByTestId("catalog-switcher-illustrative").click();
    await page.goto("/setup");
    await page.getByRole("button", { name: "Custom Home Setup" }).click();
    await page
      .getByRole("group", { name: "Router Ethernet Port availability" })
      .getByRole("button", { name: "Unavailable" })
      .click();
    await page.getByRole("button", { name: /Save & Apply Custom Setup/i }).first().click();
    await expect(page.getByRole("status").first()).toContainText(/Custom setup saved/i);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "06-my-ecosystem.png"),
      fullPage: false,
    });

    // 5. Client-side React Router navigation + Graph Explorer with MatterCam multi-hop path
    await page.getByRole("link", { name: "Graph Explorer" }).first().click();
    await expect(page).toHaveURL(/\/explore/);
    await page.goto("/explore?productId=prod-mattercam-outdoor");
    await expect(page.locator("canvas").first()).toBeVisible();
    const graphTable = page.getByLabel("Structured graph nodes and relationships table");
    await expect(graphTable).toContainText("Matter Bridge");
    await expect(graphTable).toContainText("Power Adapter");
    await expect(graphTable).toContainText("REQUIRES");
    const genAfterRoutes = await page.evaluate(() =>
      (window as unknown as { __BYB_RUNTIME__: { getSnapshot: () => { status?: { generation?: number } } } }).__BYB_RUNTIME__.getSnapshot().status?.generation
    );
    expect(genAfterRoutes).toBe(1);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "07-graph-explorer-path.png"),
      fullPage: false,
    });
    await page.goBack();
    await expect(page).toHaveURL(/\/explore/);

    // 6. Deterministic Advisor on Compare page
    await page.goto("/compare?products=prod-mattercam-outdoor,prod-cloudcam-lite&horizon=36");
    await expect(page.getByTestId("compare-card-prod-mattercam-outdoor")).toContainText("$213");
    await page.getByRole("button", { name: "Why is #1 cheapest?" }).click();
    await expect(page.getByTestId("advisor-panel")).toContainText(/MatterCam Outdoor.*\$213/i);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "08-deterministic-advisor.png"),
      fullPage: false,
    });

    // 7. Runtime Lifecycle: Reload persistence (reseeded === false)
    const tReloadStart = Date.now();
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("runtime-status-pill")).toContainText(
      /Persistent OPFS/i,
      { timeout: 30_000 }
    );
    const warmReloadMs = Date.now() - tReloadStart;
    const warmSnapshot = await page.evaluate(() =>
      (window as unknown as { __BYB_RUNTIME__: { getSnapshot: () => unknown } }).__BYB_RUNTIME__.getSnapshot()
    );
    expect(
      (warmSnapshot as { status?: { reseeded?: boolean } }).status?.reseeded
    ).toBe(false);

    // Multi-tab OPFS lock -> disclosed temporary memory fallback
    const page2 = await context.newPage();
    const guards2 = attachNetworkAndErrorGuards(page2);
    await page2.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page2.getByTestId("memory-fallback-banner")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page2.getByTestId("runtime-status-pill")).toContainText(
      /Temporary memory/i
    );
    await page2.screenshot({
      path: path.join(SCREENSHOT_DIR, "09-memory-fallback-disclosure.png"),
      fullPage: false,
    });
    expect(guards2.forbiddenRequests).toEqual([]);
    await page2.close();

    // Production build must NOT expose simulateFatalWorkerFailure diagnostic helper
    const hasDiagnosticSimulation = await page.evaluate(() => {
      const api = (window as unknown as { __BYB_RUNTIME__?: Record<string, unknown> }).__BYB_RUNTIME__;
      return Boolean(api && "simulateFatalWorkerFailure" in api);
    });
    expect(hasDiagnosticSimulation).toBe(false);

    // Real worker failure (aborting worker script on a fresh page) -> Runtime error gate -> Retry recovery
    const recoveryPage = await context.newPage();
    let blockWorker = true;
    await recoveryPage.route("**/assets/intelligence.worker-*.js", async (route) => {
      if (blockWorker) {
        await route.abort("failed");
        return;
      }
      await route.continue();
    });
    await recoveryPage.goto("/", { waitUntil: "domcontentloaded" });
    await expect(recoveryPage.getByTestId("runtime-error-gate")).toBeVisible({
      timeout: 30_000,
    });
    await recoveryPage.screenshot({
      path: path.join(SCREENSHOT_DIR, "10-runtime-recovery.png"),
      fullPage: false,
    });
    blockWorker = false;
    await recoveryPage.unroute("**/assets/intelligence.worker-*.js");
    await recoveryPage.getByRole("button", { name: /Retry/i }).click();
    await expect(recoveryPage.getByTestId("runtime-status-pill")).toContainText(
      /Powered by Relate WASM/i,
      { timeout: 30_000 }
    );
    await recoveryPage.close();

    // 8. Mobile responsive viewports & direct nested route
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "CloudCam Lite" })).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "11-mobile-discover.png"),
      fullPage: false,
    });

    await page.goto("/compare?products=prod-cloudcam-lite,prod-localcam-pro&horizon=36");
    await expect(page.getByTestId("compare-card-prod-cloudcam-lite")).toContainText("$406");
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, "12-mobile-compare.png"),
      fullPage: false,
    });

    // Verify zero Fastify/external backend requests and zero console/page errors
    expect(guards.forbiddenRequests).toEqual([]);
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);

    const wasmAsset = guards.runtimeAssets.find((a) => a.url.endsWith(".wasm"));
    const workerAsset = guards.runtimeAssets.find((a) =>
      a.url.includes("intelligence.worker")
    );
    expect(wasmAsset?.status).toBe(200);
    expect(wasmAsset?.contentType).toContain("application/wasm");
    expect(workerAsset?.status).toBe(200);

    const evidence = {
      recordedAt: new Date().toISOString(),
      browserVersion: browser.version(),
      previewUrl: "http://127.0.0.1:4174",
      coldInitAndDiscoverMs,
      warmReloadMs,
      warmSnapshot,
      wasmAsset,
      workerAsset,
      forbiddenRequests: guards.forbiddenRequests,
      consoleErrors: guards.consoleErrors,
      pageErrors: guards.pageErrors,
      screenshots: fs.readdirSync(SCREENSHOT_DIR).sort(),
    };
    fs.writeFileSync(EVIDENCE_PATH, JSON.stringify(evidence, null, 2), "utf-8");

    await context.close();
  });
});
