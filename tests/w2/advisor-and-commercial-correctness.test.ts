import { describe, expect, it } from "vitest";
import { COMMERCIAL_CATALOG } from "../../data/catalog/commercial/commercial-catalog.js";
import { DEMO_CATALOG } from "../../data/catalog/demo-catalog.js";
import type {
  CostLineFact,
  HardwareDependencyFact,
  SubscriptionDependencyFact,
} from "../../src/domain/advisor/types.js";
import { RelateDatabaseHandle } from "../../src/graph/database.js";
import { RelateGraphRepository } from "../../src/graph/relate/relate-graph-repository.js";
import { createIntelligenceServices } from "../../src/runtime/compose-services.js";
import {
  dispatchWorkerOperation,
  mapToIntelligenceError,
} from "../../src/runtime/worker-dispatcher.js";
import { WorkerIntelligenceClient } from "../../src/runtime/worker-intelligence-client.js";
import type { RuntimeStatus } from "../../src/runtime/intelligence-client.js";

describe("M8-W2 Advisor, Commercial Correctness & Worker Protocol", () => {
  async function setupNativeServices() {
    const db = RelateDatabaseHandle.open(":memory:");
    const repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    await repo.seedCatalog(COMMERCIAL_CATALOG);
    return createIntelligenceServices(repo, { priceMaxAgeDays: 30 });
  }

  it("Issue B & C: preserves actual MatterCam hopDepth (1 & 2) and claim-specific sources in advisor facts", async () => {
    const services = await setupNativeServices();
    const resp = await services.advisorService.explain({
      intent: "explain_hardware_or_subscription_dependency",
      productIds: ["prod-mattercam-outdoor"],
      horizonMonths: 36,
      asOf: "2026-12-06T00:00:00Z",
      analysisMode: "illustrative",
    });

    const hwFacts = resp.facts.filter(
      (f): f is HardwareDependencyFact => f.kind === "hardware_dependency"
    );
    const bridge = hwFacts.find((f) => f.targetProductId === "prod-matter-bridge");
    const adapter = hwFacts.find((f) => f.targetProductId === "prod-power-adapter");
    expect(bridge?.hopDepth).toBe(1);
    expect(adapter?.hopDepth).toBe(2);
    expect(bridge?.sourceIds.length).toBeGreaterThan(0);
    expect(adapter?.sourceIds.length).toBeGreaterThan(0);
  });

  it("Issue D: distinguishes subscription unit price, charge count, and aggregate total", async () => {
    const services = await setupNativeServices();
    const resp = await services.advisorService.explain({
      intent: "explain_cost_drivers",
      productIds: ["prod-cloudcam-lite"],
      horizonMonths: 36,
      asOf: "2026-12-06T00:00:00Z",
      analysisMode: "illustrative",
    });

    const subLine = resp.facts.find(
      (f): f is CostLineFact =>
        f.kind === "cost_line" && f.role === "subscription"
    );
    const subDep = resp.facts.find(
      (f): f is SubscriptionDependencyFact => f.kind === "subscription_dependency"
    );
    expect(subLine?.unitAmountMinor).toBe(800);
    expect(subLine?.amountMinor).toBe(28800);
    expect(subLine?.quantity).toBe(1);
    expect(subLine?.chargeCount).toBe(36);
    expect(subDep?.unitAmountMinor).toBe(800);
    expect(subDep?.chargeCount).toBe(36);
    expect(subDep?.totalMinor).toBe(28800);

    const itemizedSection = resp.sections.find(
      (s) => s.heading === "Itemized Cost Drivers"
    );
    expect(itemizedSection?.body).toContain("$8.00/mo x 36 charges = $288.00");
    expect(itemizedSection?.body).not.toContain("$288.00 every 1 mo");
  });

  it("Issue E: rejects unsupported questions and horizon mismatches explicitly", async () => {
    const services = await setupNativeServices();
    const outOfScope = await services.advisorService.ask({
      productIds: ["prod-cloudcam-lite", "prod-localcam-pro"],
      horizonMonths: 36,
      asOf: "2026-12-06T00:00:00Z",
      analysisMode: "illustrative",
      question: "Tell me a random riddle about purple elephants",
    });
    expect(outOfScope.status).toBe("unsupported");
    expect(outOfScope.intent).toBe("unsupported_out_of_scope");

    const horizonMismatch = await services.advisorService.ask({
      productIds: ["prod-cloudcam-lite"],
      horizonMonths: 36,
      asOf: "2026-12-06T00:00:00Z",
      analysisMode: "illustrative",
      question: "What is the total cost over 12 months?",
    });
    expect(horizonMismatch.status).toBe("unsupported");
    expect(horizonMismatch.headline).toContain("12-month");
    expect(horizonMismatch.headline).toContain("36 months");
  });

  it("Issue G & I: emits reference_msrp warning and marks Ring local-only as unsupported_feature", async () => {
    const services = await setupNativeServices();
    const ringLocal = await services.analysisService.analyze({
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      horizonMonths: 36,
      currency: "USD",
      asOf: "2026-12-06T00:00:00Z",
      analysisMode: "verified",
      usageScenario: {
        usageProfile: "recorded_event_history",
        storagePreference: "local",
      },
    });
    expect(ringLocal.estimateEligibility).toBe("unsupported_feature");
    expect(ringLocal.acquisitionOnlyNote).toContain("Hardware acquisition total only");
    expect(
      ringLocal.warnings.some(
        (w) => w.code === "REFERENCE_PRICE_UNVERIFIED_AVAILABILITY"
      )
    ).toBe(true);
  });

  it("Worker dispatcher validates envelopes, rejects NOT_READY, unsupported ops, and stale generations", async () => {
    const status: RuntimeStatus = {
      state: "NOT_STARTED",
      engine: "relate-wasm",
      engineVersion: "1.5.0",
      schemaVersion: "2.3.1",
      catalogFingerprint: null,
      storageMode: null,
      requestedStorageMode: null,
      fallbackUsed: false,
      fallbackReason: null,
      storeName: null,
      recoveredFromIncomplete: false,
      reseeded: false,
      generation: 0,
      error: null,
    };

    await expect(
      dispatchWorkerOperation(
        {
          requestId: "r1",
          generation: 1,
          operation: "listProducts",
          payload: undefined,
        },
        () => null,
        {
          getStatus: () => status,
          initialize: async () => status,
          dispose: async () => {},
        }
      )
    ).rejects.toMatchObject({ code: "RUNTIME_NOT_READY" });

    status.state = "READY";
    const services = await setupNativeServices();
    await expect(
      dispatchWorkerOperation(
        {
          requestId: "r2",
          generation: 1,
          operation: "executeArbitraryCypher" as never,
          payload: undefined as never,
        },
        () => services,
        {
          getStatus: () => status,
          initialize: async () => status,
          dispose: async () => {},
        }
      )
    ).rejects.toMatchObject({ code: "UNSUPPORTED_OPERATION" });

    const mappedErr = mapToIntelligenceError(new Error("boom"));
    expect(mappedErr.code).toBe("INTERNAL_ERROR");

    // Test WorkerIntelligenceClient stale-generation rejection & worker termination
    let capturedOnMessage: ((ev: MessageEvent) => void) | null = null;
    const fakeWorker = {
      set onmessage(fn: ((ev: MessageEvent) => void) | null) {
        capturedOnMessage = fn;
      },
      onerror: null,
      postMessage: (req: { requestId: string; generation: number }) => {
        // Simulate stale generation response (generation - 1)
        setTimeout(() => {
          capturedOnMessage?.({
            data: {
              requestId: req.requestId,
              generation: req.generation - 1,
              operation: "getRuntimeStatus",
              ok: true,
              data: status,
            },
          } as MessageEvent);
        }, 5);
      },
      terminate: () => {},
    } as unknown as Worker;

    const client = new WorkerIntelligenceClient({
      createWorker: () => fakeWorker,
    });
    await expect(client.getRuntimeStatus()).rejects.toMatchObject({
      code: "STALE_GENERATION",
    });
  });

  it("C3: keeps separate price, dependency, and feature sourceIds isolated per claim and includes feature evidence in rankings", async () => {
    const db = RelateDatabaseHandle.open(":memory:");
    const repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    await repo.seedCatalog(COMMERCIAL_CATALOG);

    // Assign distinct sourceIds to CloudCam Lite price vs dependency claims
    await db.queryAsync(
      `CREATE (sp:Source {sourceId: 'src-price-only', url: 'https://example.test/price', publisher: 'TestPrice', sourceType: 'synthetic_demo', title: 'Price Source', publishedAt: '2026-01-01', retrievedAt: '2026-01-01', dataClassification: 'illustrative'})
       CREATE (sd:Source {sourceId: 'src-dep-only', url: 'https://example.test/dep', publisher: 'TestDep', sourceType: 'synthetic_demo', title: 'Dep Source', publishedAt: '2026-01-01', retrievedAt: '2026-01-01', dataClassification: 'illustrative'})`
    );
    await db.queryAsync(
      `MATCH (po:PriceObservation {observationId: 'obs-ccl-homedirect'})-[r:SUPPORTED_BY]->(:Source), (sp:Source {sourceId: 'src-price-only'})
       DELETE r CREATE (po)-[:SUPPORTED_BY]->(sp)`
    );
    await db.queryAsync(
      `MATCH (da:DependencyAssertion {assertionId: 'da-ccl-cloud'})-[r:SUPPORTED_BY]->(:Source), (sd:Source {sourceId: 'src-dep-only'})
       DELETE r CREATE (da)-[:SUPPORTED_BY]->(sd)`
    );

    const services = createIntelligenceServices(repo, { priceMaxAgeDays: 30 });
    const resp = await services.advisorService.explain({
      intent: "explain_cost_drivers",
      productIds: ["prod-cloudcam-lite"],
      horizonMonths: 36,
      asOf: "2026-12-06T00:00:00Z",
      analysisMode: "illustrative",
    });

    const purchaseLine = resp.facts.find(
      (f): f is CostLineFact => f.kind === "cost_line" && f.role === "purchase"
    );
    const subDep = resp.facts.find(
      (f): f is SubscriptionDependencyFact => f.kind === "subscription_dependency"
    );
    expect(purchaseLine?.sourceIds).toContain("src-price-only");
    expect(purchaseLine?.sourceIds).not.toContain("src-dep-only");
    expect(subDep?.sourceIds).not.toContain("src-price-only");

    // Feature-eligible comparison preserves feature evidence
    const commExplain = await services.advisorService.explain({
      intent: "why_is_this_cheapest",
      productIds: [
        "prod-comm-ring-indoor-cam-2nd-gen",
        "prod-comm-tapo-c120",
        "prod-comm-eufycam-s330-addon",
      ],
      horizonMonths: 36,
      asOf: "2026-12-06T00:00:00Z",
      analysisMode: "verified",
      usageScenario: {
        usageProfile: "recorded_event_history",
        storagePreference: "local",
      },
    });
    const featureFacts = commExplain.facts.filter((f) => f.kind === "feature_fulfillment");
    expect(featureFacts.length).toBeGreaterThanOrEqual(1);
    expect(featureFacts.every((f) => f.sourceIds.length > 0)).toBe(true);
  });

  it("C4: handles subscription quantity > 1, annual billing, partial-year horizons, and zero-priced plans cleanly", async () => {
    const services = await setupNativeServices();
    // Monthly vs annual on Ring Indoor Cam (2nd Gen) at 18 months (partial year -> 2 annual charges vs 18 monthly)
    const cclMonthly18 = await services.analysisService.analyze({
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      horizonMonths: 18,
      currency: "USD",
      asOf: "2026-12-06T00:00:00Z",
      analysisMode: "verified",
      usageScenario: { billingPreference: "monthly" },
    });
    const cclAnnual18 = await services.analysisService.analyze({
      productId: "prod-comm-ring-indoor-cam-2nd-gen",
      horizonMonths: 18,
      currency: "USD",
      asOf: "2026-12-06T00:00:00Z",
      analysisMode: "verified",
      usageScenario: { billingPreference: "annual" },
    });

    const mSub = cclMonthly18.costBreakdown.find((l) => l.kind === "subscription");
    const aSub = cclAnnual18.costBreakdown.find((l) => l.kind === "subscription");
    expect(mSub?.numberOfCharges).toBe(18);
    expect(aSub?.numberOfCharges).toBe(2);

    // Zero-priced subscription and quantity > 1 in advisor fact bundle + template formatting
    const { buildFactBundle } = await import(
      "../../src/application/advisor/fact-bundle-builder.js"
    );
    const { buildDeterministicExplanation } = await import(
      "../../src/domain/advisor/templates.js"
    );

    const syntheticAnalysis = {
      ...cclMonthly18,
      costBreakdown: cclMonthly18.costBreakdown.map((l) =>
        l.kind === "subscription"
          ? {
              ...l,
              baselineQuantity: 2,
              incrementalQuantity: 2,
              unitAmountMinor: 800,
              numberOfCharges: 18,
              baselineAmountMinor: 28800,
              incrementalAmountMinor: 28800,
            }
          : l
      ),
    };
    const bundle = buildFactBundle({
      analyses: [syntheticAnalysis],
      perspective: "incremental",
    });
    const subFact = bundle.find(
      (f): f is CostLineFact => f.kind === "cost_line" && f.role === "subscription"
    );
    expect(subFact?.quantity).toBe(2);
    expect(subFact?.chargeCount).toBe(18);

    const explained = buildDeterministicExplanation({
      intent: "explain_cost_drivers",
      catalogContext: "illustrative",
      horizonMonths: 18,
      currency: "USD",
      perspective: "incremental",
      facts: bundle,
      contextSignature: "sig-c4",
    });
    const itemSection = explained.sections.find((s) => s.heading === "Itemized Cost Drivers");
    expect(itemSection?.body).toContain("2 x $8.00/mo x 18 charges = $288.00");

    // Zero-priced subscription does not divide by zero
    const zeroAnalysis = {
      ...cclMonthly18,
      costBreakdown: cclMonthly18.costBreakdown.map((l) =>
        l.kind === "subscription"
          ? {
              ...l,
              unitAmountMinor: 0,
              numberOfCharges: 18,
              baselineAmountMinor: 0,
              incrementalAmountMinor: 0,
            }
          : l
      ),
    };
    const zeroBundle = buildFactBundle({
      analyses: [zeroAnalysis],
      perspective: "incremental",
    });
    const zeroFact = zeroBundle.find(
      (f): f is CostLineFact => f.kind === "cost_line" && f.role === "subscription"
    );
    expect(zeroFact?.chargeCount).toBe(18);
    expect(zeroFact?.amountMinor).toBe(0);
  });

  it("C5: Tapo microSD candidate reports class-level suitability uncertainty without false exact-model claim", async () => {
    const services = await setupNativeServices();
    const tapo = await services.analysisService.analyze({
      productId: "prod-comm-tapo-c120",
      horizonMonths: 36,
      currency: "USD",
      asOf: "2026-12-06T00:00:00Z",
      analysisMode: "verified",
      usageScenario: {
        usageProfile: "recorded_event_history",
        storagePreference: "local",
      },
    });
    expect(tapo.estimateEligibility).toBe("eligible");
    expect(tapo.featureFulfillment?.status).toBe("supported");
    const sdAlt = tapo.featureFulfillment?.storageAlternatives?.find(
      (a) => a.pathKind === "local"
    );
    expect(sdAlt).toBeDefined();
    expect(sdAlt?.notes).toMatch(/Class 10.*curated option/i);
    // Compatibility is not falsely marked as exact-model QVL verified
    expect(tapo.compatibility?.integrations.some((i) => i.status === "compatible" && i.targetId.includes("samsung"))).toBe(false);
  });
});
