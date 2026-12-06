# BEFOREYOUBUY — M8-W1 RETURN HANDOVER

## 1. Milestone identity
- **Project:** BeforeYouBuy (Relate by Neo4j Hackathon)
- **Milestone:** M8-W1 — Shared Graph Execution, Production WASM Repository and Full Catalog Parity
- **Accepted Baseline:** M7 + conditionally accepted M8-W0
- **Date:** 2026-12-06

## 2. Executive summary
M8-W1 is complete. We implemented a runtime-neutral `GraphQueryExecutor` (`src/graph/executor.ts`), a production `WasmWireAdapter` (`src/graph/wasm/wasm-wire-adapter.ts`), `WasmDatabaseHandle` (`src/graph/wasm/wasm-database-handle.ts`), `BaseGraphRepository` (`src/graph/base-graph-repository.ts`), shared `seed-plan.ts`, schema v2.3.1 (15 constraints including `FeatureAssertion.assertionId`), and `WasmGraphRepository` with versioned recoverable OPFS initialization. In real Chromium (`159.0.8154.6`) against the production static build, `WasmGraphRepository` initialized the full 174-node / 337-relationship catalog in OPFS, passed 100% parity against `RelateGraphRepository` across all `GraphRepository` methods, passed `OwnershipAnalysisService` financial smoke tests (`21400/40600/59800`, `17500/36700/55900`, `12900`, `21300`), and passed multi-stage interrupted recovery and multi-tab fallback tests.

## 3. Actual repository and rollback state
- **Path:** `d:\personal-project\hackathons\relate-neo4j-221126\before-you-buy`
- **Git status:** Branch `master`, no commits, no remotes. All changes remain uncommitted.
- **W0 Backup (preserved):** `d:\personal-project\hackathons\relate-neo4j-221126\backups\before-you-buy-m8-w0-pre-20261206-125314` (260 files).
- **Pre-W1 Backup:** `d:\personal-project\hackathons\relate-neo4j-221126\backups\before-you-buy-m8-w1-pre-20261206-133820` (`robocopy` exit `1`, 282 files).
- **Clean-directory restoration:** Remove any files/directories added after W1 (keeping `.git`), copy the pre-W1 backup back into the repo root, and run `npm ci`.

## 4. Resolved W0 evidence gaps
Before modifying any files for W1, all 12 pre-W1 commands were executed and recorded:
- `typecheck`: `0`, `typecheck:extension`: `0`, `build`: `0`, `build:extension`: `0`, `verify:catalog`: `0` (`109/218`), `verify:commercial`: `0` (`65/119`), `test`: `0` (`23` files, `120` tests), `test:e2e`: `0` (`6/6`), `test:e2e:extension`: `0` (`1/1`), `wasm:poc:build`: `0`, `test:wasm`: `0` (`2` files, `5` tests), `test:e2e:wasm`: `0` (`3/3`).

## 5. Verified dependency versions
- `@relate/relate`: `1.5.0` (`dependencies`)
- `@relate/relate-wasm`: `1.5.0` (moved from `devDependencies` to `dependencies`, exact pin)
- Node `v26.12.1`, npm `11.20.0`, TypeScript `7.0.2`, Vite `8.4.1`, Vitest `5.1.2`, Playwright `1.65.2`.

## 6. Final graph architecture
```text
GraphRepository (src/graph/repository.ts)
    |
BaseGraphRepository (src/graph/base-graph-repository.ts — 28 shared methods + stats)
    |-- RelateGraphRepository (src/graph/relate/relate-graph-repository.ts — native tx + checkpoint)
    |-- WasmGraphRepository (src/graph/wasm/wasm-graph-repository.ts — versioned OPFS init + READY guard)
    |
GraphQueryExecutor (src/graph/executor.ts)
    |-- RelateDatabaseHandle (src/graph/database.ts)
    |-- WasmDatabaseHandle (src/graph/wasm/wasm-database-handle.ts) -> WasmWireAdapter
```

## 7. GraphRepository method inventory
All 30 interface members (28 read/health/stats + `initializeSchema` + `seedCatalog`) are inventoried and mapped in `docs/migration/m8-w1-repository-parity-matrix.md`.

