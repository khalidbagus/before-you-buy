# M8-W0 Cypher Query Compatibility & Result Envelopes

All queries below were executed in **real Chromium (`159.0.8154.6`)** against the production static build of `experiments/relate-wasm` (`@relate/relate-wasm@1.5.0`) and compared against native `@relate/relate@1.5.0`.

---

## 1. Representative Query Compatibility Matrix

| Query Purpose | Cypher (Summary) | Native Result | WASM Result | Semantic Parity |
|---|---|---|---|---|
| **F2: Parameterized types & `7900` / `MAX_SAFE_INTEGER`** | `RETURN $str, $intVal (7900), $boolVal, $nullVal, $listVal, $mapVal, $maxSafe` | Exact values | `7900`, `9007199254740991`, `true`, `null`, list, map | **PASS** |
| **F3: 14 Schema Constraints + Idempotency** | `CREATE CONSTRAINT ... IF NOT EXISTS FOR (n:Label) REQUIRE n.prop IS UNIQUE` | 14 active constraints | 14 active constraints; 2nd run `error: null` | **PASS** |
| **F3: Duplicate Product Rejection** | `CREATE (p:Product {productId: 'prod-dup-test', name: 'Dup 2'})` | Rejected | Rejected: `ConstraintValidationFailed: product_product_id_unique` | **PASS** |
| **F3: FeatureAssertion Uniqueness Probe** | 2 `FeatureAssertion` nodes with same `assertionId` | Allowed (no constraint in `schema.ts`) | Allowed (`cnt = 2`) | **PASS** (backlog item K confirmed) |
| **F5: Bounded Mandatory Traversal (`getMandatoryDependencies`)** | `MATCH p = (root:Product {productId: $productId})-[:REQUIRES*1..5]->(target) WHERE ALL(rel IN relationships(p) WHERE rel.mandatory = true) ...` | `prod-matter-bridge` (1), `prod-power-adapter` (2) | `prod-matter-bridge` (1), `prod-power-adapter` (2) | **PASS** |
| **F5: Unflattened Paths (`getDependencyPaths`)** | `MATCH p = (root:Product {productId: $productId})-[:REQUIRES*1..6]->(target) RETURN p` | 2 paths (hopDepth 1, 2) | 2 paths (hopDepth 1, 2); `hasCycle: false` | **PASS** |
| **F5: Mutated 3rd-Hop Fixture** | Added `Power Adapter -[:REQUIRES]-> Surge Protector` | N/A (WASM responsiveness test) | 3 targets returned (`prod-surge-protector` at hop 3) | **PASS** |
| **F7: Offer & Price (`7900`)** | `MATCH (p:Product)-[:HAS_OFFER]->(o)-[:SOLD_BY]->(m), (o)-[:HAS_PRICE_OBSERVATION]->(po)-[:SUPPORTED_BY]->(s)` | `amountMinor: 7900` | `amountMinor: 7900` | **PASS** |
| **F7: Optional Addon Exclusion** | `MATCH (root)-[r:OPTIONAL_ADDON]->(target)` | `prod-weatherproof-mount` | `prod-weatherproof-mount` (excluded from mandatory) | **PASS** |
| **F7: Dependency Assertions** | `MATCH (p:Product)-[:HAS_DEPENDENCY_ASSERTION]->(da)-[:ABOUT_TARGET]->(target), (da)-[:SUPPORTED_BY]->(s) WHERE p.productId IN $productIds` | 3 rows | 3 rows | **PASS** |
| **F7: Compatibility Assertions** | `MATCH (p)-[:HAS_COMPATIBILITY_ASSERTION]->(ca)-[:ABOUT_TARGET]->(t), (ca)-[:SUPPORTED_BY]->(s)` | 1 row | 1 row | **PASS** |
| **F7: Requirements + Optional Assertions** | `MATCH (p)-[hr:HAS_REQUIREMENT]->(req) OPTIONAL MATCH ...` | 1 row | 1 row | **PASS** |
| **F7: Feature Assertions** | `MATCH (p)-[:HAS_FEATURE_ASSERTION]->(fa)-[:SUPPORTED_BY]->(s)` | 1 row | 1 row | **PASS** |
| **F7: UserSetup + `collect(DISTINCT ...)`** | `MATCH (u:UserSetup) OPTIONAL MATCH ... RETURN u, collect(DISTINCT ...)` | 1 row with lists | 1 row with lists | **PASS** |
| **F6: Graph Projection (`getProductGraph`)** | 3-query projection via `renderResult` + envelope decode | `nodes` + `relationships` | 7 nodes, 9 relationships; `transformGraphToCytoscape` `droppedEdgeCount: 0` | **PASS** (with `start_node`/`end_node` & `rels` adapter) |

**Untested Query Families in W0:** `getSharedDependencies` (`WITH shared, min(length(lp)) ...`), `listProductsWithOfferSummaries` (multi-optional-match aggregation across full 174-node catalog), and `getSubscriptions` / `getCostItemPrices` on full commercial catalog. These are deferred to W1/W2 repository parity testing.

---

## 2. Sanitized Actual Result Envelope Samples (`artifacts/m8-w0-browser-evidence.json`)

### Scalar / Multi-column / Null / List / Map
```json
{
  "columns": ["strVal", "intVal", "boolVal", "nullVal", "listVal", "mapVal", "maxSafeVal"],
  "rows": [{
    "strVal": "MatterCam Outdoor",
    "intVal": 7900,
    "boolVal": true,
    "nullVal": null,
    "listVal": ["prod-mattercam-outdoor", "prod-matter-bridge"],
    "mapVal": { "amountMinor": 7900, "currency": "USD" },
    "maxSafeVal": 9007199254740991
  }],
  "error": null
}
```

### Node & Relationship
```json
{
  "columns": ["p", "r", "t"],
  "rows": [{
    "p": { "kind": "node", "id": 5, "labels": ["Product"], "properties": { "productId": "prod-mattercam-outdoor", "name": "MatterCam Outdoor" } },
    "r": { "kind": "relationship", "id": 23, "type": "REQUIRES", "start_node": 5, "end_node": 6, "properties": { "dependencyId": "dep-mco-matter-bridge", "mandatory": true } },
    "t": { "kind": "node", "id": 6, "labels": ["Product"], "properties": { "productId": "prod-matter-bridge", "name": "Matter Bridge" } }
  }],
  "error": null
}
```

### Path
```json
{
  "columns": ["p"],
  "rows": [{
    "p": [
      { "kind": "node", "id": 5, "labels": ["Product"], "properties": { "productId": "prod-mattercam-outdoor" } },
      { "kind": "relationship", "id": 23, "type": "REQUIRES", "start_node": 5, "end_node": 6, "properties": { "dependencyId": "dep-mco-matter-bridge" } },
      { "kind": "node", "id": 6, "labels": ["Product"], "properties": { "productId": "prod-matter-bridge" } }
    ]
  }],
  "error": null
}
```

### Empty & Error Envelopes
```json
// Empty
{ "columns": ["p"], "rows": [], "error": null }

// Error
{
  "columns": [],
  "rows": [],
  "stats": {},
  "error": "syntax error: parse error: expected RightParen, got \"RETURN\" (RETURN)\n  MATCH (p:Product RETURN p\n                   ^"
}
```
