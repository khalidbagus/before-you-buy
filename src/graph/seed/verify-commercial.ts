import assert from "node:assert/strict";
import { COMMERCIAL_CATALOG } from "../../../data/catalog/commercial/commercial-catalog.js";
import { COMMERCIAL_EVIDENCE_LEDGER } from "../../../data/catalog/commercial/evidence-ledger.js";
import { RelateDatabaseHandle } from "../database.js";
import { RelateGraphRepository } from "../relate/relate-graph-repository.js";
import { resolveCatalogDbPath } from "./catalog.js";

async function main(): Promise<void> {
  const dbPath = resolveCatalogDbPath(process.argv[2]);
  const db = RelateDatabaseHandle.open(dbPath, { readOnly: true });
  const repo = new RelateGraphRepository(db);

  // 1. Check commercial subgraph node counts cleanly without disturbing illustrative catalog.
  const stats = await repo.getCatalogStats("commercial");
  assert.equal(stats.nodesByLabel.Product, COMMERCIAL_CATALOG.products.length);
  assert.equal(stats.nodesByLabel.Offer, COMMERCIAL_CATALOG.offers.length);
  assert.equal(stats.nodesByLabel.Merchant, COMMERCIAL_CATALOG.merchants.length);
  assert.equal(stats.nodesByLabel.Subscription, COMMERCIAL_CATALOG.subscriptions.length);
  assert.equal(stats.nodesByLabel.Requirement, COMMERCIAL_CATALOG.requirements.length);
  assert.equal(stats.nodesByLabel.Ecosystem, COMMERCIAL_CATALOG.ecosystems.length);
  assert.equal(stats.nodesByLabel.Protocol, COMMERCIAL_CATALOG.protocols.length);
  assert.equal(stats.nodesByLabel.Source, COMMERCIAL_CATALOG.sources.length);
  assert.equal(
    stats.nodesByLabel.DependencyAssertion,
    COMMERCIAL_CATALOG.dependencies.length
  );
  assert.equal(
    stats.nodesByLabel.CompatibilityAssertion,
    COMMERCIAL_CATALOG.compatibilityAssertions.length
  );
  assert.equal(
    stats.nodesByLabel.RequirementAssertion,
    COMMERCIAL_CATALOG.requirementAssertions.length
  );
  assert.equal(
    stats.nodesByLabel.FeatureAssertion,
    COMMERCIAL_CATALOG.featureAssertions?.length ?? 0
  );
  assert.equal(stats.nodesByLabel.UserSetup, COMMERCIAL_CATALOG.userSetups.length);

  // 2. Verify all commercial PriceObservations use USD, verified dataClassification, and valid HTTPS evidence URLs.
  const commProducts = await repo.listProducts({ catalogContext: "commercial" });
  assert.equal(commProducts.length, COMMERCIAL_CATALOG.products.length);
  for (const prod of commProducts) {
    assert.equal(prod.catalogContext, "commercial");
    assert.equal(prod.dataClassification, "verified");
    const offers = await repo.getOffers(prod.productId);
    assert.ok(offers.length >= 1, `Expected offers for ${prod.productId}`);
    for (const o of offers) {
      assert.ok(o.priceObservations.length >= 1);
      for (const po of o.priceObservations) {
        assert.equal(po.observation.currency, "USD");
        assert.equal(po.observation.dataClassification, "verified");
        assert.ok(
          po.source.url && po.source.url.startsWith("https://"),
          `Commercial source '${po.source.sourceId}' must cite verified HTTPS URL`
        );
      }
    }
  }

  // 3. Verify commercial dependency chains & HomeBase 3 requirement.
  const eufyDeps = await repo.getMandatoryDependencies("prod-comm-eufycam-s330-addon", 5);
  assert.deepEqual(
    eufyDeps.map((d) => ({ targetId: d.targetId, hopDepth: d.hopDepth })),
    [{ targetId: "prod-comm-eufy-homebase-3", hopDepth: 1 }]
  );

  const ringPaths = await repo.getDependencyPaths(
    "prod-comm-ring-indoor-cam-2nd-gen",
    5
  );
  assert.deepEqual(
    ringPaths.map((p) => ({
      targetId: p.nodes[p.nodes.length - 1]?.id,
      conditionCode: p.edges[0]?.conditionCode,
    })),
    [
      {
        targetId: "sub-comm-ring-home-basic",
        conditionCode: "RECORDED_EVENT_HISTORY_CLOUD_ONLY",
      },
    ]
  );

  const tapoPaths = await repo.getDependencyPaths("prod-comm-tapo-c120", 5);
  assert.deepEqual(
    tapoPaths
      .map((p) => ({
        targetId: p.nodes[p.nodes.length - 1]?.id,
        conditionCode: p.edges[0]?.conditionCode,
      }))
      .sort((a, b) => String(a.targetId).localeCompare(String(b.targetId))),
    [
      {
        targetId: "prod-comm-samsung-pro-endurance-128gb",
        conditionCode: "RECORDED_EVENT_HISTORY_LOCAL",
      },
      {
        targetId: "sub-comm-tapo-care-basic",
        conditionCode: "RECORDED_EVENT_HISTORY_CLOUD",
      },
    ]
  );

  // 4. Verify evidence ledger count & strict context isolation from illustrative setups.
  assert.equal(COMMERCIAL_EVIDENCE_LEDGER.length, COMMERCIAL_CATALOG.sources.length);
  const setupOptions = await repo.getSetupOptions({ catalogContext: "commercial" });
  assert.equal(setupOptions.seededSetups.length, COMMERCIAL_CATALOG.userSetups.length);
  assert.ok(
    setupOptions.seededSetups.every((s) => s.setupId.startsWith("setup-comm-"))
  );

  console.log(
    JSON.stringify(
      {
        step: "verify:commercial",
        status: "ok",
        readOnly: true,
        dbPath,
        pid: process.pid,
        stats,
        checksPassed: 4,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("Read-only commercial verification failed:", err);
  process.exitCode = 1;
});
