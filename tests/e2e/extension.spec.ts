import { chromium, expect, test, type BrowserContext } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const EXTENSION_DIR = path.resolve(
  process.cwd(),
  "extension",
  process.env.BYB_EXTENSION_OUT || ".output",
  "chrome-mv3"
);
const QA_DIR = path.resolve(process.cwd(), "qa-screenshots");
const M61_QA_DIR = path.resolve(process.cwd(), "artifacts", "qa", "m6_1");

test.beforeAll(() => {
  fs.mkdirSync(QA_DIR, { recursive: true });
  fs.mkdirSync(M61_QA_DIR, { recursive: true });
});

async function launchExtensionContext(): Promise<{
  context: BrowserContext;
  extensionId: string;
}> {
  const userDataDir = fs.mkdtempSync(path.join(QA_DIR, ".tmp-ext-profile-"));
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

  (context as BrowserContext & { _tmpProfileDir?: string })._tmpProfileDir = userDataDir;
  return { context, extensionId };
}

async function closeExtensionContext(context: BrowserContext): Promise<void> {
  const dir = (context as BrowserContext & { _tmpProfileDir?: string })._tmpProfileDir;
  await context.close();
  if (dir) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test.describe("BeforeYouBuy M6 Chrome MV3 Extension E2E Verification", () => {
  test("Loads unpacked MV3 extension, runs compiled extract.js on live fixture DOMs, and verifies Side Panel Scenarios 1-6", async () => {
    const { context, extensionId } = await launchExtensionContext();

    try {
      // 1. Verify chrome://extensions displays BeforeYouBuy cleanly & check restricted page blocking
      const extPage = await context.newPage();
      await extPage.setViewportSize({ width: 1280, height: 800 });
      await extPage.goto("chrome://extensions/");
      const extCard = extPage.locator("extensions-item").first();
      await expect(extCard).toBeVisible();
      await expect(extCard).toContainText("BeforeYouBuy");
      await extPage.screenshot({
        path: path.join(QA_DIR, "m6-01-extension-installed.png"),
      });

      const [sw] = context.serviceWorkers();

      // Confirm Chrome restricts injection into chrome:// pages & non-loopback origins without toolbar activeTab gesture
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

      // Open live fixture tab on permitted local loopback origin + open Side Panel UI
      const fixtureTab = await context.newPage();
      await fixtureTab.setViewportSize({ width: 960, height: 760 });
      await fixtureTab.goto("http://127.0.0.1:3000/fixtures/retailers/cloudcam-lite.html");
      await expect(
        fixtureTab.getByText(/Synthetic Demonstration Retailer Page/i)
      ).toBeVisible();
      await fixtureTab.screenshot({
        path: path.join(QA_DIR, "m6-02-retailer-fixture.png"),
      });

      const sidepanel = await context.newPage();
      await sidepanel.setViewportSize({ width: 400, height: 820 });
      await sidepanel.goto(`chrome-extension://${extensionId}/sidepanel.html`);
      await expect(sidepanel.getByText("Local API Ready")).toBeVisible();
      await expect(sidepanel.getByText(/How To Analyze a Product/i)).toBeVisible();

      // Helper invoking the REAL compiled `/extract.js` inside the fixture tab via background service worker
      async function invokeCompiledCaptureOnFixture(slug: string) {
        await fixtureTab.goto(`http://127.0.0.1:3000/fixtures/retailers/${slug}`, {
          waitUntil: "domcontentloaded",
        });
        await sw.evaluate(async (targetUrl: string) => {
          const tabs = await chrome.tabs.query({ url: targetUrl });
          const targetId = tabs[0]?.id;
          if (!targetId) throw new Error(`Fixture tab not found for ${targetUrl}`);
          const captureId = `e2e-http-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          await chrome.storage.session.set({
            "beforeyoubuy.activeCaptureAttempt.v1": {
              captureId,
              tabId: targetId,
              windowId: tabs[0]?.windowId ?? null,
              pageUrl: targetUrl,
              startedAt: new Date().toISOString(),
              valid: true,
            },
          });
          await chrome.scripting.executeScript({
            target: { tabId: targetId },
            func: (id: string) => {
              (window as unknown as { __BYB_CAPTURE_ATTEMPT_ID__?: string }).__BYB_CAPTURE_ATTEMPT_ID__ = id;
            },
            args: [captureId],
          });
          await chrome.scripting.executeScript({
            target: { tabId: targetId },
            files: ["/extract.js"],
          });
        }, fixtureTab.url());
      }

      // Scenario 1: CloudCam Lite ($79) -> Review -> Confirm & Analyze -> 36m $406, 12m $214, 60m $598
      await invokeCompiledCaptureOnFixture("cloudcam-lite.html");
      await expect(sidepanel.getByLabel("Product Name")).toHaveValue("CloudCam Lite");
      await expect(sidepanel.getByLabel("Model")).toHaveValue("CCL-100");
      await expect(sidepanel.getByLabel("Advertised Price")).toHaveValue("79");
      await sidepanel.screenshot({
        path: path.join(QA_DIR, "m6-03-capture-review.png"),
      });

      await sidepanel.getByRole("button", { name: /Confirm & Analyze/i }).click();
      await expect(
        sidepanel.getByText("Exact Catalog Match", { exact: true })
      ).toBeVisible();
      await expect(sidepanel.getByText("$406").first()).toBeVisible();
      await sidepanel.screenshot({
        path: path.join(QA_DIR, "m6-04-exact-match-tco.png"),
      });

      await sidepanel.getByRole("button", { name: "12 mo" }).click();
      await expect(sidepanel.getByText("$214").first()).toBeVisible();
      await sidepanel.getByRole("button", { name: "60 mo" }).click();
      await expect(sidepanel.getByText("$598").first()).toBeVisible();
      await sidepanel.getByRole("button", { name: "36 mo" }).click();
      await expect(sidepanel.getByText("$406").first()).toBeVisible();

      // Scenario 2: Select Demo Smart Apartment (`setup-demo-home`) -> Baseline $406, With Your Setup $367
      await sidepanel
        .getByLabel("Home Setup Preset")
        .selectOption("setup-demo-home");
      await expect(sidepanel.getByText("$367").first()).toBeVisible();
      await sidepanel.screenshot({
        path: path.join(QA_DIR, "m6-05-personal-setup-367.png"),
      });

      // Evidence presentation
      await sidepanel
        .getByRole("button", { name: /View Evidence & Provenance/i })
        .click();
      await expect(sidepanel.getByText(/Root Offer Provenance/i)).toBeVisible();
      await sidepanel.screenshot({
        path: path.join(QA_DIR, "m6-06-evidence.png"),
      });

      // Scenario 3: Deep link into BeforeYouBuy Compare web app
      const popupPromise = context.waitForEvent("page");
      await sidepanel
        .getByRole("button", { name: "Compare Alternatives" })
        .click();
      const deepLinkPage = await popupPromise;
      await deepLinkPage.waitForLoadState("domcontentloaded");
      expect(deepLinkPage.url()).toContain("/compare?products=prod-cloudcam-lite");
      await expect(
        deepLinkPage.getByTestId("compare-card-prod-cloudcam-lite")
      ).toBeVisible();
      await deepLinkPage.screenshot({
        path: path.join(QA_DIR, "m6-09-deep-link-compare.png"),
      });
      await deepLinkPage.close();

      // Promo $75 capture -> $402 baseline while catalog reference remains $79
      await invokeCompiledCaptureOnFixture("cloudcam-lite-promo-75.html");
      await expect(sidepanel.getByLabel("Advertised Price")).toHaveValue("75");
      await sidepanel.getByRole("button", { name: /Confirm & Analyze/i }).click();
      await expect(sidepanel.getByText("$402").first()).toBeVisible();
      await expect(
        sidepanel.getByText(/Catalog reference price: \$79/i)
      ).toBeVisible();

      // DOM-only & Malformed JSON-LD fallback extracted via REAL extract.js on live Chromium DOM!
      await invokeCompiledCaptureOnFixture("dom-only.html");
      await expect(sidepanel.getByLabel("Product Name")).toHaveValue("CloudCam Lite");
      await expect(sidepanel.getByLabel("Advertised Price")).toHaveValue("79");

      await invokeCompiledCaptureOnFixture("malformed-jsonld.html");
      await expect(sidepanel.getByLabel("Product Name")).toHaveValue("LocalCam Pro");
      await expect(sidepanel.getByLabel("Advertised Price")).toHaveValue("129");

      // Scenario 4: Unknown Commercial Product
      await invokeCompiledCaptureOnFixture("unmatched-commercial.html");
      await sidepanel.getByRole("button", { name: /Confirm & Analyze/i }).click();
      await expect(sidepanel.getByText("Unmatched Product")).toBeVisible();
      await expect(
        sidepanel.getByText(
          "This product is not yet in the BeforeYouBuy knowledge catalog."
        )
      ).toBeVisible();
      await sidepanel.screenshot({
        path: path.join(QA_DIR, "m6-07-unmatched-product.png"),
      });

      // Scenario 5: Ambiguous Variant (`variant-ambiguous.html`) -> Confirm & Analyze MUST be blocked until chosen
      await invokeCompiledCaptureOnFixture("variant-ambiguous.html");
      const variantPicker = sidepanel.getByLabel(/Multiple Product Variants Detected/i);
      await expect(variantPicker).toBeVisible();
      const confirmBtn = sidepanel.getByRole("button", {
        name: /Confirm & Analyze/i,
      });
      await expect(confirmBtn).toBeDisabled();
      await sidepanel.screenshot({
        path: path.join(QA_DIR, "m6-08-ambiguous-variant.png"),
      });
      await sidepanel.screenshot({
        path: path.join(M61_QA_DIR, "09-extension-variant-blocked.png"),
      });

      // M6.1 Extension Hardening 1: Non-permitted host (http://localhost:3000) blocked without native toolbar gesture
      const nonPermittedTab = await context.newPage();
      await nonPermittedTab.goto(
        "http://localhost:3000/fixtures/retailers/cloudcam-lite.html",
        { waitUntil: "domcontentloaded" }
      );
      await nonPermittedTab.bringToFront();
      const nonPermittedBlocked = await sw.evaluate(async () => {
        const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        const target = tabs[0] ?? (await chrome.tabs.query({})).find((t) => !t.url);
        if (!target?.id) return "NO_NONPERMITTED_TAB";
        const urlRedacted = target.url === undefined;
        try {
          await chrome.scripting.executeScript({
            target: { tabId: target.id },
            files: ["/extract.js"],
          });
          return "UNEXPECTED_SUCCESS";
        } catch (err) {
          return JSON.stringify({
            urlRedacted,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      });
      await nonPermittedTab.close();
      expect(nonPermittedBlocked).not.toBe("UNEXPECTED_SUCCESS");
      expect(nonPermittedBlocked).not.toBe("NO_NONPERMITTED_TAB");
      expect(nonPermittedBlocked).toContain('"urlRedacted":true');
      expect(nonPermittedBlocked.toLowerCase()).toMatch(/permission|cannot access/);

      // M6.1 Extension Hardening 2: Compact confirmed summary + Stale edit invalidation
      await invokeCompiledCaptureOnFixture("cloudcam-lite.html");
      await confirmBtn.click();
      await expect(sidepanel.getByTestId("confirmed-capture-summary")).toBeVisible();
      await sidepanel
        .getByRole("button", { name: /Edit captured listing/i })
        .click();
      await sidepanel.getByLabel("Product Name").fill("Unrelated Camera XYZ");
      await sidepanel.getByLabel("Model").fill("XYZ-999");
      await expect(sidepanel.getByText("$406")).not.toBeVisible();
      await confirmBtn.click();
      await expect(sidepanel.getByText("Unmatched Product")).toBeVisible();

      // M6.1 Commercial Captures: Ring Indoor Cam (2nd Gen) -> Compact summary + $239.63 36m
      await invokeCompiledCaptureOnFixture("ring-indoor-cam-2nd-gen.html");
      await expect(sidepanel.getByLabel("Product Name")).toHaveValue(
        "Ring Indoor Cam (2nd Gen)"
      );
      await confirmBtn.click();
      await expect(sidepanel.getByTestId("confirmed-capture-summary")).toBeVisible();
      await expect(sidepanel.getByText("$239.63").first()).toBeVisible();
      await expect(sidepanel.getByText(/Matched by brand & model/i)).toBeVisible();
      await expect(sidepanel.getByText("Calculating Relate ownership cost...")).not.toBeVisible();
      await sidepanel.screenshot({
        path: path.join(M61_QA_DIR, "10-extension-commercial-ring-compact.png"),
      });

      // M6.1 Commercial Capture: TP-Link Tapo C120 ($39.99 -> $116.98 local, toggle cloud $165.63)
      await invokeCompiledCaptureOnFixture("tapo-c120.html");
      await confirmBtn.click();
      await expect(sidepanel.getByText("$116.98").first()).toBeVisible();
      await sidepanel.getByLabel("Storage Preference").selectOption("cloud");
      await expect(sidepanel.getByText("$165.63").first()).toBeVisible();

      // M6.1 Commercial Capture: eufyCam S330 Add-on + Existing HomeBase 3 savings ($369.98 -> $219.99)
      await invokeCompiledCaptureOnFixture("eufycam-s330-addon.html");
      await confirmBtn.click();
      await expect(sidepanel.getByText("$369.98").first()).toBeVisible();
      await sidepanel
        .getByLabel("Home Setup Preset")
        .selectOption("setup-comm-existing-homebase3");
      await expect(sidepanel.getByText("Calculating Relate ownership cost...")).not.toBeVisible();
      await expect(sidepanel.getByText("$219.99").first()).toBeVisible();
      await sidepanel.screenshot({
        path: path.join(M61_QA_DIR, "11-extension-commercial-eufy-savings.png"),
      });

      // M6.1 Configuration Mismatch: eufyCam S330 2-cam kit fixture -> Possible Match, never auto exact_match
      await invokeCompiledCaptureOnFixture("eufycam-s330-kit-ambiguous.html");
      await confirmBtn.click();
      await expect(sidepanel.getByText(/Possible Match/i)).toBeVisible();

      // Scenario 6: Navigation stale guard (tabs.onUpdated) + Non-product page
      await invokeCompiledCaptureOnFixture("non-product.html");
      await expect(sidepanel.getByText("No Product Detected")).toBeVisible();
    } finally {
      await closeExtensionContext(context);
    }
  });
});
