import { describe, expect, it } from "vitest";
import { RelateDatabaseHandle } from "../../src/graph/database.js";
import { SCHEMA_CONSTRAINTS } from "../../src/graph/schema.js";
import { getMandatoryDependencies, getOptionalAddons } from "../../src/graph/queries/dependencies.js";
import { calculateTco } from "../../src/domain/ownership/tco-engine.js";
import type { NormalizedCostItem } from "../../src/domain/ownership/types.js";
import {
  seedW0FixtureGraph,
  W0_SCHEMA_CONSTRAINTS,
} from "../../experiments/relate-wasm/src/fixtures.js";

describe("M8-W0 Native Parity Reference", () => {
  it("matches the first 14 SCHEMA_CONSTRAINTS in src/graph/schema.ts (W0 baseline prior to W1 FeatureAssertion constraint)", () => {
    expect(W0_SCHEMA_CONSTRAINTS).toEqual(SCHEMA_CONSTRAINTS.slice(0, 14));
  });

  it("executes the W0 MatterCam fixture on native @relate/relate and computes 36m TCO = 21300", async () => {
    const db = RelateDatabaseHandle.open(":memory:");
    for (const c of W0_SCHEMA_CONSTRAINTS) {
      await db.queryAsync(
        `CREATE CONSTRAINT ${c.name} IF NOT EXISTS FOR (n:${c.label}) REQUIRE n.${c.property} IS UNIQUE`
      );
    }

    await seedW0FixtureGraph({
      execute: async (cypher, params) => {
        await db.queryAsync(cypher, (params ?? undefined) as Record<string, never> | undefined);
      },
    });

    const mandatory = await getMandatoryDependencies(db, "prod-mattercam-outdoor", 5);
    expect(mandatory.map((d) => ({ id: d.targetId, hop: d.hopDepth }))).toEqual([
      { id: "prod-matter-bridge", hop: 1 },
      { id: "prod-power-adapter", hop: 2 },
    ]);

    const optional = await getOptionalAddons(db, "prod-mattercam-outdoor");
    expect(optional.map((o) => o.targetId)).toEqual(["prod-weatherproof-mount"]);

    // Verify monetary 7900 offer
    const offerRes = await db.queryAsync(
      `MATCH (:Product {productId: 'prod-cloudcam-lite'})-[:HAS_OFFER]->(:Offer)-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)
       RETURN po.amountMinor AS amountMinor`
    );
    expect(Number(offerRes.rows[0].amountMinor)).toBe(7900);

    // Exercise pure TCO domain engine with MatterCam Outdoor + decoded mandatory deps
    const rootPriceRes = await db.queryAsync(
      `MATCH (:Product {productId: 'prod-mattercam-outdoor'})-[:HAS_OFFER]->(:Offer)-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)
       RETURN po.amountMinor AS amountMinor`
    );
    const depPricesRes = await db.queryAsync(
      `MATCH (p:Product)-[:HAS_OFFER]->(:Offer)-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)
       WHERE p.productId IN $ids
       RETURN p.productId AS productId, po.amountMinor AS amountMinor`,
      { ids: mandatory.map((m) => m.targetId) }
    );
    const priceMap = new Map<string, number>();
    for (const row of depPricesRes.rows) {
      priceMap.set(String(row.productId), Number(row.amountMinor));
    }

    const items: NormalizedCostItem[] = [
      {
        kind: "one_time",
        costId: "root-mattercam",
        targetKind: "Product",
        targetId: "prod-mattercam-outdoor",
        name: "MatterCam Outdoor",
        role: "purchase",
        unitAmountMinor: Number(rootPriceRes.rows[0].amountMinor),
        baselineQuantity: 1,
        incrementalQuantity: 1,
        alreadyOwnedQuantity: 0,
        provenance: {
          targetKind: "Product",
          targetId: "prod-mattercam-outdoor",
          dependencyAssertionId: null,
          offerId: "offer-mco-techmart",
          observationId: "obs-mco-techmart",
          sourceIds: ["src-w0-mattercam-catalog"],
          sourceUrls: [null],
          observedAt: "2026-11-15T12:00:00Z",
          currency: "USD",
          dataClassification: "illustrative",
        },
      },
      ...mandatory.map((m) => ({
        kind: "one_time" as const,
        costId: `dep-${m.targetId}`,
        targetKind: "Product" as const,
        targetId: m.targetId,
        name: m.targetName,
        role: "mandatory_hardware" as const,
        unitAmountMinor: priceMap.get(m.targetId) ?? 0,
        baselineQuantity: 1,
        incrementalQuantity: 1,
        alreadyOwnedQuantity: 0,
        provenance: {
          targetKind: "Product" as const,
          targetId: m.targetId,
          dependencyAssertionId: m.chain[m.chain.length - 1]?.assertionId ?? null,
          offerId: `offer-${m.targetId}`,
          observationId: `obs-${m.targetId}`,
          sourceIds: ["src-w0-mattercam-catalog"],
          sourceUrls: [null],
          observedAt: "2026-11-15T12:00:00Z",
          currency: "USD",
          dataClassification: "illustrative" as const,
        },
      })),
    ];

    const tco = calculateTco({
      horizonMonths: 36,
      currency: "USD",
      dataClassification: "illustrative",
      catalogCoverage: "complete_illustrative",
      costItems: items,
      resolverIssues: [],
      selectorIssues: [],
    });
    expect(tco.baseline.status).toBe("complete");
    expect(tco.baseline.totalMinor).toBe(21300);
  });
});