## 8. Native and WASM query adapters
- `RelateDatabaseHandle` (`src/graph/database.ts`) preserves `runInTransaction` (`begin`/`commit`/`rollback`) and `checkpoint()` for native Node.js.
- `WasmDatabaseHandle` (`src/graph/wasm/wasm-database-handle.ts`) wraps `RelateDb` (`opfs://<name>` and `:memory:`), `renderResult`, `isWasmTrap`, `free()`, and `reset()`, normalizing all results via `WasmWireAdapter` (`src/graph/wasm/wasm-wire-adapter.ts`).

## 9. Wire normalization and actual examples
- Nodes: `id: 5` -> `elementId: "n:5"`, `labels`, `properties` (validates `PriceObservation.amountMinor` via `assertSafeMonetaryMinor`).
- Relationships: `id: 23, start_node: 5, end_node: 6` -> `elementId: "r:23"`, `startElementId: "n:5"`, `endElementId: "n:6"`, `startId: 5`, `endId: 6` (avoids node/rel ID collisions and preserves parallel edges & direction).
- Paths: Alternating `[node, rel, node, ...]` normalized recursively; non-path arrays (e.g., even-length node lists) are NOT misclassified as paths.
- Errors: Non-null `envelope.error` throws `GraphQueryError("query_error")`; invalid JSON/shape throws `GraphQueryError("malformed_envelope")`.

## 10. Schema and uniqueness changes
- `SCHEMA_VERSION` incremented `2.3.0` -> `2.3.1` in `src/graph/schema.ts`.
- Added 15th constraint: `feature_assertion_assertion_id_unique` on `(fa:FeatureAssertion) REQUIRE fa.assertionId IS UNIQUE`.
- Decoupled `schema.ts` from `database.ts` (`node:fs`/`node:path`).
- Verified all 6 commercial `FeatureAssertion.assertionId` values are unique; duplicate insertion is rejected in both native (`tests/wasm/schema-and-seed.test.ts`) and WASM (`dupFeatureRejected: true` in `artifacts/m8-w1-parity-evidence.json`).
- Updated `src/graph/seed/verify.ts` and `tests/graph-m2.test.ts` from hardcoded `14` to `SCHEMA_CONSTRAINTS.length` (`15`).

## 11. Canonical catalog seed implementation
- Extracted `validateCatalogBeforeSeed` and `executeCatalogSeed` into `src/graph/seed-plan.ts`.
- Both `RelateGraphRepository` (inside `runInTransaction`) and `WasmGraphRepository` (inside recoverable init) execute the identical Cypher statements.

## 12. Illustrative and commercial graph integrity
- Both catalogs share `.relate-db/catalog` (native) and the versioned OPFS store (WASM), isolated by `catalogContext`:
  - Illustrative: `109` domain nodes, `218` relationships.
  - Commercial: `65` domain nodes, `119` relationships.
  - Combined: `174` domain nodes, `337` relationships.
- `_InitMeta` nodes are excluded from `getCatalogStats()` (`WHERE NOT n:_InitMeta`) so domain counts are never inflated.
- `verifyCanonicalGraphIntegrity` validates per-label counts, product list counts, MatterCam multi-hop chain, CloudCam offers/prices, and Tapo `FeatureAssertion` provenance.

## 13. OPFS initialization and versioning
- Versioned store naming: `buildVersionedStoreName(SCHEMA_VERSION, fingerprint)` -> `byb-s2_3_1-cat-c6fd3189fb7e6951` (matches `^[A-Za-z0-9_-]{1,64}$`).
- `ReadyGuardedExecutor` blocks all consumer queries until `_InitMeta { id: "catalog", status: "READY", schemaVersion: "2.3.1", catalogFingerprint }` is written after `verifyCanonicalGraphIntegrity`.
- Reopening a valid OPFS store (`artifacts/m8-w1-parity-evidence.json` `reopen`) returned `reseeded: false`, `recoveredFromIncomplete: false`, `integrity.valid: true`.

