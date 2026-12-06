import assert from "node:assert/strict";
import { RelateDatabaseHandle } from "../database.js";
import { RelateGraphRepository } from "../relate/relate-graph-repository.js";
import { SCHEMA_CONSTRAINTS } from "../schema.js";
import { DEMO_CATALOG, resolveCatalogDbPath } from "./catalog.js";

async function main(): Promise<void> {
  const dbPath = resolveCatalogDbPath(process.argv[2]);

  // Open strictly read-only after the writable seed process has exited.
  const db = RelateDatabaseHandle.open(dbPath, { readOnly: true });
  const repo = new RelateGraphRepository(db);

  // 1 & 2. Check illustrative node & relationship counts strictly isolated from commercial subgraph.
  const stats = await repo.getCatalogStats("illustrative");
  assert.equal(stats.nodesByLabel.Product, DEMO_CATALOG.products.length);
  assert.equal(stats.nodesByLabel.Offer, DEMO_CATALOG.offers.length);
  assert.equal(stats.nodesByLabel.Merchant, DEMO_CATALOG.merchants.length);
  assert.equal(stats.nodesByLabel.Subscription, DEMO_CATALOG.subscriptions.length);
  assert.equal(stats.nodesByLabel.CostItem, DEMO_CATALOG.costItems.length);
  assert.equal(stats.nodesByLabel.Requirement, DEMO_CATALOG.requirements.length);
  assert.equal(stats.nodesByLabel.Ecosystem, DEMO_CATALOG.ecosystems.length);
  assert.equal(stats.nodesByLabel.Protocol, DEMO_CATALOG.protocols.length);
  assert.equal(stats.nodesByLabel.Source, DEMO_CATALOG.sources.length);
  assert.equal(
    stats.nodesByLabel.DependencyAssertion,
    DEMO_CATALOG.dependencies.length
  );
  assert.equal(
    stats.nodesByLabel.CompatibilityAssertion,
    DEMO_CATALOG.compatibilityAssertions.length
  );
  assert.equal(
    stats.nodesByLabel.RequirementAssertion,
    DEMO_CATALOG.requirementAssertions.length
  );
  assert.equal(stats.nodesByLabel.UserSetup, DEMO_CATALOG.userSetups.length);

  // 3. Check unique constraint metadata survived restart.
  const constraints = await db.queryAsync("SHOW CONSTRAINTS");
  assert.equal(
    constraints.rows.length,
    SCHEMA_CONSTRAINTS.length,
    `Expected all ${SCHEMA_CONSTRAINTS.length} unique constraints`
  );

  // 4 & 5 & 6. Product -> Offer -> Merchant -> PriceObservation -> Source provenance.
  const cloudCamOffers = await repo.getOffers("prod-cloudcam-lite");
  assert.equal(cloudCamOffers.length, 2, "CloudCam Lite should have 2 offers");
  for (const entry of cloudCamOffers) {
    assert.ok(entry.merchant.merchantId.length > 0);
    assert.ok(entry.priceObservations.length >= 1);
    for (const po of entry.priceObservations) {
      assert.ok(Number.isSafeInteger(po.observation.amountMinor));
      assert.equal(po.source.sourceId, "src-demo-catalog-v1");
    }
  }

  // 7. DependencyAssertion-to-edge consistency across illustrative catalog.
  const consistencyRes = await db.queryAsync(
    `MATCH (p:Product)-[:HAS_DEPENDENCY_ASSERTION]->(da:DependencyAssertion)-[:ABOUT_TARGET]->(t)
     WHERE COALESCE(p.catalogContext, 'illustrative') = 'illustrative'
     OPTIONAL MATCH (p)-[req:REQUIRES {assertionId: da.assertionId}]->(t)
     OPTIONAL MATCH (p)-[opt:OPTIONAL_ADDON {assertionId: da.assertionId}]->(t)
     RETURN da.assertionId AS assertionId,
            da.dependencyType AS dependencyType,
            req IS NOT NULL AS hasRequires,
            opt IS NOT NULL AS hasOptional`
  );
  assert.equal(
    consistencyRes.rows.length,
    DEMO_CATALOG.dependencies.length,
    "Every dependency assertion must link product and target"
  );
  for (const row of consistencyRes.rows) {
    if (row.dependencyType === "required") {
      assert.equal(row.hasRequires, true, `Missing REQUIRES edge for ${String(row.assertionId)}`);
      assert.equal(row.hasOptional, false);
    } else {
      assert.equal(row.hasOptional, true, `Missing OPTIONAL_ADDON edge for ${String(row.assertionId)}`);
      assert.equal(row.hasRequires, false);
    }
  }

  // 8. Compatibility assertion provenance.
  const compat = await repo.getCompatibilityAssertions("prod-cloudcam-lite");
  assert.equal(compat.length, 2);
  for (const item of compat) {
    assert.ok(item.sources.length >= 1);
  }

  // 9. Multi-hop mandatory traversal (MatterCam Outdoor -> Matter Bridge -> Power Adapter).
  const matterMandatory = await repo.getMandatoryDependencies(
    "prod-mattercam-outdoor",
    5
  );
  assert.deepEqual(
    matterMandatory.map((d) => ({ targetId: d.targetId, hopDepth: d.hopDepth })),
    [
      { targetId: "prod-matter-bridge", hopDepth: 1 },
      { targetId: "prod-power-adapter", hopDepth: 2 },
    ]
  );

  // 10. Optional dependency separation on CloudCam Lite.
  const cloudCamMandatory = await repo.getMandatoryDependencies("prod-cloudcam-lite", 5);
  assert.deepEqual(
    cloudCamMandatory.map((d) => d.targetId).sort(),
    ["prod-proprietary-hub", "sub-cloud-basic"]
  );
  const cloudCamOptional = await repo.getOptionalAddons("prod-cloudcam-lite");
  assert.deepEqual(
    cloudCamOptional.map((d) => d.targetId),
    ["prod-weatherproof-mount"]
  );

  // 11. Shared dependency retrieval (CloudCam Lite & CloudCam Outdoor share Proprietary Hub).
  const sharedHub = await repo.getSharedDependencies(
    "prod-cloudcam-lite",
    "prod-cloudcam-outdoor",
    5
  );
  assert.deepEqual(
    sharedHub.map((s) => s.targetId),
    ["prod-proprietary-hub"]
  );

  // 12. Graph projection via result.graph().
  const graph = await repo.getProductGraph("prod-mattercam-outdoor", 5);
  assert.ok(graph.nodes.length >= 3);
  assert.ok(graph.relationships.length >= 2);

  console.log(
    JSON.stringify(
      {
        step: "verify:catalog",
        status: "ok",
        readOnly: true,
        dbPath,
        pid: process.pid,
        constraintsVerified: constraints.rows.length,
        stats,
        checksPassed: 12,
        sampleMultiHop: matterMandatory.map((m) => ({
          targetId: m.targetId,
          hopDepth: m.hopDepth,
        })),
        sampleSharedDependencies: sharedHub,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("Read-only catalog verification failed:", err);
  process.exitCode = 1;
});
