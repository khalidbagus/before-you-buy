# M8-W3 Implementation Handover

**Project:** BeforeYouBuy (`before-you-buy`)  
**Milestone:** M8-W3 — Production Browser-Native Website Migration, Runtime Hardening, and Static Release Candidate  
**Accepted Baseline:** M7 + M8-W0 + M8-W1 + M8-W2  
**Date:** 2026-12-06  
**Repository:** `d:\personal-project\hackathons\relate-neo4j-221126\before-you-buy`

---

## 1. Executive Summary
M8-W3 completes the migration of the production BeforeYouBuy React website (`web/src/`) from Fastify HTTP transport to the browser-native `WorkerIntelligenceClient` + Dedicated Module Worker (`Relate WASM 1.5.0` + `OPFS` with disclosed in-memory fallback), hardens the worker lifecycle and protocol validation (`B1`–`B6`), closes targeted correctness and test gaps (`C1`–`C6`), applies consumer-facing commercial uncertainty/unsupported-feature labeling across all UI surfaces (`Phase I`), prepares a Firebase Hosting Spark-compatible `firebase.json` (`Phase N`, not deployed), and verifies the complete production static website in Playwright Chromium (`tests/e2e/static-website.spec.ts`) with Fastify stopped.

## 2. Actual Repository and Rollback State
- **Git branch:** `master` (0 commits, 0 remotes; no commits or pushes created).
- **Pre-W3 rollback backup:** `d:\personal-project\hackathons\relate-neo4j-221126\backups\before-you-buy-m8-w3-pre-20261206-145124` (`ROBOCOPY_EXIT=1`, 325 files).
- **Prior backups preserved:** `backups/before-you-buy-m8-w0-pre-20261206-125314`, `backups/before-you-buy-m8-w1-pre-20261206-133820`, `backups/before-you-buy-m8-w2-pre-20261206-140910`.
- **Unmodified boundaries:** Chrome MV3 extension (`extension/`) was not migrated or modified.

## 3. W2 Runtime Defects and Their Resolutions
- **B1 (Fatal worker recovery):** `onerror`, `onmessageerror`, and `isWasmTrap: true` responses now call `handleFatalWorkerFailure()` -> `terminateAndReset(error)`, terminating and releasing the failed worker, clearing `initPromise` and timers, incrementing `generation`, and rejecting pending requests so a subsequent `initialize()` spawns a fresh worker. Ordinary `ApplicationError`/validation/Cypher errors do not restart the worker.
- **B2 (Timeout & `postMessage` handling):** Added `initTimeoutMs` (`45_000 ms`) alongside `requestTimeoutMs` (`30_000 ms`) and `maxPendingRequests` (`64`). Synchronous `postMessage()` throws delete the pending entry and clear its timer immediately (`POST_MESSAGE_FAILED`). Timed-out `initialize()` terminates the wedged worker via `terminateAndReset()` so retries start cleanly. JS timeouts explicitly document that they reject caller promises without cancelling synchronous WASM execution.
- **B3 (Lifecycle race prevention):** `intelligence.worker.ts` serializes all `self.onmessage` messages through `messageQueue` (`Promise<void>`), tracks `activeSessionToken`, and aborts superseded initializations. `WorkerIntelligenceClient` serializes `initialize()` across `dispose()` and concurrent calls.
- **B4 (Generation semantics):** `WorkerIntelligenceClient` and `intelligence.worker.ts` share the authoritative session `generation` assigned on `initialize`; non-lifecycle worker calls with mismatched generation fail with `STALE_GENERATION` (`409`).
- **B5 (Complete worker payload validation):** `worker-dispatcher.ts` validates envelopes (`workerEnvelopeSchema`) and all operations (`initialize`, `listProducts`, `getProduct`, `getProductGraph` with bounded `maxDepth` 1–8 and allowed `view`, `getSetup`, `getSetupOptions`, `getRuntimeStatus`, `dispose`, `getAdvisorCapabilities`, plus existing analysis/advisor/capture schemas) with Zod. Arbitrary Cypher execution is never exposed.
- **B6 (Response type safety):** Added `WorkerResultMap` in `worker-protocol.ts` and operation/envelope correlation checks in `WorkerIntelligenceClient`.

