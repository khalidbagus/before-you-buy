import assert from "node:assert/strict";
import { Database, RelateError, type NodeValue, type PathValue, type RelationshipValue } from "@relate/relate";
import { resolveDbPath } from "./config.js";

async function main(): Promise<void> {
  const dbPath = resolveDbPath(process.argv[2]);

  // Open persisted database from a fresh process (default read-write open to verify recovery + constraint check).
  const db = Database.open(dbPath);
  const conn = db.connect();

  // 1. Verify all seeded products survived process restart.
  const productsRes = conn.query(
    `MATCH (p:Product)
     RETURN p.canonicalId AS canonicalId, p.name AS name, p.category AS category, p.demoData AS demoData
     ORDER BY p.canonicalId`
  );
  assert.equal(productsRes.rows.length, 4, "Expected 4 persisted Product nodes");

  // 2. Verify all seeded REQUIRES relationships and their properties.
  const relsRes = conn.query(
    `MATCH (src:Product)-[r:REQUIRES]->(dst:Product)
     RETURN src.canonicalId AS fromId,
            dst.canonicalId AS toId,
            r.dependencyId AS dependencyId,
            r.mandatory AS mandatory,
            r.conditionCode AS conditionCode
     ORDER BY r.dependencyId`
  );
  assert.equal(relsRes.rows.length, 3, "Expected 3 persisted REQUIRES relationships");

  // 3. Multi-hop mandatory traversal with explicit max depth (1..5), excluding optional dependencies.
  const mandatoryTraversalRes = conn.query(
    `MATCH p = (root:Product {canonicalId: $rootId})-[:REQUIRES*1..5]->(dep:Product)
     WHERE ALL(rel IN relationships(p) WHERE rel.mandatory = true)
     RETURN dep.canonicalId AS canonicalId,
            dep.name AS name,
            length(p) AS hopDepth,
            [rel IN relationships(p) | {
              dependencyId: rel.dependencyId,
              mandatory: rel.mandatory,
              conditionCode: rel.conditionCode
            }] AS chain
     ORDER BY hopDepth ASC`,
    { rootId: "demo-cloudcam-lite" }
  );

  assert.equal(
    mandatoryTraversalRes.rows.length,
    2,
    "Mandatory traversal should return exactly 2 dependencies (Proprietary Hub, Power Adapter)"
  );
  assert.equal(mandatoryTraversalRes.rows[0].canonicalId, "demo-proprietary-hub");
  assert.equal(mandatoryTraversalRes.rows[0].hopDepth, 1);
  assert.equal(mandatoryTraversalRes.rows[1].canonicalId, "demo-power-adapter");
  assert.equal(mandatoryTraversalRes.rows[1].hopDepth, 2);

  // 4. Unfiltered multi-hop traversal (1..5) to verify optional dependency is reachable when not filtered.
  const allTraversalRes = conn.query(
    `MATCH p = (root:Product {canonicalId: $rootId})-[:REQUIRES*1..5]->(dep:Product)
     RETURN dep.canonicalId AS canonicalId,
            dep.name AS name,
            length(p) AS hopDepth,
            ALL(rel IN relationships(p) WHERE rel.mandatory = true) AS allMandatory
     ORDER BY hopDepth ASC, canonicalId ASC`,
    { rootId: "demo-cloudcam-lite" }
  );
  assert.equal(
    allTraversalRes.rows.length,
    3,
    "Unfiltered traversal should include optional dependency Weatherproof Wall Mount"
  );

  // 5. Verify queryAsync() works across persisted store.
  const asyncRes = await conn.queryAsync(
    `MATCH (p:Product {canonicalId: $id}) RETURN p.name AS name`,
    { id: "demo-cloudcam-lite" }
  );
  assert.equal(asyncRes.single().name, "CloudCam Lite");

  // 6. Verify uniqueness constraint persists and rejects duplicate canonicalId.
  let constraintErrorCode: string | null = null;
  let constraintEnforced = false;
  try {
    conn.query(
      `CREATE (:Product {
        canonicalId: $canonicalId,
        name: 'Duplicate CloudCam Lite',
        category: 'smart_camera',
        demoData: true,
        dataLabel: 'FICTIONAL_DEMO'
      })`,
      { canonicalId: "demo-cloudcam-lite" }
    );
  } catch (err) {
    if (err instanceof RelateError) {
      constraintEnforced = true;
      constraintErrorCode = err.code;
    } else {
      throw err;
    }
  }
  assert.equal(constraintEnforced, true, "Duplicate canonicalId must be rejected by uniqueness constraint");

  // 7. Verify graph() extraction returns typed nodes & relationships.
  const pathGraph = conn
    .query(
      `MATCH p = (:Product {canonicalId: 'demo-cloudcam-lite'})-[:REQUIRES*1..5]->(:Product)
       WHERE ALL(rel IN relationships(p) WHERE rel.mandatory = true)
       RETURN p`
    )
    .graph();
  const nodeNames = pathGraph.nodes.map((n: NodeValue) => n.properties.name);
  const relIds = pathGraph.relationships.map((r: RelationshipValue) => r.properties.dependencyId);
  assert.equal(pathGraph.nodes.length, 3);
  assert.equal(pathGraph.relationships.length, 2);

  // Sanity check PathValue type import is exercised
  const firstPath = conn
    .query(
      `MATCH p = (:Product {canonicalId: 'demo-cloudcam-lite'})-[:REQUIRES*2..2]->(:Product)
       RETURN p`
    )
    .single().p as PathValue;
  assert.equal(firstPath.length, 5, "2-hop path alternates [node, rel, node, rel, node]");

  console.log(
    JSON.stringify(
      {
        step: "verify",
        status: "ok",
        dbPath,
        pid: process.pid,
        persistedProducts: productsRes.rows,
        persistedRelationships: relsRes.rows,
        mandatoryTraversal: mandatoryTraversalRes.rows,
        unfilteredTraversalCount: allTraversalRes.rows.length,
        asyncQueryName: asyncRes.single().name,
        constraintEnforced,
        constraintErrorCode,
        graphSummary: { nodeNames, relIds },
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exitCode = 1;
});