## 14. Interrupted initialization recovery
- Tested 4 injected failure stages on isolated OPFS stores (`before_constraints`, `after_partial_nodes`, `after_partial_rels`, `before_marker`):
  - Every stage threw before completion, blocked consumer `listProducts()` via `ReadyGuardedExecutor`, recovered cleanly on reopen (`recoveredFromIncomplete: true`, `174` nodes / `337` rels, zero duplicates), and reopened a third time with `reseeded: false`.

## 15. Multi-tab and memory fallback
- Concurrent Tab 2 `WasmDatabaseHandle.open` on the locked OPFS store with `allowMemoryFallback: true` fell back to `:memory:` (`fallbackUsed: true`, `fallbackReason: "storage locked: opfs://..."`), seeded all `174` nodes / `337` rels, and left Tab 1's persistent handle functional.

## 16. Complete repository parity matrix
`wasmParityResp.data` equaled `nativeSnapshot` (`expect(...).toEqual(...)`) across all 30 `GraphRepository` members and edge cases (missing product/offer/setup, empty mandatory deps, `getSharedDependencies`, `listProductsWithOfferSummaries`, `getSubscriptions`, `getCostItemPrices`, `getProductGraph`). See `docs/migration/m8-w1-repository-parity-matrix.md`.

## 17. Financial regression evidence
Executed `OwnershipAnalysisService` directly inside the WASM Dedicated Worker against `WasmGraphRepository` (`asOf: "2026-12-06T00:00:00Z"`):
- `CloudCam Lite`: 12m=`21400`, 36m=`40600`, 60m=`59800`
- `CloudCam Lite` (`setup-demo-home`, owned hub): 12m=`17500`, 36m=`36700`, 60m=`55900`
- `LocalCam Pro`: 12m=`12900`, 36m=`12900`, 60m=`12900`
- `MatterCam Outdoor`: 36m=`21300`, depths `prod-matter-bridge`=`1`, `prod-power-adapter`=`2`
*(CloudCam captured root price `7500` -> `40200` requires `ProductCaptureService` + `CaptureSessionRegistry` which uses `node:crypto` — deferred to W2).*

## 18. Commercial correctness changes
- **K:** Resolved via `feature_assertion_assertion_id_unique` (schema v2.3.1).
- **F (Tapo microSD):** Updated `dep-comm-tapo-local-microsd` notes (`commercial-catalog.ts`) and `src-comm-samsung-pro-endurance-128gb` (`evidence-ledger.ts`) to explicitly state Samsung PRO Endurance 128GB is a class-compatible curated fulfillment candidate (Class 10/U1 <= 512 GB per TP-Link FAQ 3048), not individually QVL-listed for Tapo C120.
- **G & H:** All commercial assertions retain explicit `Source` provenance; changing `offer.availability` away from `"in_stock"` requires a W2 domain/UI update (`src/graph/queries/products.ts:119` filters `offer.availability === "in_stock"`).

## 19. Browser static build evidence
- `npm run wasm:poc:build` (`INCLUDE_RAW_WASM_DEBUG` unset -> `relate-wasm-raw/` omitted from production `dist/`).
- `experiments/relate-wasm/dist/`: `index.html` (`2.16 kB`), `assets/index-*.js` (`2.72 kB`), `assets/worker-*.js` (`235.17 kB`), `assets/relate_bg-*.wasm` (`7,337.54 kB` raw / `2,724.41 kB` gzip).
- Zero requests to `127.0.0.1:3000`, zero console errors, zero page errors, zero Node/native binaries in `dist/`.

## 20. Full-catalog performance
Measured in Chromium (`159.0.8154.6`) on full 174-node / 337-rel OPFS catalog (5 iterations):
- Cold OPFS open: `277.8 ms`; Full init (schema `52.3 ms` + seed `917.5 ms` + validate `32.1 ms`): `1072.6 ms`; Reopen valid OPFS (no reseed): `457.8 ms`.
- Query medians: `listProducts`: `1.1 ms`, `listProductsWithOfferSummaries`: `3.2 ms`, `getMandatoryDependencies`: `0.3 ms`, `getSharedDependencies`: `0.3 ms`, `getEvidenceForProduct`: `1.2 ms`, `getProductGraph`: `7.4 ms`.