## 4. Final Browser Runtime Lifecycle
`RuntimeProvider` (`web/src/state/runtime-context.tsx`) maintains a module-level singleton `WorkerIntelligenceClient` across all React routes and React StrictMode double-mounts. Stages transition through `idle` -> `initializing_engine` -> `preparing_catalog` -> `ready` (or `failed` / `recovering`). `RuntimeGate` blocks route rendering until `READY` and displays an explicit `ErrorPanel` with a functional `Retry` action on failure.

## 5. Frontend Integration Architecture
- `web/src/api/client.ts` delegates every API method (`getHealth`, `listProducts`, `getProduct`, `getProductGraph`, `getSetupOptions`, `getSetup`, `analyzeProduct`, `compareProducts`, `analyzeCompatibility`, `getAdvisorCapabilities`, `explainWithAdvisor`, `askAdvisor`) to the singleton `WorkerIntelligenceClient` when `VITE_INTELLIGENCE_TRANSPORT !== "http"` (the default static build).
- Response shapes in `worker-dispatcher.ts` and `web/src/api/client.ts` match Fastify HTTP DTOs identically (`ProductListItem`, `ProductDetailResponse`, `ProductGraphResponseDto`, `SetupOptionsResponseDto`).
- `build:web:http` (`VITE_INTELLIGENCE_TRANSPORT=http`, `BYB_WEB_OUT_DIR=dist-http`) preserves the native Fastify HTTP regression path (`npm run test:e2e` with `BYB_STATIC_DIR=web/dist-http`) without affecting `web/dist`.

## 6. Production Route and Workflow Inventory
All 5 production routes execute without Fastify in `web/dist`:
- `/` (`DiscoverPage`)
- `/compare` (`ComparePage`)
- `/setup` (`EcosystemPage`)
- `/products/:productId` (`ProductDetailPage`)
- `/explore` (`GraphExplorerPage`)
- Fallback `*` (`NotFoundPage`)

## 7. Financial Regression Results
- **Illustrative parity (`wasm-w2-runtime.spec.ts` & `static-website.spec.ts`):** CloudCam Lite 12/36/60m (`21400`/`40600`/`59800`), owned hub savings (`17500`/`36700`/`55900`), LocalCam Pro (`12900`), MatterCam Outdoor (`21300`, `hopDepth` `1` and `2`), SecureView Battery (`20300`, `cost-replacement-battery` line `2400`).
- **Subscription `chargeCount` (C4):** Derived from `line.numberOfCharges` (billing periods independent of `quantity`), verified for `quantity > 1`, monthly vs annual 18m (`18` vs `2` charges on Ring), and zero-priced subscriptions (`0` minor units without divide-by-zero).

## 8. Commercial Correctness and Evidence Status
- **Reference prices (`I1`):** `reference_msrp` (documented as a transitional modeling convention on `OfferAvailability`) renders as `"Reference price · merchant availability not verified"` via `formatOfferAvailabilityLabel()` and concise notices on `DiscoverPage`, `ComparePage`, and `ProductDetailPage`.
- **Unsupported features (`I2`):** `EstimateStatusBadge` renders `"Hardware only — feature unsupported"` when `estimateEligibility === "unsupported_feature"`, accompanied by `acquisitionOnlyNote`.
- **Tapo microSD uncertainty (`C5` / `I4`):** Preserves class-level suitability wording (`Class 10 / U1 Endurance microSDXC`) without claiming exact-model QVL verification.
- **Claim-specific advisor evidence (`C3`):** Verified separate price, dependency, and feature `sourceIds` remain isolated per fact.

