import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { RelateError } from "@relate/relate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_CATALOG } from "../data/catalog/demo-catalog.js";
import { RelateDatabaseHandle } from "../src/graph/database.js";
import { SCHEMA_CONSTRAINTS } from "../src/graph/schema.js";
import { RelateGraphRepository } from "../src/graph/relate/relate-graph-repository.js";

function runTsScript(args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", ...args], {
    encoding: "utf8",
  });
}

describe("BeforeYouBuy M2 Canonical Graph & Catalog", () => {
  let db: RelateDatabaseHandle;
  let repo: RelateGraphRepository;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    db = RelateDatabaseHandle.open(":memory:");
    repo = new RelateGraphRepository(db);
    await repo.initializeSchema();
    await repo.seedCatalog(DEMO_CATALOG);
  });

  afterAll(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("1. initializes schema idempotently across repeated calls", async () => {
    const first = await repo.initializeSchema();
    const second = await repo.initializeSchema();

    const expectedCount = SCHEMA_CONSTRAINTS.length;
    expect(first.constraintsExecuted).toBe(expectedCount);
    expect(second.constraintsExecuted).toBe(expectedCount);
    expect(second.activeConstraints).toHaveLength(expectedCount);
  });

  it("2. enforces Product unique constraint on productId", async () => {
    let caught: unknown = null;
    try {
      await db.queryAsync(
        `CREATE (:Product {productId: $productId, name: 'Duplicate Product'})`,
        { productId: "prod-cloudcam-lite" }
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(RelateError);
    expect((caught as RelateError).code).toBe(
      "Neo.ClientError.Schema.ConstraintValidationFailed"
    );
  });

  it("3. enforces Offer unique constraint on offerId", async () => {
    let caught: unknown = null;
    try {
      await db.queryAsync(
        `CREATE (:Offer {offerId: $offerId, sellerSku: 'DUP-SKU'})`,
        { offerId: "offer-ccl-homedirect" }
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(RelateError);
    expect((caught as RelateError).code).toBe(
      "Neo.ClientError.Schema.ConstraintValidationFailed"
    );
  });

  it("4 & 5 & 6. retrieves multiple offers, merchants, integer minor prices, and source provenance", async () => {
    const product = await repo.getProduct("prod-cloudcam-lite");
    expect(product).not.toBeNull();
    expect(product?.name).toBe("CloudCam Lite");
    expect(product?.dataClassification).toBe("illustrative");

    const offers = await repo.getOffers("prod-cloudcam-lite");
    expect(offers).toHaveLength(2);

    const merchantNames = offers.map((o) => o.merchant.name).sort();
    expect(merchantNames).toEqual(["HomeDirect Demo", "TechMart Demo"]);

    const amounts = offers
      .flatMap((o) => o.priceObservations.map((p) => p.observation.amountMinor))
      .sort((a, b) => a - b);
    expect(amounts).toEqual([7900, 8400]);

    for (const o of offers) {
      for (const po of o.priceObservations) {
        expect(Number.isSafeInteger(po.observation.amountMinor)).toBe(true);
        expect(po.observation.currency).toBe("USD");
        expect(po.source.sourceId).toBe("src-demo-catalog-v1");
        expect(po.source.sourceType).toBe("synthetic_demo");
        expect(po.source.url).toBeNull();
      }
    }
  });

  it("7. executes bounded multi-hop mandatory dependency traversal", async () => {
    const matterDeps = await repo.getMandatoryDependencies(
      "prod-mattercam-outdoor",
      5
    );
    expect(
      matterDeps.map((d) => ({
        targetKind: d.targetKind,
        targetId: d.targetId,
        hopDepth: d.hopDepth,
      }))
    ).toEqual([
      { targetKind: "Product", targetId: "prod-matter-bridge", hopDepth: 1 },
      { targetKind: "Product", targetId: "prod-power-adapter", hopDepth: 2 },
    ]);

    const batteryDeps = await repo.getMandatoryDependencies(
      "prod-secureview-battery",
      5
    );
    expect(
      batteryDeps.map((d) => ({ targetKind: d.targetKind, targetId: d.targetId, hopDepth: d.hopDepth }))
    ).toEqual([
      { targetKind: "CostItem", targetId: "cost-replacement-battery", hopDepth: 1 },
      { targetKind: "Product", targetId: "prod-zigbee-bridge", hopDepth: 1 },
      { targetKind: "Product", targetId: "prod-power-adapter", hopDepth: 2 },
    ]);
  });

  it("8 & 9. excludes optional addons from mandatory traversal and retrieves them separately", async () => {
    const cloudCamMandatory = await repo.getMandatoryDependencies(
      "prod-cloudcam-lite",
      5
    );
    expect(cloudCamMandatory.map((d) => d.targetId).sort()).toEqual([
      "prod-proprietary-hub",
      "sub-cloud-basic",
    ]);

    const cloudCamAddons = await repo.getOptionalAddons("prod-cloudcam-lite");
    expect(cloudCamAddons).toHaveLength(1);
    expect(cloudCamAddons[0]).toMatchObject({
      targetKind: "Product",
      targetId: "prod-weatherproof-mount",
      mandatory: false,
      conditionCode: "OPTIONAL_OUTDOOR_MOUNT",
    });

    const localCamMandatory = await repo.getMandatoryDependencies(
      "prod-localcam-pro",
      5
    );
    expect(localCamMandatory).toHaveLength(0);

    const localCamAddons = await repo.getOptionalAddons("prod-localcam-pro");
    expect(localCamAddons.map((a) => a.targetId).sort()).toEqual([
      "prod-microsd-128gb",
      "prod-weatherproof-mount",
    ]);
  });

  it("10. identifies shared mandatory dependencies between two products", async () => {
    const sharedHub = await repo.getSharedDependencies(
      "prod-cloudcam-lite",
      "prod-cloudcam-outdoor",
      5
    );
    expect(sharedHub).toEqual([
      {
        targetKind: "Product",
        targetId: "prod-proprietary-hub",
        targetName: "Proprietary Hub",
        leftHopDepth: 1,
        rightHopDepth: 1,
      },
    ]);

    const sharedMatter = await repo.getSharedDependencies(
      "prod-mattercam-outdoor",
      "prod-mattercam-indoor",
      5
    );
    expect(sharedMatter).toEqual([
      {
        targetKind: "Product",
        targetId: "prod-matter-bridge",
        targetName: "Matter Bridge",
        leftHopDepth: 1,
        rightHopDepth: 1,
      },
      {
        targetKind: "Product",
        targetId: "prod-power-adapter",
        targetName: "Power Adapter",
        leftHopDepth: 2,
        rightHopDepth: 2,
      },
    ]);
  });

  it("11. retrieves mandatory and optional subscription dependencies with prices", async () => {
    const cloudCamSubs = await repo.getSubscriptions("prod-cloudcam-lite");
    expect(cloudCamSubs).toHaveLength(1);
    expect(cloudCamSubs[0].subscription.name).toBe("Cloud Basic");
    expect(cloudCamSubs[0].mandatory).toBe(true);
    expect(cloudCamSubs[0].priceObservations[0]?.observation.amountMinor).toBe(800);

    const secureView2kSubs = await repo.getSubscriptions("prod-secureview-2k");
    expect(secureView2kSubs).toHaveLength(1);
    expect(secureView2kSubs[0].subscription.name).toBe("Cloud Basic");
    expect(secureView2kSubs[0].mandatory).toBe(false);
  });

  it("12. retrieves technical requirements for a product", async () => {
    const reqs = await repo.getRequirements("prod-cloudcam-lite");
    expect(reqs.map((r) => r.requirement.requirementId)).toEqual([
      "req-mobile-os-ios16",
      "req-wifi-24ghz",
    ]);
    expect(reqs.every((r) => r.mandatory)).toBe(true);
  });

  it("13. retrieves compatibility assertions with sources and never stores 'unknown'", async () => {
    const compat = await repo.getCompatibilityAssertions("prod-cloudcam-lite");
    expect(compat).toHaveLength(2);
    expect(
      compat.map((c) => ({ targetId: c.targetId, status: c.assertion.status }))
    ).toEqual([
      { targetId: "eco-apple-home", status: "incompatible" },
      { targetId: "eco-google-home", status: "compatible" },
    ]);
    for (const item of compat) {
      expect(["compatible", "incompatible"]).toContain(item.assertion.status);
      expect(item.sources.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("14. maintains dependency assertion-to-edge consistency and full product evidence", async () => {
    const check = await db.queryAsync(
      `MATCH (p:Product)-[:HAS_DEPENDENCY_ASSERTION]->(da:DependencyAssertion)-[:ABOUT_TARGET]->(t)
       OPTIONAL MATCH (p)-[req:REQUIRES {assertionId: da.assertionId, dependencyId: da.dependencyId}]->(t)
       OPTIONAL MATCH (p)-[opt:OPTIONAL_ADDON {assertionId: da.assertionId, dependencyId: da.dependencyId}]->(t)
       RETURN da.assertionId AS assertionId,
              da.dependencyType AS dependencyType,
              req IS NOT NULL AS hasReq,
              opt IS NOT NULL AS hasOpt`
    );
    expect(check.rows).toHaveLength(DEMO_CATALOG.dependencies.length);
    for (const row of check.rows) {
      if (row.dependencyType === "required") {
        expect(row.hasReq).toBe(true);
        expect(row.hasOpt).toBe(false);
      } else {
        expect(row.hasOpt).toBe(true);
        expect(row.hasReq).toBe(false);
      }
    }

    const evidence = await repo.getEvidenceForProduct("prod-cloudcam-lite");
    expect(evidence.priceEvidence).toHaveLength(3); // 2 offer prices + 1 Cloud Basic subscription price
    expect(evidence.dependencyEvidence).toHaveLength(3);
    expect(evidence.compatibilityEvidence).toHaveLength(2);
  });

  it("15. seeds the catalog idempotently without duplicating nodes or relationships", async () => {
    const before = await repo.getCatalogStats();
    const secondRun = await repo.seedCatalog(DEMO_CATALOG);
    const after = secondRun.stats;

    expect(after.totalNodes).toBe(before.totalNodes);
    expect(after.totalRelationships).toBe(before.totalRelationships);
    expect(after.nodesByLabel).toEqual(before.nodesByLabel);
    expect(after.relationshipsByType).toEqual(before.relationshipsByType);
  });

  it("16 & 17. persists across separate processes and passes read-only verification", () => {
    const testDbDir = path.resolve(process.cwd(), ".relate-db/test-m2-persist");
    tempDirs.push(testDbDir);
    fs.rmSync(testDbDir, { recursive: true, force: true });

    const seedProc = runTsScript(["src/graph/seed/seed.ts", testDbDir]);
    expect(seedProc.status).toBe(0);
    const seedOut = JSON.parse(seedProc.stdout) as {
      step: string;
      status: string;
      pid: number;
      activeConstraintsCount: number;
      stats: { totalNodes: number; totalRelationships: number };
    };
    expect(seedOut.step).toBe("seed:catalog");
    expect(seedOut.status).toBe("ok");
    expect(seedOut.activeConstraintsCount).toBe(SCHEMA_CONSTRAINTS.length);

    const verifyProc = runTsScript(["src/graph/seed/verify.ts", testDbDir]);
    expect(verifyProc.status).toBe(0);
    const verifyOut = JSON.parse(verifyProc.stdout) as {
      step: string;
      status: string;
      readOnly: boolean;
      pid: number;
      checksPassed: number;
      stats: { totalNodes: number; totalRelationships: number };
    };
    expect(verifyOut.step).toBe("verify:catalog");
    expect(verifyOut.status).toBe("ok");
    expect(verifyOut.readOnly).toBe(true);
    expect(verifyOut.pid).not.toBe(seedOut.pid);
    expect(verifyOut.checksPassed).toBe(12);
    expect(verifyOut.stats).toEqual(seedOut.stats);
  });

  it("18. projects product neighborhood via result.graph() for Cytoscape.js", async () => {
    const projection = await repo.getProductGraph("prod-mattercam-outdoor", 5);

    expect(projection.nodes.length).toBeGreaterThanOrEqual(5);
    expect(projection.relationships.length).toBeGreaterThanOrEqual(4);

    const productIds = projection.nodes
      .filter((n) => n.labels.includes("Product"))
      .map((n) => n.properties.productId);
    expect(productIds).toContain("prod-mattercam-outdoor");
    expect(productIds).toContain("prod-matter-bridge");
    expect(productIds).toContain("prod-power-adapter");

    for (const rel of projection.relationships) {
      expect(typeof rel.elementId).toBe("string");
      expect(typeof rel.type).toBe("string");
      expect(typeof rel.startElementId).toBe("string");
      expect(typeof rel.endElementId).toBe("string");
    }
  });
});
