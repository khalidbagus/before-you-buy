# BEFOREYOUBUY — M8-W0 RETURN HANDOVER

## 1. Milestone identity
- **Project:** BeforeYouBuy (Relate by Neo4j Hackathon)
- **Milestone:** M8-W0 — Relate WASM Feasibility, Browser Compatibility Audit and Executable Browser Proof of Concept
- **Accepted Baseline:** M7
- **Date:** 2026-12-06

## 2. Executive summary
M8-W0 is complete. `@relate/relate-wasm@1.5.0` runs reliably inside a Dedicated ES Module Worker in real Chromium (`159.0.8154.6`) from a Vite static production build without Fastify or any Node.js backend. Bounded multi-hop mandatory traversal, optional-addon exclusion, parameterized integer minor units (`7900` and `MAX_SAFE_INTEGER`), schema constraint enforcement, Cytoscape DTO conversion, OPFS persistence across page reload and full browser restart, worker recreation, multi-tab locking/fallback, and interrupted initialization recovery all succeeded. Key architectural findings requiring W1 adapters: WASM wire envelopes omit `elementId` and use `start_node`/`end_node` (and `renderResult().graph.rels`), and WASM has no multi-statement explicit transactions (`begin`/`commit`/`rollback`).

## 3. Actual repository state
- **Path:** `d:\personal-project\hackathons\relate-neo4j-221126\before-you-buy`
- **Git status:** Branch `master`, **no commits yet**, no remotes configured. All original files and new M8-W0 files remain uncommitted as instructed.
- **Runtime:** Node `v26.12.1`, npm `11.20.0`, TypeScript `7.0.2`, Vite `8.4.1`, Vitest `5.1.2`, Playwright `1.65.2`.

## 4. Rollback baseline
- **Backup location:** `d:\personal-project\hackathons\relate-neo4j-221126\backups\before-you-buy-m8-w0-pre-20261206-125314`
- **Method:** `robocopy . <backupDir> /E /XD node_modules dist web\dist extension\.output extension\.wxt test-results playwright-report .relate-db data\poc-relate-db .git /XF .env .env.local .env.production .env.development` (exit code `1`, 260 files verified).
- **Restoration:** Copy contents of the backup directory back into the repo root (excluding `.git`), then run `npm ci`.

## 5. Verified package versions
- **Native:** `@relate/relate@1.5.0`
- **WASM:** `@relate/relate-wasm@1.5.0` (exact pin in `devDependencies`, `sha512-SmGrJMqaRWU8dPgGdPkHeb1i8o9HPo7YZOijlxNFvnR5jB82bOdzyml43yOqsGZCeCcUPP3VCri8uZ/STrvD4g==`)
- **WASM Package Files:** `relate.js` (29,604 B), `relate_bg.wasm` (7,337,548 B), `opfs.js` (3,101 B), `trap.js` (1,698 B), `snippets/relate-wasm-a53e75858bb6d8c3/js/opfs.js` (3,101 B), `relate.d.ts`, `opfs.d.ts`, `trap.d.ts`.

## 6. Native versus WASM API findings
- **Init:** `await init({ module_or_path: wasmUrl })` (with `@relate/relate-wasm/relate_bg.wasm?url`).
- **Open:** `new RelateDb(readOnly?, preview?)` (in-memory) and `await RelateDb.open("opfs://<name>", readOnly?, preview?)` (`^[A-Za-z0-9_-]{1,64}$`, Dedicated Worker only).
- **Query:** `db.execute(cypher, paramsJson)` returns JSON string `{ columns, rows, stats, error }`. Engine errors return in `error` without throwing.
- **Missing vs Native:** No `begin()`, `commit()`, `rollback()`, `checkpoint()`, or `Result.graph()`. `renderResult([wireJson])` returns `{ kind, text, table, graph: { nodes, rels }, stats }`.
- **Wire Shape Diff:** WASM nodes have `id` (no `elementId`); WASM relationships have `start_node`, `end_node` (no `startElementId`/`endElementId`).

## 7. Actual browser execution evidence
- Executed in headless Chromium `159.0.8154.6` against `http://127.0.0.1:4173` (`npm run wasm:poc:preview`).
- All 3 Playwright specs in `tests/e2e/wasm-poc.spec.ts` passed (`EXIT_E2E_WASM=0`).
- Zero console errors, zero page errors, zero requests to `127.0.0.1:3000`.
- Evidence saved in `artifacts/m8-w0-browser-evidence.json` and `qa-screenshots/m8-w0-wasm-poc.png`.