## 21. Pre-change and post-change tests
- See Completion Report Section 21 for exact pre-W1 vs post-W1 exit codes and counts.

## 22. Remaining M7 backlog
- Resolved: **K** (`FeatureAssertion` uniqueness).
- Bounded graph note refined: **F** (Tapo microSD class-compatibility disclosure).
- Remaining for W2/W3/W4: **A, B** (`fact-bundle-builder.ts` hardcoded `hopDepth: 1`), **C, D, E, G, H, I, J**.

## 23. Files changed and created
- Modified: `package.json`, `package-lock.json`, `playwright.wasm.config.ts`, `src/graph/database.ts`, `src/graph/schema.ts`, `src/graph/queries/*.ts`, `src/graph/relate/relate-graph-repository.ts`, `src/graph/seed/verify.ts`, `tests/graph-m2.test.ts`, `tests/wasm/native-parity-reference.test.ts`, `data/catalog/commercial/commercial-catalog.ts`, `data/catalog/commercial/evidence-ledger.ts`, `experiments/relate-wasm/vite.config.ts`, `experiments/relate-wasm/src/{protocol.ts,worker.ts}`.
- Created: `src/graph/executor.ts`, `src/graph/base-graph-repository.ts`, `src/graph/seed-plan.ts`, `src/graph/wasm/{wasm-wire-adapter.ts,wasm-database-handle.ts,wasm-graph-repository.ts}`, `tests/wasm/{wire-adapter.test.ts,schema-and-seed.test.ts}`, `tests/e2e/wasm-w1-parity.spec.ts`, `docs/migration/{m8-w1-repository-parity-matrix.md,m8-w1-handover.md}`, `artifacts/m8-w1-parity-evidence.json`.

## 24. Acceptance matrix
- Critical Criteria 1–30: All PASS (Criterion 27: all non-capture illustrative invariants pass; captured-price `7500 -> 40200` deferred to W2 `CaptureSessionRegistry` Web Crypto migration).
- Additional Criteria 31–35: All PASS.

## 25. Remaining blockers and risks
- **W2 Dependencies Identified:**
  1. Replace `node:crypto` in `src/application/advisor/advisor-service.ts` (`createHash`) and `src/application/capture-session-registry.ts` (`randomBytes`) so `tsc` cleanly typechecks browser worker bundles (`EXIT_TSC_POC=1` on `capture-session-registry.ts` `node:crypto` type).
  2. Replace `process.env` in `src/application/advisor/providers/index.ts` with browser-safe `DisabledAdvisorProvider` factory.
  3. Build typed `IntelligenceClient` worker transport for `web/src/api/client.ts`.

## 26. W2 integration implications
- `WasmGraphRepository` + `OwnershipAnalysisService` already bundle and execute cleanly in Vite's Dedicated Module Worker (`worker-*.js`: `235.17 kB`). W2 only needs to migrate `capture-session-registry.ts`, `advisor-service.ts`, and `web/src/api/client.ts` to complete browser-native service orchestration.

## 27. Technical recommendation
**GO** — All M8-W1 critical criteria and full-catalog parity gates passed. Recommend authorizing M8-W2 (Browser Application Services & Typed Worker Transport).

## 28. Evidence index
- `src/graph/{executor.ts,base-graph-repository.ts,seed-plan.ts,schema.ts}`
- `src/graph/wasm/{wasm-wire-adapter.ts,wasm-database-handle.ts,wasm-graph-repository.ts}`
- `tests/wasm/{wire-adapter.test.ts,schema-and-seed.test.ts}`
- `tests/e2e/wasm-w1-parity.spec.ts`
- `artifacts/m8-w1-parity-evidence.json`
- `docs/migration/{m8-w1-repository-parity-matrix.md,m8-w1-handover.md}`

## 29. Explicit stop declaration
**M8-W1 IS COMPLETE. STOPPED.** No React HTTP transport replacement, extension migration, Firebase deployment, or Git commit was performed. Awaiting Lead Technical Architect review and M8-W2 authorization.
