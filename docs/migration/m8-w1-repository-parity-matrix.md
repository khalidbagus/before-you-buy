# M8-W1 GraphRepository Method Inventory & Native/WASM Parity Matrix

All 28 methods of `GraphRepository` (`src/graph/repository.ts`) are implemented in `BaseGraphRepository` (`src/graph/base-graph-repository.ts`) + `RelateGraphRepository` / `WasmGraphRepository`, sharing the exact same Cypher queries in `src/graph/queries/*.ts` and `src/graph/seed-plan.ts`.

| # | Method | Implementing File | W0 Exercised? | W1 Parity Status (174-node / 337-rel) |
|---|---|---|---|---|
| 1 | `checkHealth()` | `base-graph-repository.ts` | Partial | **PASS** (`true` == `true`) |
| 2 | `initializeSchema()` | `schema.ts` / `relate-graph-repository.ts` / `wasm-graph-repository.ts` | Partial (14) | **PASS** (`15` constraints, idempotent) |
| 3 | `seedCatalog(catalog)` | `seed-plan.ts` + repo wrappers | No | **PASS** (`109/218` illustrative, `65/119` commercial) |
| 4 | `listProducts(filter?)` | `queries/products.ts` | No | **PASS** (`20` total, camera & commercial filters) |
| 5 | `listProductsWithOfferSummaries(filter?)` | `queries/products.ts` | No | **PASS** (exact match on all 15 illustrative offer summaries) |
| 6 | `listProductIdentityRecords()` | `queries/products.ts` | No | **PASS** (`20` records) |
| 7 | `getProduct(productId)` | `queries/products.ts` | No | **PASS** (`prod-cloudcam-lite` & missing `null`) |
| 8 | `getOfferProductId(offerId)` | `queries/products.ts` | No | **PASS** (`offer-ccl-homedirect` -> `prod-cloudcam-lite`, missing -> `null`) |
| 9 | `getOffers(productId)` | `queries/products.ts` | Partial | **PASS** (`offer-ccl-homedirect`: `7900`, `offer-ccl-techmart`: `8400`) |
| 10 | `getMandatoryDependencies(productId, maxDepth?)` | `queries/dependencies.ts` | Yes (fixture) | **PASS** (`prod-matter-bridge:1`, `prod-power-adapter:2`; `prod-localcam-pro`: `0`) |
| 11 | `getDependencyPaths(productId, maxDepth?)` | `queries/dependencies.ts` | Yes (fixture) | **PASS** (`2` paths, `hasCycle: false`) |
| 12 | `getDependencyAssertionsForProducts(productIds)` | `queries/provenance.ts` | Partial | **PASS** (`2` assertions for MatterCam + Bridge) |
| 13 | `getOptionalAddons(productId)` | `queries/dependencies.ts` | Yes (fixture) | **PASS** (`["prod-weatherproof-mount"]`) |
| 14 | `getSubscriptions(productId)` | `queries/dependencies.ts` | No | **PASS** (`["sub-cloud-basic"]`) |
| 15 | `getSubscriptionPrices(subscriptionId)` | `queries/dependencies.ts` | No | **PASS** (`800` minor units) |
| 16 | `getCostItemPrices(costItemId)` | `queries/dependencies.ts` | No | **PASS** (`0` for `cost-battery-pack`, matches native) |
| 17 | `getRequirements(productId)` | `queries/products.ts` | Partial | **PASS** (matches native) |
| 18 | `getRequirementsForProducts(productIds)` | `queries/requirements.ts` | No | **PASS** (matches native) |
| 19 | `getRequirementAssertionsForProducts(productIds)` | `queries/requirements.ts` | No | **PASS** (matches native) |
| 20 | `getCompatibilityAssertions(productId)` | `queries/compatibility.ts` | Partial | **PASS** (`["ca-ccl-apple-home", "ca-ccl-google-home"]`) |
| 21 | `getCompatibilityAssertionsForProducts(productIds)` | `queries/compatibility.ts` | No | **PASS** (`6` assertions) |
| 22 | `getProductCapabilities(productId)` | `queries/compatibility.ts` | No | **PASS** (`proto-matter`, `eco-apple-home`) |
| 23 | `integrationTargetExists(targetKind, targetId)` | `queries/compatibility.ts` | No | **PASS** (`true` for `eco-apple-home`, `false` for missing) |
| 24 | `getEvidenceForProduct(productId)` | `queries/provenance.ts` | No | **PASS** (price: `3`, dep: `3`, compat: `2`) |
| 25 | `getFeatureAssertions(productId)` | `queries/provenance.ts` | Partial | **PASS** (`fa-comm-tapo-cloud`, `fa-comm-tapo-local`, each with `1` source) |
| 26 | `getSharedDependencies(leftId, rightId, maxDepth?)` | `queries/dependencies.ts` | No | **PASS** (`prod-proprietary-hub`, leftDepth `1`, rightDepth `1`) |
| 27 | `getUserSetup(setupId)` | `queries/setups.ts` | Partial | **PASS** (matches native, missing -> `null`) |
| 28 | `getSetupOptions(filter?)` | `queries/setups.ts` | No | **PASS** (ecosystems `4`, protocols `2`, seededSetups `3`) |
| 29 | `getProductGraph(productId, maxDepth?, view?)` | `queries/dependencies.ts` | Partial | **PASS** (`21` nodes, `33` relationships for `prod-mattercam-outdoor`) |
| 30 | `getCatalogStats(catalogContext?)` | `base-graph-repository.ts` | No | **PASS** (`109/218` illustrative, `65/119` commercial, `174/337` combined; `_InitMeta` excluded) |

*(Note: `GraphRepository` declares 28 methods plus `initializeSchema` and `seedCatalog` = 30 interface members total, all 30 verified.)*