## 9. Advisor Integration
`AdvisorPanel` executes deterministic graph-grounded `explain` and `ask` calls inside the Dedicated Intelligence Worker (`mode: "disabled"` external LLM, zero external API calls), preserving context signatures, hop depths, counterfactuals, and unsupported-question feedback.

## 10. OPFS and Fallback Behavior
- Primary tab opens OPFS (`byb-s2_3_1-cat-a6f8d15d53e67ca3`, `storageMode: "opfs"`, `reseeded: true` on first visit, `reseeded: false` on warm reload).
- Second concurrent tab receives OPFS lock failure and falls back cleanly to `storageMode: "memory"` with a visible `[data-testid="memory-fallback-banner"]` disclosure banner and footer status pill (`Temporary memory`).

## 11. Actual Production Static Build Results
`npm run build:web:static` (`web/dist`):
- `web/dist/index.html`: `0.49 kB` (`498 B`, gzip `0.33 kB`)
- `web/dist/favicon.svg`: `613 B`
- `web/dist/assets/index-PYo6AcvR.css`: `35.83 kB` (`35,830 B`, gzip `7.15 kB`)
- `web/dist/assets/index-fHrMpQ7j.js`: `874.65 kB` (gzip `263.53 kB`)
- `web/dist/assets/intelligence.worker-BWijtixT.js`: `360.89 kB`
- `web/dist/assets/relate_bg-CTAZTGEE.wasm`: `7,337.54 kB` (gzip `2,724.41 kB`)
- Zero native binaries, Fastify server code, `.relate-db`, source maps, or credentials included.

## 12. Browser Network Isolation Evidence
In `tests/e2e/static-website.spec.ts` (Fastify stopped, serving `web/dist` on `http://127.0.0.1:4174` in Chromium `159.0.8154.6`):
- `forbiddenRequests`: `[]` (zero requests to `127.0.0.1:3000`, `/api/*`, or external origins)
- `consoleErrors`: `[]`
- `pageErrors`: `[]`
- `wasmAsset`: HTTP `200`, `Content-Type: application/wasm`
- `workerAsset`: HTTP `200`, `Content-Type: text/javascript`

## 13. Firebase Configuration
Created Spark-compatible [`firebase.json`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/firebase.json) with `"public": "web/dist"`, `application/wasm` header + immutable caching on content-hashed `/assets/**` and `**/*.wasm`, `no-cache` on `/index.html`, and regex SPA rewrite excluding asset extensions so missing JS/WASM files return 404 rather than `index.html`. No `.firebaserc`, Functions, Cloud Run, Blaze billing, or public deployment was created.

## 14. Performance Measurements (`artifacts/m8-w3-static-evidence.json`)
- **Cold init + first Discover render:** `2589 ms`
- **Warm OPFS reload (`reseeded: false`):** `874 ms`
- **Static E2E full 8-workflow suite duration:** `18.3 s` (total runner `27.0 s`)
- **Worker micro-operation medians (`artifacts/m8-w2-runtime-evidence.json`):** `analyzeOwnership` `5.8 ms`, `compareProducts` `10.2 ms`, `analyzeCompatibility` `2.8 ms`, `advisorExplain` `5.8 ms`, `getProductGraph` `7.6 ms`.

## 15. Direct Pre-W3 vs Post-W3 Regression Command Table

