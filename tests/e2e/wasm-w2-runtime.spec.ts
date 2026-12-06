import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { COMMERCIAL_CATALOG } from "../../data/catalog/commercial/commercial-catalog.js";
import { DEMO_CATALOG } from "../../data/catalog/demo-catalog.js";
import { RelateDatabaseHandle } from "../../src/graph/database.js";
import { RelateGraphRepository } from "../../src/graph/relate/relate-graph-repository.js";
import { createIntelligenceServices } from "../../src/runtime/compose-services.js";

const evidence: Record<string, unknown> = {
  recordedAt: new Date().toISOString(),
};

test.describe("M8-W2 Browser-Native Intelligence Runtime & Parity E2E", () => {
  test.afterAll(() => {
    fs.mkdirSync(path.resolve(process.cwd(), "artifacts"), { recursive: true });
    fs.writeFileSync(
      path.resolve(process.cwd(), "artifacts", "m8-w2-runtime-evidence.json"),
      JSON.stringify(evidence, null, 2),
      "utf8"
    );
  });

  test("Full WorkerIntelligenceClient lifecycle, Native/Browser service parity, capture, advisor, commercial & perf", async ({
    page,
    context,
    browser,
  }) => {
    const requests: string[] = [];
    const responses: Array<{ url: string; status: number; contentType: string | null }> = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("request", (req) => requests.push(req.url()));
    page.on("response", (resp) =>
      responses.push({
        url: resp.url(),
        status: resp.status(),
        contentType: resp.headers()["content-type"] ?? null,
      })
    );
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/runtime.html");
    await expect(page.getByTestId("w2-state")).toHaveText("NOT_STARTED");

    const storeName = `byb_w2_rt_${Date.now()}`;
    const tInit0 = Date.now();
    const initStatus = await page.evaluate(
      async ({ storeName }) => {
        const c = window.__BYB_W2_RUNTIME__.getClient();
        // Concurrent StrictMode-safe double call
        const [s1, s2] = await Promise.all([
          c.initialize({ storageMode: "opfs", storeName, allowMemoryFallback: false }),
          c.initialize({ storageMode: "opfs", storeName, allowMemoryFallback: false }),
        ]);
        return { s1, s2 };
      },
      { storeName }
    );
    const coldInitTotalMs = Date.now() - tInit0;

    expect((initStatus.s1 as { state: string }).state).toBe("READY");
    expect((initStatus.s1 as { storageMode: string }).storageMode).toBe("opfs");
    expect((initStatus.s1 as { reseeded: boolean }).reseeded).toBe(true);
    expect(initStatus.s1).toEqual(initStatus.s2);

    // Build live Native reference services
    const nativeDb = RelateDatabaseHandle.open(":memory:");
    const nativeRepo = new RelateGraphRepository(nativeDb);
    await nativeRepo.initializeSchema();
    await nativeRepo.seedCatalog(DEMO_CATALOG);
    await nativeRepo.seedCatalog(COMMERCIAL_CATALOG);
    const nativeServices = createIntelligenceServices(nativeRepo, {
      priceMaxAgeDays: 30,
    });

    const asOf = "2026-12-06T00:00:00Z";

    // Run complete operation suite in browser via WorkerIntelligenceClient
    const browserResults = await page.evaluate(
      async ({ asOf }) => {
        const c = window.__BYB_W2_RUNTIME__.getClient();

        const advisorCaps = await c.getAdvisorCapabilities();
        const productsList = await c.listProducts({ catalogContext: "illustrative" });
        const cloudCamDetail = await c.getProduct("prod-cloudcam-lite");
        const matterGraph = await c.getProductGraph({
          productId: "prod-mattercam-outdoor",
          maxDepth: 5,
          view: "all",
        });
        const setupOptions = await c.getSetupOptions({ catalogContext: "commercial" });

        // G1: Mandatory illustrative financial values
        const [
          ccl12,
          ccl36,
          ccl60,
          cclOwned12,
          cclOwned36,
          cclOwned60,
          lcp12,
          lcp36,
          lcp60,
          mco36,
          secureView36,
        ] = await Promise.all([
          c.analyzeOwnership({
            productId: "prod-cloudcam-lite",
            horizonMonths: 12,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
          c.analyzeOwnership({
            productId: "prod-cloudcam-lite",
            horizonMonths: 36,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
          c.analyzeOwnership({
            productId: "prod-cloudcam-lite",
            horizonMonths: 60,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
          c.analyzeOwnership({
            productId: "prod-cloudcam-lite",
            setupId: "setup-demo-home",
            horizonMonths: 12,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
          c.analyzeOwnership({
            productId: "prod-cloudcam-lite",
            setupId: "setup-demo-home",
            horizonMonths: 36,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
          c.analyzeOwnership({
            productId: "prod-cloudcam-lite",
            setupId: "setup-demo-home",
            horizonMonths: 60,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
          c.analyzeOwnership({
            productId: "prod-localcam-pro",
            horizonMonths: 12,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
          c.analyzeOwnership({
            productId: "prod-localcam-pro",
            horizonMonths: 36,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
          c.analyzeOwnership({
            productId: "prod-localcam-pro",
            horizonMonths: 60,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
          c.analyzeOwnership({
            productId: "prod-mattercam-outdoor",
            horizonMonths: 36,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
          c.analyzeOwnership({
            productId: "prod-secureview-battery",
            horizonMonths: 36,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
          }),
        ]);

        // G3 & I: Commercial comparison & unsupported feature semantics
        const commCompareLocal = await c.compareProducts({
          products: [
            { productId: "prod-comm-ring-indoor-cam-2nd-gen" },
            { productId: "prod-comm-tapo-c120" },
            { productId: "prod-comm-eufycam-s330-addon" },
          ],
          horizonMonths: 36,
          currency: "USD",
          asOf,
          analysisMode: "verified",
          usageScenario: {
            usageProfile: "recorded_event_history",
            storagePreference: "local",
          },
        });

        const ringUnsupported = await c.analyzeOwnership({
          productId: "prod-comm-ring-indoor-cam-2nd-gen",
          horizonMonths: 36,
          currency: "USD",
          asOf,
          analysisMode: "verified",
          usageScenario: {
            usageProfile: "recorded_event_history",
            storagePreference: "local",
          },
        });

        // G4: Compatibility
        const matterCompat = await c.analyzeCompatibility({
          productId: "prod-mattercam-outdoor",
          integrations: [
            {
              targetId: "eco-apple-home",
              targetKind: "Ecosystem",
              featureScope: "smart_home_control",
              mandatory: true,
            },
          ],
          asOf,
          analysisMode: "illustrative",
        });

        // H: Capture migration (7500 -> 40200 vs normal 40600 + misbinding rejection)
        const capturePreview = await c.resolveCapture({
          pageUrl: "https://shop.example.test/cloudcam-lite",
          capturedAt: asOf,
          extractionMethod: "json_ld",
          product: {
            name: "CloudCam Lite Smart Security Camera",
            brand: "FictionalSense Labs",
            manufacturer: "FictionalSense Labs",
            model: "CCL-100",
          },
          offer: {
            amountMinor: 7500,
            currency: "USD",
            availability: "in_stock",
            sellerName: "PromoShop",
            offerUrl: "https://shop.example.test/cloudcam-lite",
          },
        });

        const capturedCcl36 = await c.analyzeOwnership({
          productId: "prod-cloudcam-lite",
          horizonMonths: 36,
          currency: "USD",
          asOf,
          analysisMode: "illustrative",
          capturedRootOffer: {
            captureToken: capturePreview.captureToken,
            amountMinor: 7500,
            currency: "USD",
            sellerName: "PromoShop",
            pageUrl: "https://shop.example.test/cloudcam-lite",
          },
        });

        let misbindingError: unknown = null;
        try {
          await c.analyzeOwnership({
            productId: "prod-localcam-pro",
            horizonMonths: 36,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
            capturedRootOffer: {
              captureToken: capturePreview.captureToken,
              amountMinor: 7500,
              currency: "USD",
              sellerName: "PromoShop",
              pageUrl: "https://shop.example.test/cloudcam-lite",
            },
          });
        } catch (err) {
          misbindingError = {
            code: (err as { code?: string }).code,
            message: (err as Error).message,
          };
        }

        // Normal catalog remains 40600
        const normalCclAfterCapture = await c.analyzeOwnership({
          productId: "prod-cloudcam-lite",
          horizonMonths: 36,
          currency: "USD",
          asOf,
          analysisMode: "illustrative",
        });

        // J: Deterministic advisor (multi-hop, subscription, unsupported, counterfactual)
        const advisorMatter = await c.explain({
          intent: "explain_hardware_or_subscription_dependency",
          productIds: ["prod-mattercam-outdoor"],
          horizonMonths: 36,
          asOf,
          analysisMode: "illustrative",
        });

        const advisorCclSub = await c.explain({
          intent: "explain_cost_drivers",
          productIds: ["prod-cloudcam-lite"],
          horizonMonths: 36,
          asOf,
          analysisMode: "illustrative",
        });

        const advisorUnsupported = await c.ask({
          productIds: ["prod-cloudcam-lite", "prod-localcam-pro"],
          horizonMonths: 36,
          asOf,
          analysisMode: "illustrative",
          question: "What is the weather in Tokyo?",
        });

        const advisorCounterfactual = await c.ask({
          productIds: ["prod-cloudcam-lite"],
          horizonMonths: 36,
          asOf,
          analysisMode: "illustrative",
          hypotheticalSetupId: "setup-demo-home",
          question: "What if I already own the hub?",
        });

        // Structured worker failure (invalid payload)
        let validationError: unknown = null;
        try {
          await c.analyzeOwnership({
            productId: "",
            horizonMonths: 99,
          } as never);
        } catch (err) {
          validationError = {
            code: (err as { code?: string }).code,
            message: (err as Error).message,
          };
        }

        return {
          advisorCaps,
          productsCount: productsList.products.length,
          cloudCamDetailId: cloudCamDetail.product.productId,
          matterGraphCounts: {
            nodes: matterGraph.nodes.length,
            rels: matterGraph.relationships.length,
          },
          setupOptionsCounts: {
            ecosystems: setupOptions.ecosystems.length,
            protocols: setupOptions.protocols.length,
          },
          financial: {
            ccl12: ccl12.baseline.totalMinor,
            ccl36: ccl36.baseline.totalMinor,
            ccl60: ccl60.baseline.totalMinor,
            cclOwned12: cclOwned12.incremental.totalMinor,
            cclOwned36: cclOwned36.incremental.totalMinor,
            cclOwned60: cclOwned60.incremental.totalMinor,
            lcp12: lcp12.baseline.totalMinor,
            lcp36: lcp36.baseline.totalMinor,
            lcp60: lcp60.baseline.totalMinor,
            mco36: mco36.baseline.totalMinor,
            secureView36: secureView36.baseline.totalMinor,
            secureViewBatteryLine: secureView36.costBreakdown.find(
              (l) => l.targetId === "cost-replacement-battery"
            ),
            mcoDepths: mco36.applicableDependencyPaths.map((p) => ({
              targetId: p.nodeIds[p.nodeIds.length - 1],
              hopDepth: p.hopDepth,
            })),
          },
          commCompareLocal,
          ringUnsupported,
          matterCompat,
          capturePreview,
          capturedCcl36Total: capturedCcl36.baseline.totalMinor,
          normalCclAfterCaptureTotal: normalCclAfterCapture.baseline.totalMinor,
          misbindingError,
          advisorMatter,
          advisorCclSub,
          advisorUnsupported,
          advisorCounterfactual,
          validationError,
        };
      },
      { asOf }
    );

    // Assert mandatory financial values
    expect(browserResults.financial).toMatchObject({
      ccl12: 21400,
      ccl36: 40600,
      ccl60: 59800,
      cclOwned12: 17500,
      cclOwned36: 36700,
      cclOwned60: 55900,
      lcp12: 12900,
      lcp36: 12900,
      lcp60: 12900,
      mco36: 21300,
      mcoDepths: [
        { targetId: "prod-matter-bridge", hopDepth: 1 },
        { targetId: "prod-power-adapter", hopDepth: 2 },
      ],
    });

    // Assert captured-price regression
    expect(browserResults.capturePreview.matchedProductId).toBe("prod-cloudcam-lite");
    expect(browserResults.capturedCcl36Total).toBe(40200);
    expect(browserResults.normalCclAfterCaptureTotal).toBe(40600);
    expect(
      (browserResults.misbindingError as { code: string }).code
    ).toBe("CAPTURED_OFFER_PRODUCT_MISMATCH");

    // Assert commercial correctness (Issues G, I)
    expect(browserResults.ringUnsupported.estimateEligibility).toBe("unsupported_feature");
    expect(
      browserResults.ringUnsupported.warnings.some(
        (w: { code: string }) => w.code === "REFERENCE_PRICE_UNVERIFIED_AVAILABILITY"
      )
    ).toBe(true);

    // Assert C6 discovery, detail, setup options, validation error & counterfactual
    expect(browserResults.productsCount).toBe(15);
    expect(browserResults.cloudCamDetailId).toBe("prod-cloudcam-lite");
    expect(browserResults.setupOptionsCounts.ecosystems).toBeGreaterThanOrEqual(4);
    expect((browserResults.validationError as { code: string }).code).toBe("VALIDATION_ERROR");

    // Assert deterministic advisor correctness (Issues A, B, D, E)
    expect(browserResults.advisorCaps.mode).toBe("disabled");
    expect(browserResults.advisorCaps.llmAssistedAvailable).toBe(false);
    expect(browserResults.advisorUnsupported.status).toBe("unsupported");
    expect(browserResults.advisorCounterfactual.status).toBe("answered");
    expect(browserResults.advisorCounterfactual.headline).toMatch(/\$|save|175|367/i);

    // Assert C2 nonempty WASM cost-item parity (prod-secureview-battery + cost-replacement-battery)
    const nativeSecureView36 = await nativeServices.analysisService.analyze({
      productId: "prod-secureview-battery",
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });
    expect(browserResults.financial.secureView36).toBe(
      nativeSecureView36.baseline.totalMinor
    );
    expect(browserResults.financial.secureViewBatteryLine).toBeDefined();
    expect(browserResults.financial.secureViewBatteryLine?.baselineAmountMinor).toBe(
      nativeSecureView36.costBreakdown.find(
        (l) => l.targetId === "cost-replacement-battery"
      )?.baselineAmountMinor
    );

    // Verify Native vs Browser parity on representative responses
    const nativeCcl36 = await nativeServices.analysisService.analyze({
      productId: "prod-cloudcam-lite",
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });
    expect(browserResults.financial.ccl36).toBe(nativeCcl36.baseline.totalMinor);

    const nativeCommCompare = await nativeServices.comparisonService.compare({
      products: [
        { productId: "prod-comm-ring-indoor-cam-2nd-gen" },
        { productId: "prod-comm-tapo-c120" },
        { productId: "prod-comm-eufycam-s330-addon" },
      ],
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "verified",
      usageScenario: {
        usageProfile: "recorded_event_history",
        storagePreference: "local",
      },
    });
    expect(browserResults.commCompareLocal.featureEligibleBaselineRanking).toEqual(
      nativeCommCompare.featureEligibleBaselineRanking
    );

    const nativeCompat = await nativeServices.compatibilityService.analyze({
      productId: "prod-mattercam-outdoor",
      integrations: [
        {
          targetId: "eco-apple-home",
          targetKind: "Ecosystem",
          featureScope: "smart_home_control",
          mandatory: true,
        },
      ],
      asOf,
      analysisMode: "illustrative",
    });
    expect(browserResults.matterCompat).toEqual(nativeCompat);

    const nativeAdvisorMatter = await nativeServices.advisorService.explain({
      intent: "explain_hardware_or_subscription_dependency",
      productIds: ["prod-mattercam-outdoor"],
      horizonMonths: 36,
      asOf,
      analysisMode: "illustrative",
    });
    expect(browserResults.advisorMatter).toEqual(nativeAdvisorMatter);

    // Phase M: Multi-iteration performance measurements
    const perf = await page.evaluate(
      async ({ asOf }) => {
        const c = window.__BYB_W2_RUNTIME__.getClient();
        const measure = async (fn: () => Promise<unknown>) => {
          const samples: number[] = [];
          for (let i = 0; i < 5; i++) {
            const t0 = performance.now();
            await fn();
            samples.push(Math.round((performance.now() - t0) * 100) / 100);
          }
          const sorted = [...samples].sort((a, b) => a - b);
          return {
            samples,
            medianMs: sorted[Math.floor(sorted.length / 2)],
            minMs: sorted[0],
            maxMs: sorted[sorted.length - 1],
          };
        };
        return {
          analyzeOwnership: await measure(() =>
            c.analyzeOwnership({
              productId: "prod-cloudcam-lite",
              horizonMonths: 36,
              currency: "USD",
              asOf,
              analysisMode: "illustrative",
            })
          ),
          compareProducts: await measure(() =>
            c.compareProducts({
              products: [
                { productId: "prod-comm-ring-indoor-cam-2nd-gen" },
                { productId: "prod-comm-tapo-c120" },
              ],
              horizonMonths: 36,
              currency: "USD",
              asOf,
              analysisMode: "verified",
            })
          ),
          analyzeCompatibility: await measure(() =>
            c.analyzeCompatibility({
              productId: "prod-mattercam-outdoor",
              asOf,
              analysisMode: "illustrative",
            })
          ),
          advisorExplain: await measure(() =>
            c.explain({
              intent: "explain_cost_drivers",
              productIds: ["prod-cloudcam-lite"],
              horizonMonths: 36,
              asOf,
              analysisMode: "illustrative",
            })
          ),
          getProductGraph: await measure(() =>
            c.getProductGraph({
              productId: "prod-mattercam-outdoor",
              maxDepth: 5,
              view: "all",
            })
          ),
        };
      },
      { asOf }
    );

    // Multi-tab OPFS fallback while Tab 1 holds OPFS lock
    const page2 = await context.newPage();
    await page2.goto("/runtime.html");
    const tab2Status = await page2.evaluate(async ({ storeName }) => {
      const c2 = window.__BYB_W2_RUNTIME__.getClient();
      return c2.initialize({
        storageMode: "opfs",
        storeName,
        allowMemoryFallback: true,
      });
    }, { storeName });
    expect((tab2Status as { storageMode: string }).storageMode).toBe("memory");
    expect((tab2Status as { fallbackUsed: boolean }).fallbackUsed).toBe(true);
    await page2.evaluate(() => window.__BYB_W2_RUNTIME__.getClient().dispose());
    await page2.close();

    // Worker recreation + verify capture session is NOT restored after recreation
    const recreated = await page.evaluate(
      async ({ storeName, captureToken, asOf }) => {
        const c1 = window.__BYB_W2_RUNTIME__.getClient();
        await c1.dispose();
        const c2 = window.__BYB_W2_RUNTIME__.recreateClient();
        const status2 = await c2.initialize({
          storageMode: "opfs",
          storeName,
          allowMemoryFallback: false,
        });
        let captureAfterRecreateError: unknown = null;
        try {
          await c2.analyzeOwnership({
            productId: "prod-cloudcam-lite",
            horizonMonths: 36,
            currency: "USD",
            asOf,
            analysisMode: "illustrative",
            capturedRootOffer: {
              captureToken,
              amountMinor: 7500,
              currency: "USD",
              sellerName: "PromoShop",
              pageUrl: "https://shop.example.test/cloudcam-lite",
            },
          });
        } catch (err) {
          captureAfterRecreateError = {
            code: (err as { code?: string }).code,
            message: (err as Error).message,
          };
        }
        await c2.dispose();
        return { status2, captureAfterRecreateError };
      },
      {
        storeName,
        captureToken: browserResults.capturePreview.captureToken,
        asOf,
      }
    );
    expect((recreated.status2 as { reseeded: boolean }).reseeded).toBe(false);
    expect(
      (recreated.captureAfterRecreateError as { code: string }).code
    ).toBe("CAPTURE_TOKEN_INVALID");

    expect(requests.some((u) => u.includes("127.0.0.1:3000"))).toBe(false);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    evidence.browserVersion = browser.version();
    evidence.coldInitTotalMs = coldInitTotalMs;
    evidence.initStatus = initStatus.s1;
    evidence.warmReopenStatus = recreated.status2;
    evidence.multiTabStatus = tab2Status;
    evidence.performance = perf;
    evidence.wasmResponse = responses.find((r) => r.url.endsWith(".wasm"));
    evidence.workerResponse = responses.find(
      (r) => r.url.includes("worker") && r.url.endsWith(".js")
    );
    evidence.samples = {
      financial: browserResults.financial,
      ringUnsupported: {
        estimateEligibility: browserResults.ringUnsupported.estimateEligibility,
        acquisitionOnlyNote: browserResults.ringUnsupported.acquisitionOnlyNote,
        warnings: browserResults.ringUnsupported.warnings,
      },
      capturePreview: browserResults.capturePreview,
      capturedCcl36Total: browserResults.capturedCcl36Total,
      misbindingError: browserResults.misbindingError,
      advisorMatter: browserResults.advisorMatter,
      advisorCclSub: browserResults.advisorCclSub,
      advisorUnsupported: browserResults.advisorUnsupported,
      advisorCounterfactual: browserResults.advisorCounterfactual,
      validationError: browserResults.validationError,
      captureAfterRecreateError: recreated.captureAfterRecreateError,
    };
  });
});
