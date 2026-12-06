import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const QA_DIR = path.resolve(process.cwd(), "artifacts", "qa", "m6_1");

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

test.describe("BeforeYouBuy M6.1 Commercial US Catalog & Feature-Based Ownership E2E", () => {
  test("Switches to Commercial US catalog, compares feature profiles/storage without double-charging, applies HomeBase 3 savings, and explores commercial graph & evidence", async ({
    page,
  }) => {
    const guards = attachErrorGuards(page);

    // 1. Discover & Switcher + Commercial Disclosure Banner
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByTestId("catalog-switcher-commercial").click();

    const banner = page.getByTestId("catalog-disclosure-banner");
    await expect(banner).toContainText("Commercial US snapshot (USD)");
    await expect(banner).not.toContainText("demonstration data");

    await expect(page.getByText("Ring Indoor Cam (2nd Gen)").first()).toBeVisible();
    await expect(page.getByText("TP-Link Tapo C120").first()).toBeVisible();
    await expect(
      page.getByText("eufyCam S330 (eufyCam 3) Add-on Camera").first()
    ).toBeVisible();

    await page.screenshot({
      path: path.join(QA_DIR, "01-commercial-discover.png"),
    });

    // 2. Compare all 3 commercial cameras across Feature Profiles & Storage Preferences
    await page
      .getByRole("button", { name: /Compare Ring vs Tapo C120 vs eufyCam S330/i })
      .click();
    await expect(page.getByTestId("feature-profile-controls")).toBeVisible();

    // 2a. Basic monitoring (Live viewing only)
    await page.getByTestId("feature-profile-basic").click();
    const ringCard = page.getByTestId("compare-card-prod-comm-ring-indoor-cam-2nd-gen");
    const tapoCard = page.getByTestId("compare-card-prod-comm-tapo-c120");
    const eufyCard = page.getByTestId("compare-card-prod-comm-eufycam-s330-addon");

    await expect(ringCard).toContainText("$59.99");
    await expect(tapoCard).toContainText("$39.99");
    await expect(eufyCard).toContainText("$369.98");
    await page.screenshot({
      path: path.join(QA_DIR, "02-commercial-compare-basic.png"),
    });

    // 2b. Review recorded events + Local storage
    await page.getByTestId("feature-profile-recorded").click();
    await page.getByTestId("storage-pref-local").click();
    await expect(ringCard).toContainText("Unsupported");
    await expect(tapoCard).toContainText("$116.98");
    await expect(eufyCard).toContainText("$369.98");
    await page.screenshot({
      path: path.join(QA_DIR, "03-commercial-compare-recorded-local.png"),
    });

    // 2c. Review recorded events + Cloud storage
    await page.getByTestId("storage-pref-cloud").click();
    await expect(ringCard).toContainText("$239.63");
    await expect(tapoCard).toContainText("$165.63");
    await expect(eufyCard).toContainText("Unknown");
    await page.screenshot({
      path: path.join(QA_DIR, "04-commercial-compare-recorded-cloud.png"),
    });

    // 3. Product Detail — Ring Indoor Cam (2nd Gen) + Evidence URL
    await page.getByTestId("storage-pref-any").click();
    await page.goto(
      "/products/prod-comm-ring-indoor-cam-2nd-gen?catalog=commercial"
    );
    await expect(page.getByText("$239.63").first()).toBeVisible();
    await expect(page.getByText(/Ring Home Basic/i).first()).toBeVisible();
    await page.screenshot({
      path: path.join(QA_DIR, "05-commercial-ring-detail.png"),
    });

    // Inspect official source HTTPS link inside EvidenceDrawer
    await page
      .getByRole("button", { name: "Evidence" })
      .first()
      .click();
    const extLink = page.getByRole("link", { name: /Open source document/i }).first();
    await expect(extLink).toHaveAttribute("href", /^https:\/\/ring\.com\//);
    await page.getByRole("button", { name: /Close evidence panel/i }).click();

    // 4. Product Detail — Tapo C120 (verify local path selected over 36m without double-charge)
    await page.goto("/products/prod-comm-tapo-c120?catalog=commercial");
    await expect(page.getByText("$116.98").first()).toBeVisible();
    await expect(
      page.getByText(/Samsung PRO Endurance 128GB/i).first()
    ).toBeVisible();
    await page.screenshot({
      path: path.join(QA_DIR, "06-commercial-tapo-detail.png"),
    });

    // 5. Setup Personalization — Existing eufy HomeBase 3 Owner saves $149.99
    await page.goto("/setup?catalog=commercial");
    await page.getByRole("button", { name: /Example home setup/i }).click();
    const homeBaseBtn = page.getByRole("button", {
      name: /Existing eufy HomeBase 3 Owner/i,
    });
    await expect(homeBaseBtn).toBeVisible();
    await homeBaseBtn.click();

    await page.goto(
      "/products/prod-comm-eufycam-s330-addon?catalog=commercial"
    );
    await expect(page.getByText("$369.98").first()).toBeVisible();
    await expect(page.getByText("$219.99").first()).toBeVisible();
    await page.screenshot({
      path: path.join(QA_DIR, "07-commercial-eufy-homebase3-savings.png"),
    });

    // 6. Commercial Graph Explorer (switch to Evidence view so full Assertion -> Requirement -> Source graph renders)
    await page.goto(
      "/explore?productId=prod-comm-eufycam-s330-addon&catalog=commercial"
    );
    await expect(page.getByText(/Showing \d+ nodes/i)).toBeVisible();
    await page.getByRole("button", { name: "Evidence", exact: true }).click();
    await expect(page.getByText(/Showing (?!2 nodes)\d+ nodes/i)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 320));
    await page.waitForTimeout(500);
    await page.screenshot({
      path: path.join(QA_DIR, "08-commercial-graph-explorer.png"),
    });

    guards.assertClean();
  });
});
