import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const QA_DIR = path.resolve(process.cwd(), "artifacts", "qa", "m7");

test.beforeAll(() => {
  fs.mkdirSync(QA_DIR, { recursive: true });
});

function attachErrorGuards(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });

  return {
    assertClean: () => {
      expect(pageErrors, "Uncaught page errors").toEqual([]);
      expect(consoleErrors, "Console errors").toEqual([]);
    },
  };
}

test.describe("BeforeYouBuy M7 Graph-Grounded Purchase Advisor & M6.2 Commercial Correctness E2E", () => {
  test("Compare commercial cameras under local storage, run Advisor intents + counterfactual + stale invalidation, and inspect Product Detail", async ({
    page,
  }) => {
    const guards = attachErrorGuards(page);

    // 1. Commercial Compare under Local Storage (Ring excluded from feature-eligible ranking)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(
      "/compare?products=prod-comm-ring-indoor-cam-2nd-gen,prod-comm-tapo-c120,prod-comm-eufycam-s330-addon&horizon=36&catalog=commercial"
    );

    await expect(page.getByTestId("feature-profile-controls")).toBeVisible();
    await page.getByTestId("storage-pref-local").click();

    await expect(page.getByTestId("advisor-panel")).toBeVisible();
    await page.getByTestId("advisor-intent-why_is_this_cheapest").click();

    await expect(page.getByTestId("advisor-answer-headline")).toContainText(
      "TP-Link Tapo C120"
    );
    await expect(page.getByTestId("advisor-answer-headline")).toContainText(
      "$116.98"
    );
    await expect(page.getByTestId("advisor-mode-badge")).toContainText(
      "Deterministic"
    );

    await page.getByTestId("advisor-panel").scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(QA_DIR, "01-compare-commercial-local-advisor.png"),
      fullPage: true,
    });

    // 2. Counterfactual preview ("What if I already owned HomeBase 3?")
    await page
      .getByTestId("advisor-counterfactual-select")
      .selectOption("setup-comm-existing-homebase3");
    await page.getByTestId("advisor-run-counterfactual").click();
    await expect(page.getByTestId("advisor-answer-headline")).toContainText(
      "setup-comm-existing-homebase3"
    );
    await expect(page.getByTestId("advisor-answer")).toContainText("$149.99");
    await page.screenshot({
      path: path.join(QA_DIR, "02-compare-counterfactual-preview.png"),
      fullPage: true,
    });

    // 3. Stale-answer invalidation when horizon changes (36m -> 12m)
    await page.getByRole("button", { name: "12 mo" }).click();
    await expect(page.getByTestId("advisor-stale-banner")).toBeVisible();
    await page.screenshot({
      path: path.join(QA_DIR, "03-compare-advisor-stale-banner.png"),
      fullPage: true,
    });

    // 4. Product Detail page: storage alternatives + natural-language ask
    await page.goto("/products/prod-comm-tapo-c120?catalog=commercial");
    await expect(page.getByTestId("storage-alternatives-list")).toBeVisible();
    await expect(page.getByTestId("advisor-panel")).toBeVisible();
    await page
      .getByTestId("advisor-question-input")
      .fill("What drives the total ownership cost of Tapo C120?");
    await page.getByTestId("advisor-ask-submit").click();
    await expect(page.getByTestId("advisor-answer-headline")).toContainText(
      "TP-Link Tapo C120"
    );
    await page.screenshot({
      path: path.join(QA_DIR, "04-product-detail-advisor.png"),
      fullPage: true,
    });

    // 5. Mobile viewport (390x844) on Compare + Advisor
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(
      "/compare?products=prod-comm-tapo-c120,prod-comm-eufycam-s330-addon&horizon=36&catalog=commercial"
    );
    await expect(page.getByTestId("advisor-panel")).toBeVisible();
    await page.getByTestId("advisor-intent-why_is_this_cheapest").click();
    await expect(page.getByTestId("advisor-answer")).toBeVisible();
    await page.screenshot({
      path: path.join(QA_DIR, "05-mobile-advisor.png"),
      fullPage: true,
    });

    guards.assertClean();
  });
});