## 8. Cypher compatibility findings
- Parameterized `7900`, `Number.MAX_SAFE_INTEGER` (`9007199254740991`), strings, booleans, `null`, lists, and maps all round-trip losslessly.
- All 14 `SCHEMA_CONSTRAINTS` execute idempotently and reject duplicate `Product` nodes (`ConstraintValidationFailed: product_product_id_unique`).
- `FeatureAssertion` has no uniqueness constraint in `schema.ts` and allowed 2 duplicate nodes in F3.
- `getMandatoryDependencies` (`REQUIRES*1..5` with `ALL(rel IN relationships(p) WHERE rel.mandatory = true)`), `getDependencyPaths` (`REQUIRES*1..6`), `OPTIONAL_ADDON`, offers, assertions, requirements, and `UserSetup` (`collect(DISTINCT ...)`) all executed with 0 errors.
- Mutated 3rd-hop fixture (`Power Adapter -> Surge Protector`) returned 3 targets, proving dynamic graph traversal.

## 9. Graph result decoding
- `experiments/relate-wasm/src/decoder.ts` decodes `NodeValue`, `RelationshipValue` (`start_node`/`end_node`), `PathValue`, and `renderResult().graph.rels` into `MandatoryDependencyItem`, `RawDependencyPath`, and `GraphProjection`.
- Feeding decoded MatterCam Outdoor `GraphProjection` (7 nodes, 9 relationships) into `web/src/lib/graph-transform.ts` (`transformGraphToCytoscape`) produced 7 Cytoscape nodes, 9 edges, and `droppedEdgeCount: 0`.

## 10. Native/WASM semantic parity
- Both native (`@relate/relate@1.5.0`) and WASM (`@relate/relate-wasm@1.5.0`) returned identical mandatory dependencies for `prod-mattercam-outdoor`: `prod-matter-bridge` (depth 1) and `prod-power-adapter` (depth 2), excluding `prod-weatherproof-mount` (`OPTIONAL_ADDON`).
- Running `calculateTco` (`src/domain/ownership/tco-engine.ts`) on the WASM-decoded MatterCam items yielded `baseline.totalMinor === 21300` (matching native reference test).
- Broader 174-node catalog & CloudCam/LocalCam ownership-service parity remains for W1/W2.

## 11. Transaction behavior
- **G1:** Single-statement constraint failure rolled back partial write (`partialNodePersistedCount: 0`).
- **G2:** `executeScript` is **NOT** atomic across statements: step 1 (`CREATE`) persisted (`persistedSteps: [1]`), step 2 failed with syntax error, step 3 did not execute, DB remained usable (`RETURN 42` -> `42`).
- **G3:** No explicit transaction API (`hasBegin=false`, `hasCommit=false`, `hasRollback=false`).

## 12. OPFS persistence
- **H1/H2:** Wrote non-seeded `_W0Sentinel` to `opfs://byb_w0_opfs_<ts>`, reloaded page (`page.reload()`), reopened without seeding -> sentinel persisted (`rowsFound: 1`).
- **H3:** Tested full browser context closure via `chromium.launchPersistentContext(tempUserDataDir)` -> wrote `sentinel-restart-<ts>` to `opfs://byb_w0_restart_poc`, closed context, launched fresh persistent context -> sentinel persisted (`rowsFound: 1`).

## 13. Interrupted initialization recovery
- **G4:** Seeded partial graph to `opfs://byb_w0_rec_<ts>` without `_InitMeta` marker, freed DB, reopened. Detected `wasReadyBeforeRecovery: false`, ran idempotent `MERGE` recovery, verified `prodCount === 5` and `matterCamCount === 1`, wrote `_InitMeta { version: "w0-recovery-v1", status: "READY" }`.

## 14. Multi-tab and worker lifecycle findings
- **H4:** Graceful `db.free()` (`dispose`) and forced `worker.terminate()` + `recreateWorker()` both allowed clean OPFS reopen with sentinel intact.
- **H5/H6:** Concurrent Tab 2 `RelateDb.open` on same store failed with `storage locked: opfs://...` while Tab 1 remained functional. Tab 2 fell back to `:memory:` with explicit `fallbackUsed: true`. After Tab 1 called `dispose`, Tab 2 acquired OPFS (`openDbMs: 34.6 ms`).
- **H7:** `isWasmTrap` verified on non-trap errors (`false`); live Rust panic trap not intentionally triggered.

## 15. Browser dependency audit
- `src/domain/**` and `src/contracts/**` and `data/catalog/**`: 100% browser-safe.
- `src/application/**`: browser-safe except `node:crypto` in `advisor-service.ts:1,113` and `capture-session-registry.ts:1,43`, and `process.env` in `advisor/providers/index.ts:6-11`.
- `src/graph/schema.ts:1` imports `type RelateDatabaseHandle` from `database.ts` (`node:fs`/`node:path`), which pulls Node types into TS checks unless decoupled.
- `src/graph/queries/*.ts`: only type imports from `@relate/relate`, except `getProductGraph` calls `res.graph()`.
- Full details in `docs/migration/m8-w0-browser-compatibility-audit.md`.

