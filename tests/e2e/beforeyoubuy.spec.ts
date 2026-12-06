import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const QA_DIR = path.resolve(process.cwd(), "qa-screenshots");

test.beforeAll(() => {
  fs.mkdirSync(QA_DIR, { recursive: true });
});

function attachErrorGuards(
  page: Page,
  options: { allow503ResourceError?: boolean } = {}
) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const txt = msg.text();
      if (options.allow503ResourceError && txt.includes("503 (Service Unavailable)")) {
        return;
      }
      consoleErrors.push(txt);
    }
  });

  return {
    assertClean: () => {
      expect(pageErrors, "Uncaught page errors").toEqual([]);
      expect(consoleErrors, "Console errors").toEqual([]);
    },
  };
}

test.describe("BeforeYouBuy M5.1 Web Application E2E & Visual QA", () => {
  test("Discover, Compare Horizons (12/36/60m), Rapid Switch Stale Prevention, Setup Personalization & Google Home Trade-Off", async ({
    page,
  }) => {
    const guards = attachErrorGuards(page);

    // Discover & synthetic banner
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByText(/Illustrative catalog/i).first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /The price tag is only the beginning/i })
    ).toBeVisible();

    const searchInput = page.getByPlaceholder(/search/i);
    await searchInput.fill("MatterCam");
    await expect(page.getByText("MatterCam Outdoor").first()).toBeVisible();
    await searchInput.fill("");

    // Compare Baseline 36m
    await page.goto("/compare?products=prod-cloudcam-lite,prod-localcam-pro&horizon=36");
    const cloudCard = page.getByTestId("compare-card-prod-cloudcam-lite");
    const localCard = page.getByTestId("compare-card-prod-localcam-pro");

    await page.getByRole("button", { name: "Baseline (No Owned Gear)" }).click();
    await expect(cloudCard).toContainText("$406");
    await expect(cloudCard).toContainText("Cost rank #2");
    await expect(cloudCard).toContainText("Advertised:");
    await expect(localCard).toContainText("$129");
    await expect(localCard).toContainText("Cost rank #1");

    const insightBanner = page.getByLabel("What this means for your purchase");
    await expect(insightBanner).toBeVisible();
    await expect(insightBanner).toContainText("$129");
    await expect(insightBanner).not.toContainText("minor units");

    await page.screenshot({
      path: path.join(QA_DIR, "m5.1-01-compare-desktop.png"),
      fullPage: false,
    });

    // Horizon 12m & 60m + Rapid Switch Stale-Response Prevention
    await page.getByRole("button", { name: "12 mo" }).click();
    await expect(cloudCard).toContainText("$214");

    await page.getByRole("button", { name: "60 mo" }).click();
    await expect(cloudCard).toContainText("$598");

    // Rapid switch 12 -> 60 -> 36 without awaiting intermediates: must settle at 36m ($406)
    await page.getByRole("button", { name: "12 mo" }).click();
    await page.getByRole("button", { name: "60 mo" }).click();
    await page.getByRole("button", { name: "36 mo" }).click();
    await expect(cloudCard).toContainText("$406");
    await expect(insightBanner).toContainText("36 months");

    // Ecosystem Controls (`Example home setup` + open-world copy)
    await page.goto("/setup");
    await expect(
      page.getByText(/Your actual equipment and technical capabilities have not been confirmed/i)
    ).toBeVisible();

    await page.getByRole("button", { name: "Example home setup" }).click();
    await expect(page.getByText("setup-demo-home").first()).toBeVisible();
    await page.getByRole("button", { name: /Demo Smart Apartment/i }).click();

    await page.screenshot({
      path: path.join(QA_DIR, "m5.1-05-ecosystem-controls.png"),
      fullPage: false,
    });

    // Return to Compare -> Personal ($406 -> $367) + Google Home trade-off ($238 difference)
    await page.getByRole("link", { name: /Return to Compare/i }).click();
    await page.getByRole("button", { name: "Personal (With Your Setup)" }).click();
    await expect(cloudCard).toContainText("$367");
    await expect(cloudCard).toContainText(/Saves \$39 with owned hardware/i);

    await page.getByLabel("Select ecosystem or protocol").selectOption("eco-google-home");
    await page.getByLabel("Select feature scope").selectOption("voice_and_live_view");
    await page.getByRole("button", { name: /Check Integration/i }).click();

    await expect(cloudCard).toContainText("Compatible");
    await expect(localCard).toContainText("Incompatible");
    await expect(insightBanner).toContainText("$238");
    await expect(insightBanner).toContainText(/incompatible/i);

    await page.screenshot({
      path: path.join(QA_DIR, "m5.1-02-compare-personal.png"),
      fullPage: false,
    });

    guards.assertClean();
  });

  test("Backend Unavailable Retry Recovery, Custom 3-State Setup & Incomplete Estimate Disclosure", async ({
    page,
  }) => {
    const guards = attachErrorGuards(page, { allow503ResourceError: true });
    await page.setViewportSize({ width: 1440, height: 900 });

    // Simulated backend 503 failure -> ErrorPanel + Retry recovery
    let simulateOutage = true;
    await page.route("**/api/compare", async (route) => {
      if (simulateOutage) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "DATABASE_UNAVAILABLE", message: "Relate store temporarily unavailable." },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/compare?products=prod-cloudcam-lite,prod-localcam-pro&horizon=36");
    await expect(page.getByText(/Comparison failed/i)).toBeVisible();
    simulateOutage = false;
    await page.getByRole("button", { name: /Retry/i }).click();
    await expect(page.getByTestId("compare-card-prod-cloudcam-lite")).toContainText("$406");
    await page.unroute("**/api/compare");

    // Custom Setup: Ethernet Unavailable -> MatterCam Outdoor Not ready, blank fields remain Unknown
    await page.goto("/setup");
    await page.getByRole("button", { name: "Custom Home Setup" }).click();
    await page
      .getByRole("group", { name: "Router Ethernet Port availability" })
      .getByRole("button", { name: "Unavailable" })
      .click();
    await page.getByRole("button", { name: /Save & Apply Custom Setup/i }).first().click();
    await expect(page.getByRole("status")).toContainText("Custom setup saved");

    // Non-mutating simulated incomplete cost disclosure on MatterCam Outdoor
    let intercepted = false;
    await page.route("**/api/compare", async (route) => {
      if (intercepted) {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const json = await response.json();
      const matter = json.analyses.find(
        (a: { productId: string }) => a.productId === "prod-mattercam-outdoor"
      );
      if (matter) {
        intercepted = true;
        matter.baseline = {
          status: "incomplete",
          totalMinor: null,
          knownSubtotalMinor: 14900,
          issues: [{ code: "OFFER_UNRESOLVED", severity: "warning", message: "Simulated missing pricing." }],
        };
        matter.incremental = { ...matter.baseline };
        for (const section of [json.baselineRanking, json.incrementalRanking]) {
          section.ranked = section.ranked.filter(
            (r: { productId: string }) => r.productId !== "prod-mattercam-outdoor"
          );
          section.excluded.push({
            productId: "prod-mattercam-outdoor",
            productName: "MatterCam Outdoor",
            status: "incomplete",
            reasons: ["Mandatory component pricing unresolved"],
          });
          section.hasUnresolvedAlternatives = true;
          section.unconditionalLowestProductId = null;
        }
      }
      await route.fulfill({ response, json });
    });

    await page.goto("/compare?products=prod-mattercam-outdoor,prod-cloudcam-lite&horizon=36");
    const matterCard = page.getByTestId("compare-card-prod-mattercam-outdoor");
    await expect(matterCard).toContainText(/Not ready/i);
    await expect(matterCard).toContainText("Unranked (incomplete)");
    await expect(matterCard).toContainText("$149 + unknown costs");

    guards.assertClean();
  });

  test("Product Detail, Evidence Drawer (Keyboard) & Graph Explorer Progressive Disclosure + Path Focus", async ({
    page,
  }) => {
    const guards = attachErrorGuards(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Product Detail + keyboard Evidence Drawer
    await page.goto("/products/prod-cloudcam-lite");
    await expect(page.getByRole("heading", { name: "CloudCam Lite" })).toBeVisible();
    await expect(page.getByText("$406").first()).toBeVisible();
    await expect(page.getByText("iOS 16.0 or later")).toBeVisible();

    const evidenceBtn = page.getByRole("button", { name: /Evidence/i }).first();
    await evidenceBtn.focus();
    await page.keyboard.press("Enter");
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);

    // Graph Explorer: Ownership -> Focused Ethernet Path -> Full Evidence
    await page.goto("/explore?productId=prod-mattercam-outdoor");
    await expect(page.locator("canvas").first()).toBeVisible();
    const tableSection = page.getByLabel("Structured graph nodes and relationships table");
    await expect(tableSection).toContainText("MatterCam Outdoor ($149)");
    await expect(tableSection).toContainText("Matter Bridge ($49)");

    await page.screenshot({
      path: path.join(QA_DIR, "m5.1-06-graph-ownership.png"),
      fullPage: false,
    });

    // Switch to Evidence view and Focus connected path on ra-mb-ethernet
    await page.getByRole("button", { name: "Evidence", exact: true }).click();
    await expect(tableSection).toContainText("ra-mb-ethernet");

    await page.screenshot({
      path: path.join(QA_DIR, "m5.1-08-graph-full-evidence.png"),
      fullPage: false,
    });

    const raRow = tableSection.locator("tr", { hasText: "ra-mb-ethernet" });
    const traceBtn = raRow.getByRole("button", { name: "Trace Path" });
    await traceBtn.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText(/Focused connected path/i)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 120));

    await page.screenshot({
      path: path.join(QA_DIR, "m5.1-07-graph-focused-ethernet.png"),
      fullPage: false,
    });

    // Inspector Evidence trigger via keyboard
    await page.getByRole("button", { name: /View Source Evidence/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");

    guards.assertClean();
  });

  test("SPA Routes, 404 & Responsive Viewports (1280x720, 390x844, 375x667 Showing Results)", async ({
    page,
  }) => {
    const guards = attachErrorGuards(page);

    await page.setViewportSize({ width: 1280, height: 720 });
    for (const route of [
      "/compare?products=prod-cloudcam-lite,prod-localcam-pro&horizon=36",
      "/setup",
      "/explore?productId=prod-mattercam-outdoor",
      "/products/prod-cloudcam-lite",
    ]) {
      const resp = await page.goto(route);
      expect(resp?.status()).toBe(200);
    }

    await page.goto("/unknown-route-xyz");
    await expect(
      page.getByRole("heading", { name: /This route does not exist/i })
    ).toBeVisible();

    // Mobile 390x844 showing results cleanly above the fold
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/compare?products=prod-cloudcam-lite,prod-localcam-pro&horizon=36");
    await expect(page.getByLabel("What this means for your purchase")).toBeVisible();
    await expect(page.getByTestId("compare-card-prod-cloudcam-lite")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1
      ),
      "Compare 390px horizontal overflow"
    ).toBe(true);

    await page.screenshot({
      path: path.join(QA_DIR, "m5.1-03-compare-mobile-390.png"),
      fullPage: false,
    });

    // Mobile 375x667 showing results cleanly without overflow
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/compare?products=prod-cloudcam-lite,prod-localcam-pro&horizon=36");
    await expect(page.getByLabel("What this means for your purchase")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1
      ),
      "Compare 375px horizontal overflow"
    ).toBe(true);

    await page.screenshot({
      path: path.join(QA_DIR, "m5.1-04-compare-mobile-375.png"),
      fullPage: false,
    });

    guards.assertClean();
  });
});
