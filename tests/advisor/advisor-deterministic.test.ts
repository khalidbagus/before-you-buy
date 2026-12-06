import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COMMERCIAL_CATALOG } from "../../data/catalog/commercial/commercial-catalog.js";
import { DEMO_CATALOG } from "../../data/catalog/demo-catalog.js";
import { buildApp } from "../../src/api/app.js";
import { validateAdvisorGrounding } from "../../src/domain/advisor/validator.js";
import { RelateDatabaseHandle } from "../../src/graph/database.js";
import { RelateGraphRepository } from "../../src/graph/relate/relate-graph-repository.js";

describe("M7.0 Deterministic Graph-Grounded Purchase Advisor", () => {
  let db: RelateDatabaseHandle;
  let repo: RelateGraphRepository;
  let app: FastifyInstance;

  beforeAll(async () => {
    db = RelateDatabaseHandle.open(":memory:");
    repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    await repo.seedCatalog(COMMERCIAL_CATALOG);
    app = buildApp({ repo, logLevel: "silent" });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it("exposes read-only deterministic capabilities by default", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/advisor/capabilities",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mode).toBe("disabled");
    expect(body.llmAssistedAvailable).toBe(false);
    expect(body.readOnly).toBe(true);
    expect(body.supportedIntents).toContain("why_is_this_cheapest");
    expect(body.supportedIntents).toContain("counterfactual_setup_change");
  });

  it("explains why Tapo C120 is cheapest feature-eligible option under local storage and excludes Ring", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/advisor/explain",
      payload: {
        intent: "why_is_this_cheapest",
        productIds: [
          "prod-comm-ring-indoor-cam-2nd-gen",
          "prod-comm-tapo-c120",
          "prod-comm-eufycam-s330-addon",
        ],
        setupId: "setup-comm-starter-home",
        horizonMonths: 36,
        currency: "USD",
        perspective: "incremental",
        asOf: "2026-12-05T12:00:00Z",
        analysisMode: "verified",
        usageScenario: {
          usageProfile: "recorded_event_history",
          storagePreference: "local",
        },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mode).toBe("deterministic");
    expect(body.status).toBe("answered");
    expect(body.groundingCheck.passed).toBe(true);
    expect(body.headline).toContain("TP-Link Tapo C120");
    expect(body.headline).toContain("$116.98");
    expect(
      body.sections.some((s: { heading: string; body: string }) =>
        s.heading.includes("Excluded") && s.body.includes("Ring")
      )
    ).toBe(true);
    expect(body.citedFactIds.length).toBeGreaterThan(0);
    expect(body.citedSourceIds.length).toBeGreaterThan(0);
  });

  it("computes counterfactual setup savings without mutating Relate graph", async () => {
    const statsBefore = await repo.getCatalogStats("commercial");

    const res = await app.inject({
      method: "POST",
      url: "/api/advisor/explain",
      payload: {
        intent: "counterfactual_setup_change",
        productIds: ["prod-comm-eufycam-s330-addon"],
        setupId: "setup-comm-starter-home",
        hypotheticalSetupId: "setup-comm-existing-homebase3",
        horizonMonths: 36,
        currency: "USD",
        perspective: "incremental",
        asOf: "2026-12-05T12:00:00Z",
        analysisMode: "verified",
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe("answered");
    expect(body.groundingCheck.passed).toBe(true);
    expect(body.headline).toContain("$149.99");
    expect(body.sections[0].body).toContain("$369.98 -> $219.99");

    const statsAfter = await repo.getCatalogStats("commercial");
    expect(statsAfter).toEqual(statsBefore);
  });

  it("answers natural-language product questions and refuses out-of-scope trivia", async () => {
    const validAsk = await app.inject({
      method: "POST",
      url: "/api/advisor/ask",
      payload: {
        question: "What hardware or subscriptions are required for eufyCam S330?",
        productIds: ["prod-comm-eufycam-s330-addon"],
        setupId: "setup-comm-starter-home",
        horizonMonths: 36,
        currency: "USD",
        perspective: "incremental",
        asOf: "2026-12-05T12:00:00Z",
        analysisMode: "verified",
      },
    });
    expect(validAsk.statusCode).toBe(200);
    const validBody = validAsk.json();
    expect(validBody.intent).toBe("explain_hardware_or_subscription_dependency");
    expect(validBody.status).toBe("answered");
    expect(validBody.groundingCheck.passed).toBe(true);
    expect(validBody.sections[0].body).toContain("HomeBase 3");

    const outOfScope = await app.inject({
      method: "POST",
      url: "/api/advisor/ask",
      payload: {
        question: "What is the weather forecast in Tokyo tomorrow?",
        productIds: ["prod-comm-tapo-c120"],
        horizonMonths: 36,
        currency: "USD",
        perspective: "incremental",
      },
    });
    expect(outOfScope.statusCode).toBe(200);
    const refusal = outOfScope.json();
    expect(refusal.intent).toBe("unsupported_out_of_scope");
    expect(refusal.status).toBe("unsupported");
    expect(refusal.groundingCheck.passed).toBe(true);
  });

  it("validator rejects fabricated monetary numbers and unknown fact/source IDs", () => {
    const check = validateAdvisorGrounding({
      headline: "Special deal for $999.99!",
      sections: [
        {
          heading: "Fake",
          body: "Costs $42.00.",
          citedFactIds: ["fact-does-not-exist"],
          citedSourceIds: ["src-does-not-exist"],
        },
      ],
      citedFactIds: ["fact-does-not-exist"],
      citedSourceIds: ["src-does-not-exist"],
      facts: [],
    });
    expect(check.passed).toBe(false);
    expect(check.violations.length).toBeGreaterThanOrEqual(4);
  });
});