## 16. Production static build verification
- **Build:** `npm run wasm:poc:build` (`vite build --config experiments/relate-wasm/vite.config.ts`) -> `experiments/relate-wasm/dist/`.
- **Serve:** `npm run wasm:poc:preview` (`vite preview --host 127.0.0.1 --port 4173`).
- **MIME types:** `.wasm` served as `application/wasm` (200); worker `.js` served as `text/javascript` (200).
- Zero Node modules or native `@relate/relate` binaries in `dist/`.

## 17. Performance and bundle measurements
- `relate_bg.wasm`: `7,337.54 kB` raw / `2,724.41 kB` gzip.
- `worker-*.js`: `43.00 kB` raw.
- Cold WASM init: `280.2–502.6 ms`; warm worker init: `38.4 ms`; OPFS open: `34.6–61.8 ms`; W0 seed: `93.8 ms`; MatterCam traversal: `21.3 ms`; decode: `0.4 ms`.

## 18. Firebase Spark feasibility
- Suitable for Firebase Hosting Spark (10 GB storage, 10 GB/mo transfer, HTTPS required for OPFS, `application/wasm` MIME type, no COOP/COEP needed). Live Spark deployment verification deferred to W3/W4.

## 19. Chrome extension feasibility
- Requires `'wasm-unsafe-eval'` in `content_security_policy.extension_pages` and replacing `http://127.0.0.1:3000` in `extension/src/api/client.ts`. Extension OPFS is isolated from web app OPFS. Recommended strategy for W4: **Extension-local in-memory WASM graph** inside side panel's Dedicated Worker.

## 20. Pre-change and post-change regression results
- Pre-change M7: all 9 commands passed (`typecheck`, `typecheck:extension`, `build`, `build:extension`, `verify:catalog` [109/218], `verify:commercial` [65/119], `test` [21 files/115 tests], `test:e2e` [6/6], `test:e2e:extension` [1/1]).
- Post-change M7 + WASM: verified in final regression step (see Completion Report Section 22.10).

## 21. M7 correctness backlog
- Items A–K preserved untouched; Item K (`FeatureAssertion` uniqueness missing) confirmed in F3.

## 22. Changed and created files
- **Modified:** `package.json`, `package-lock.json`
- **Created:** `experiments/relate-wasm/*`, `playwright.wasm.config.ts`, `tests/wasm/*`, `tests/e2e/wasm-poc.spec.ts`, `docs/migration/m8-w0-*.md`, `artifacts/m8-w0-browser-evidence.json`, `qa-screenshots/m8-w0-wasm-poc.png`

## 23. Acceptance matrix
- Critical Criteria 1–20: All PASS (11, 16, 17, 18 with documented W1 adapter requirements).
- Additional Criteria 21–28: All PASS (22/H7 trap API verified on non-trap errors; live panic trap unverified).

## 24. Remaining blockers
- None for W1 authorization. W1 must address the `start_node`/`end_node` + `renderResult().graph.rels` adapter and `node:crypto` replacement.

## 25. Risk register
- See `docs/migration/m8-w0-risk-register.md` (P0: R-01, R-02; P1: R-03..R-06; P2: R-07, R-08).

## 26. Recommended architecture adjustments
1. Introduce a runtime-agnostic `GraphQueryExecutor` + `WasmWireAdapter` that normalizes `@relate/relate-wasm` `id`/`start_node`/`end_node` and `renderResult().graph.rels` into `NodeValue`/`RelationshipValue`/`GraphProjection`.
2. Replace `runInTransaction` in `seedCatalog` with idempotent `MERGE` + `_InitMeta` completion marker + validation.
3. Replace `node:crypto` in `advisor-service.ts` and `capture-session-registry.ts` with browser-safe crypto, and decouple `schema.ts` type import from `database.ts`.

## 27. Technical GO / CONDITIONAL GO / NO-GO recommendation
**CONDITIONAL GO** — Proceed to M8-W1 (Shared `GraphQueryExecutor` / `WasmGraphRepository` + full 174-node catalog parity) subject to implementing the wire-envelope adapter (R-01) and recoverable initialization pattern (R-02).

## 28. Evidence index
- `experiments/relate-wasm/src/worker.ts`
- `experiments/relate-wasm/src/decoder.ts`
- `experiments/relate-wasm/src/fixtures.ts`
- `experiments/relate-wasm/src/protocol.ts`
- `experiments/relate-wasm/src/main.ts`
- `experiments/relate-wasm/vite.config.ts`
- `playwright.wasm.config.ts`
- `tests/wasm/protocol-and-decoder.test.ts`
- `tests/wasm/native-parity-reference.test.ts`
- `tests/e2e/wasm-poc.spec.ts`
- `artifacts/m8-w0-browser-evidence.json`
- `qa-screenshots/m8-w0-wasm-poc.png`
- `docs/migration/m8-w0-*.md`

## 29. Explicit stop declaration
**M8-W0 IS COMPLETE. STOPPED.** No production `WasmGraphRepository`, application-service migration, React transport replacement, extension migration, Firebase deployment, or Git commit was performed. Awaiting Lead Technical Architect review and authorization.