| Command | Pre-W3 Exit | Post-W3 Exit | Pre-W3 Test Count | Post-W3 Test Count | Notes |
| --- | --- | --- | --- | --- | --- |
| `npm run typecheck` | `0` | `0` | — | — | `api` + `web` TS clean |
| `npm run typecheck:browser` | `0` | `0` | — | — | Browser-only boundary clean |
| `npm run typecheck:extension` | `0` | `0` | — | — | Extension untouched |
| `npm run build` | `0` | `0` | — | — | `dist/` + `web/dist` |
| `npm run build:web:static` | N/A | `0` | — | — | Pure static WASM site in `web/dist` |
| `npm run build:web:http` | N/A | `0` | — | — | HTTP build in `web/dist-http` for `test:e2e` |
| `npm run build:extension` | `0` | `0` | — | — | Extension MV3 bundle untouched |
| `npm run verify:catalog` | `0` | `0` | 15 constraints, 109/218 | 15 constraints, 109/218 | Read-only verified |
| `npm run verify:commercial` | `0` | `0` | 65/119, 6 FA | 65/119, 6 FA | Read-only verified |
| `npm test` | `0` | `0` | 27 files / 137 tests | 28 files / 147 tests | Added `runtime-hardening.test.ts` + C1/C3/C4/C5 |
| `npm run test:e2e` | `0` | `0` | 6 passed | 6 passed | Runs against `web/dist-http` |
| `npm run test:e2e:extension` | `0` | `0` | 1 passed | 1 passed | Extension E2E unchanged |
| `npm run wasm:poc:build` | `0` | `0` | — | — | W0/W1/W2 harness |
| `npm run test:wasm` | `0` | `0` | 4 files / 13 tests | 4 files / 13 tests | WASM Vitest suite |
| `npm run test:e2e:wasm` | `0` | `0` | 5 passed | 5 passed | Added C2 `prod-secureview-battery` + C6 |
| `npm run test:e2e:static` | N/A | `0` | N/A | 1 passed (8 workflows) | Static `web/dist` with Fastify stopped |

## 16. Complete 48-Criterion Acceptance Matrix
- **1. Verified rollback baseline exists:** PASS
- **2. Fatal worker failures invalidate the runtime:** PASS
- **3. Pending requests and timers are cleaned up correctly:** PASS
- **4. Timeout recovery is documented and tested:** PASS
- **5. Initialization/disposal races are handled safely:** PASS
- **6. Generation semantics are consistent:** PASS
- **7. All worker operations have appropriate runtime validation:** PASS
- **8. Browser TypeScript checks pass:** PASS
- **9. Production React uses WorkerIntelligenceClient by default:** PASS
- **10. One application-level runtime owner is established:** PASS
- **11. Existing production routes remain functional:** PASS
- **12. Discover works without Fastify:** PASS
- **13. Product Detail works without Fastify:** PASS
- **14. Compare works without Fastify:** PASS
- **15. My Ecosystem works without Fastify:** PASS
- **16. Graph Explorer works without Fastify:** PASS
- **17. Ask BeforeYouBuy works without Fastify:** PASS
- **18. Existing design and responsive workflows are preserved:** PASS
- **19. All mandatory illustrative financial values remain correct:** PASS
- **20. Captured-price business invariants remain correct:** PASS
- **21. Claim-specific evidence regression coverage is strengthened:** PASS
- **22. Nonempty WASM cost-item pricing is verified:** PASS
- **23. Subscription quantity and billing semantics are correct:** PASS
- **24. Commercial reference prices are accurately labeled:** PASS
- **25. Unsupported features cannot appear as complete eligible estimates:** PASS
- **26. Unknown and incomplete results remain distinguishable:** PASS
- **27. Tapo storage uncertainty is represented honestly:** PASS
- **28. Advisor counterfactuals preserve original scenario state:** PASS
- **29. Actual production website initializes its graph in OPFS:** PASS
- **30. Valid persistent graph reopens without unnecessary reseeding:** PASS
- **31. Temporary memory fallback is visibly disclosed:** PASS
- **32. Worker failure can be recovered through a functional retry:** PASS
- **33. Stale responses cannot contaminate current UI state:** PASS
- **34. Route changes do not unnecessarily recreate the graph runtime:** PASS
- **35. Production static build succeeds:** PASS
- **36. Required WASM and worker assets load correctly:** PASS
- **37. Actual production website operates with Fastify stopped:** PASS
- **38. No unintended application-backend requests occur:** PASS
- **39. No native runtime binaries or secrets are included:** PASS
- **40. Direct SPA routes and reloads work in the tested static environment:** PASS
- **41. Firebase Spark-compatible configuration is prepared:** PASS
- **42. Artifact sizes and runtime performance are measured:** PASS WITH LIMITATION (measured on localhost `vite preview`; live CDN/throttled Firebase Hosting latency remains to be measured in deployment verification)
- **43. Native M7–W2 regression suite remains functional:** PASS
- **44. Existing extension build and tests remain functional:** PASS
- **45. Production static website E2E tests pass:** PASS
- **46. Remaining evidence limitations are documented:** PASS
- **47. Production extension migration has not started:** PASS
- **48. No unauthorized deployment, commit, publication or submission occurred:** PASS

