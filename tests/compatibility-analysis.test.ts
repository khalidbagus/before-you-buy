import { beforeAll, describe, expect, it } from "vitest";
import { DEMO_CATALOG } from "../data/catalog/demo-catalog.js";
import { CompatibilityAnalysisService } from "../src/application/compatibility-analysis-service.js";
import { OwnershipAnalysisService } from "../src/application/ownership-analysis-service.js";
import { ProductComparisonService } from "../src/application/product-comparison-service.js";
import { RelateDatabaseHandle } from "../src/graph/database.js";
import { RelateGraphRepository } from "../src/graph/relate/relate-graph-repository.js";

describe("Graph-Backed Compatibility, Multi-Hop Requirements & Integrated Comparison (§21 E, F, G)", () => {
  let db: RelateDatabaseHandle;
  let repo: RelateGraphRepository;
  let compatService: CompatibilityAnalysisService;
  let ownershipService: OwnershipAnalysisService;
  let comparisonService: ProductComparisonService;

  beforeAll(async () => {
    db = RelateDatabaseHandle.open(":memory:");
    repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
    compatService = new CompatibilityAnalysisService(repo);
    ownershipService = new OwnershipAnalysisService(repo);
    comparisonService = new ProductComparisonService(ownershipService);
  });

  it("§21 E: discovers multi-hop technical requirements with full RequirementAssertion & Source provenance", async () => {
    const res = await compatService.analyze({
      productId: "prod-mattercam-outdoor",
      setupId: "setup-demo-home",
      integrations: [
        {
          targetId: "eco-apple-home",
          targetKind: "Ecosystem",
          featureScope: "matter_bridge_pairing",
          mandatory: true,
        },
      ],
      asOf: "2026-12-05T12:00:00Z",
      analysisMode: "illustrative",
    });

    expect(res.compatibility.status).toBe("compatible");
    expect(res.integrations[0].supportingAssertionIds).toEqual([
      "ca-mco-apple-home",
    ]);
    expect(res.integrations[0].sourceIds).toEqual(["src-demo-compat-v1"]);

    // Must discover req-ethernet-port inherited via Matter Bridge (hop 1)!
    const inheritedEth = res.requirements.find(
      (r) =>
        r.subjectProductId === "prod-matter-bridge" &&
        r.requirementId === "req-ethernet-port"
    );
    expect(inheritedEth).toBeDefined();
    expect(inheritedEth?.status).toBe("satisfied");
    expect(inheritedEth?.originatingPaths[0]?.nodeIds).toEqual([
      "prod-mattercam-outdoor",
      "prod-matter-bridge",
    ]);
    expect(inheritedEth?.dependencyAssertionIds).toEqual(["da-mco-bridge"]);
    expect(inheritedEth?.requirementAssertionIds).toEqual(["ra-mb-ethernet"]);
    expect(inheritedEth?.sourceIds).toEqual(["src-demo-catalog-v1"]);
  });

  it("§21 E: shared protocol (Matter) does not imply ecosystem compatibility", async () => {
    // MatterCam Indoor advertises SUPPORTS Matter, and Matter Bridge has ca-mb-matter,
    // yet MatterCam Indoor has NO Apple Home compatibility assertion -> unknown!
    const res = await compatService.analyze({
      productId: "prod-mattercam-indoor",
      setupId: "setup-demo-home",
      integrations: [
        {
          targetId: "eco-apple-home",
          targetKind: "Ecosystem",
          featureScope: "matter_bridge_pairing",
          mandatory: true,
        },
      ],
      asOf: "2026-12-05T12:00:00Z",
      analysisMode: "illustrative",
    });

    expect(res.advertisedSupports.protocols.map((p) => p.protocolId)).toContain(
      "proto-matter"
    );
    expect(res.integrations[0].status).toBe("unknown");
    expect(res.compatibility.status).toBe("unknown");
    expect(res.issues.map((i) => i.code)).toContain(
      "PROTOCOL_WITHOUT_COMPATIBILITY_EVIDENCE"
    );
  });

  it("§21 E: detects conflicting active compatibility assertions in Relate graph without picking a winner", async () => {
    const conflictDb = RelateDatabaseHandle.open(":memory:");
    const conflictRepo = new RelateGraphRepository(conflictDb);
    await conflictRepo.initializeSchema();
    await conflictRepo.seedCatalog(DEMO_CATALOG);

    // Inject conflicting negative assertion on CloudCam Lite + Google Home + voice_and_live_view
    await conflictDb.queryAsync(
      `MATCH (p:Product {productId: 'prod-cloudcam-lite'}),
             (e:Ecosystem {ecosystemId: 'eco-google-home'}),
             (s:Source {sourceId: 'src-demo-compat-v1'})
       CREATE (ca:CompatibilityAssertion {
         assertionId: 'ca-ccl-google-conflict',
         status: 'incompatible',
         verificationStatus: 'illustrative',
         scope: 'voice_and_live_view',
         region: 'US',
         firmwareRange: '*',
         validFrom: '2026-12-05T00:00:00Z',
         recordedAt: '2026-12-05T00:00:00Z',
         dataClassification: 'illustrative'
       })
       CREATE (p)-[:HAS_COMPATIBILITY_ASSERTION]->(ca)
       CREATE (ca)-[:ABOUT_TARGET]->(e)
       CREATE (ca)-[:SUPPORTED_BY]->(s)`
    );

    const svc = new CompatibilityAnalysisService(conflictRepo);
    const res = await svc.analyze({
      productId: "prod-cloudcam-lite",
      setupId: "setup-demo-home",
      integrations: [
        {
          targetId: "eco-google-home",
          targetKind: "Ecosystem",
          featureScope: "voice_and_live_view",
          mandatory: true,
        },
      ],
      asOf: "2026-12-05T12:00:00Z",
      analysisMode: "illustrative",
    });

    expect(res.integrations[0].status).toBe("unknown");
    expect(res.integrations[0].explanationCode).toBe("COMPATIBILITY_CONFLICT");
    expect(res.integrations[0].conflictingAssertionIds.sort()).toEqual([
      "ca-ccl-google-conflict",
      "ca-ccl-google-home",
    ]);
  });

  it("§21 F: TCO & Compatibility share custom setup identically and remain independent", async () => {
    const asOf = "2026-12-05T12:00:00Z";
    const integrated = await ownershipService.analyze({
      productId: "prod-cloudcam-lite",
      customSetup: {
        name: "Custom Apt With Hub",
        inventoryComplete: true,
        ownedProducts: [{ productId: "prod-proprietary-hub", quantity: 1 }],
        capabilities: {
          wifiBands: ["2.4 GHz"],
          ethernetPorts: 2,
          iosVersion: "17.0",
        },
      },
      integrations: [
        {
          targetId: "eco-google-home",
          targetKind: "Ecosystem",
          featureScope: "voice_and_live_view",
          mandatory: true,
        },
      ],
      includeCompatibility: true,
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });

    expect(integrated.baseline.totalMinor).toBe(40600);
    expect(integrated.incremental.totalMinor).toBe(36700);
    expect(integrated.compatibility?.compatibility.status).toBe("compatible");
    expect(integrated.compatibility?.readiness.status).toBe("ready");

    // Incomplete financial estimate (EUR) does NOT prevent compatibility!
    const eurWithCompat = await ownershipService.analyze({
      productId: "prod-cloudcam-lite",
      setupId: "setup-demo-home",
      integrations: [
        {
          targetId: "eco-google-home",
          targetKind: "Ecosystem",
          featureScope: "voice_and_live_view",
          mandatory: true,
        },
      ],
      includeCompatibility: true,
      horizonMonths: 36,
      currency: "EUR",
      asOf,
      analysisMode: "illustrative",
    });
    expect(eurWithCompat.baseline.status).toBe("currency_mismatch");
    expect(eurWithCompat.compatibility?.compatibility.status).toBe("compatible");

    // Incompatible product retains actual financial estimate!
    const incompatWithTco = await ownershipService.analyze({
      productId: "prod-cloudcam-lite",
      setupId: "setup-demo-home",
      integrations: [
        {
          targetId: "eco-apple-home",
          targetKind: "Ecosystem",
          featureScope: "homekit_secure_video",
          mandatory: true,
        },
      ],
      includeCompatibility: true,
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    });
    expect(incompatWithTco.baseline.totalMinor).toBe(40600);
    expect(incompatWithTco.incremental.totalMinor).toBe(36700);
    expect(incompatWithTco.compatibility?.compatibility.status).toBe("incompatible");
  });

  it("§21 G: comparison separates financial rankings from compatibility outcomes", async () => {
    const cmp = await comparisonService.compare({
      products: ["prod-localcam-pro", "prod-cloudcam-lite"],
      setupId: "setup-demo-home",
      integrations: [
        {
          targetId: "eco-google-home",
          targetKind: "Ecosystem",
          featureScope: "voice_and_live_view",
          mandatory: true,
        },
      ],
      includeCompatibility: true,
      horizonMonths: 36,
      currency: "USD",
      asOf: "2026-12-05T12:00:00Z",
      analysisMode: "illustrative",
    });

    // Financial ranking stays pure cost: LocalCam Pro (12900) < CloudCam Lite (40600 / 36700)
    expect(cmp.baselineRanking.ranked[0].productId).toBe("prod-localcam-pro");
    expect(cmp.baselineRanking.ranked[1].productId).toBe("prod-cloudcam-lite");

    // Compatibility summary shows LocalCam Pro is INCOMPATIBLE with Google Home voice_and_live_view
    expect(cmp.compatibilitySummary?.compatibleProductIds).toEqual([
      "prod-cloudcam-lite",
    ]);
    expect(cmp.compatibilitySummary?.incompatibleProductIds).toEqual([
      "prod-localcam-pro",
    ]);

    // Compatible-only financial ranking excludes incompatible LocalCam Pro
    expect(cmp.compatibleOnlyBaselineRanking?.ranked.map((r) => r.productId)).toEqual([
      "prod-cloudcam-lite",
    ]);
    expect(cmp.compatibleOnlyBaselineRanking?.excluded.map((e) => e.productId)).toEqual([
      "prod-localcam-pro",
    ]);
  });
});