## 17. Remaining Risks and Limitations
- Performance was measured on `127.0.0.1:4174` (`vite preview`), not over live Firebase Hosting CDN or a simulated 3G network throttle.
- Firebase Hosting emulator was not executed locally; `firebase.json` headers/rewrites should be validated with `firebase emulators:start --only hosting` prior to public deploy in W6.
- Production Chrome extension (`extension/`) still targets Fastify HTTP until M8-W4.

## 18. Changed & Created Files
- **Runtime & Shared:** `src/runtime/{worker-protocol.ts,worker-dispatcher.ts,intelligence.worker.ts,worker-intelligence-client.ts}`, `src/graph/{seed-plan.ts,types/graph.ts}`, `src/application/advisor/fact-bundle-builder.ts`, `src/domain/advisor/templates.ts`, `src/api/server.ts`.
- **Frontend (`web/`):** `web/vite.config.ts`, `web/src/vite-env.d.ts`, `web/src/App.tsx`, `web/src/state/runtime-context.tsx`, `web/src/api/{client.ts,contracts.ts}`, `web/src/components/feedback/RuntimeGate.tsx`, `web/src/components/layout/AppShell.tsx`, `web/src/components/ui/StatusBadges.tsx`, `web/src/lib/labels.ts`, `web/src/pages/{ComparePage.tsx,ProductDetailPage.tsx,DiscoverPage.tsx}`.
- **Build, Firebase & Tests:** `package.json`, `firebase.json`, `playwright.config.ts`, `playwright.static.config.ts`, `tests/w2/{runtime-hardening.test.ts,crypto-and-integrity.test.ts,advisor-and-commercial-correctness.test.ts}`, `tests/e2e/{wasm-w2-runtime.spec.ts,static-website.spec.ts}`.

## 19. Screenshot Index (`artifacts/m8-w3-screenshots/`)
1. `01-initial-loading.png` — Initial loading gate before OPFS READY
2. `02-discover-ready.png` — Discover page with Persistent OPFS runtime status pill
3. `03-illustrative-compare.png` — Illustrative comparison (`CloudCam Lite` `$406`, `LocalCam Pro` `$129`)
4. `04-commercial-compare-unsupported.png` — Commercial comparison showing Ring `Hardware only — feature unsupported` + `Reference price`
5. `05-product-detail.png` — Product Detail page (`CloudCam Lite`)
6. `06-my-ecosystem.png` — My Ecosystem custom setup saved
7. `07-graph-explorer-path.png` — Graph Explorer rendering `MatterCam Outdoor` multi-hop graph
8. `08-deterministic-advisor.png` — Deterministic Advisor grounded response (`MatterCam Outdoor` `$213`)
9. `09-memory-fallback-disclosure.png` — Second tab OPFS lock disclosed temporary memory fallback banner
10. `10-runtime-recovery.png` — Simulated fatal worker termination error gate with Retry button
11. `11-mobile-discover.png` — Mobile (`390x844`) Discover viewport
12. `12-mobile-compare.png` — Mobile (`390x844`) Compare viewport

## 20. Recommendation
**GO for M8-W4** (Chrome extension migration), with Firebase Hosting emulator/live CDN latency measurement tracked for the pre-deploy W6 gate.

## 21. Explicit Stop Declaration
M8-W3 is complete and verified. Execution has stopped before any Chrome extension migration, Firebase deployment, Git commit, or hackathon submission.
