# M8-W5 Handover — Final Release Hardening, Capture Integrity, Reproducibility & Submission Readiness

**Project:** BeforeYouBuy (`before-you-buy@0.1.0`)  
**Milestone:** M8-W5  
**Schema Version:** `2.3.1`  
**Catalog Fingerprint (`catalogHash`):** `a6f8d15d53e67ca3`  
**Git Status:** `master`, `0` commits, `0` remotes (no unauthorized push, deploy, or submission performed)

---

## 1. Executive Summary

M8-W5 completes final release hardening for the frozen browser-native Relate WASM architecture across both the static web application (`web/dist/`) and the serverless Chrome MV3 extension (`extension/.output/chrome-mv3/`). All automated TypeScript checks, production builds, catalog verifications, Vitest suites (`30` files / `153` tests), Playwright suites (`14` specs total across `test:e2e`, `test:e2e:extension`, `test:e2e:wasm`, `test:e2e:static`, `test:e2e:extension:wasm`), Firebase Hosting emulator checks, clean-environment `npm ci` reproducibility, and release security audits passed with exit code `0`.

Physical Chrome toolbar invocation (Gate #24) and live third-party retailer capture (Gate #25) remain explicitly marked `NOT TESTED` in automated runs and are documented for manual execution in [`m8-w5-manual-toolbar-checklist.md`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/docs/migration/m8-w5-manual-toolbar-checklist.md).

---

## 2. Pre-W5 Backup & Repository Boundary Verification

- **Backup Created:** `d:\personal-project\hackathons\relate-neo4j-221126\backups\before-you-buy-m8-w5-pre-20261206-164626` (`ROBOCOPY_EXIT=1`, `845` files).
- **Git State:** Branch `master`, `0` commits, `0` remotes (`git remote -v` empty).
- **Frozen Constraints Honored:** Zero Firebase deployments, zero billing changes, zero Chrome Web Store uploads, zero Git commits/pushes, zero hackathon submissions.

---

## 3. Capture-Attempt Integrity & Privacy Hardening (Phases B, C, E)

- [`extension/src/capture/extract-product.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/extension/src/capture/extract-product.ts): Tightened `sanitizePageUrl()` with `SENSITIVE_PARAMS` (`token`, `auth`, `session`, `sessionid`, `sid`, `key`, `apikey`, `api_key`, `secret`, `email`, `password`, `passwd`, `sig`, `signature`, `code`, `state`, `access_token`, `id_token`).
- [`extension/src/state/session.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/extension/src/state/session.ts): Added `captureId: string | null`, `CaptureAttemptRecord`, `ACTIVE_ATTEMPT_STORAGE_KEY = "beforeyoubuy.activeCaptureAttempt.v1"`, and `validateCaptureSessionState()`.
- [`extension/src/capture/capture-router.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/extension/src/capture/capture-router.ts): Implemented pure runtime-validated capture-attempt router (`beginCaptureAttempt`, `handleExtractionMessage`, `invalidateOnNavigation`, `invalidateOnTabSwitch`, `invalidateOnTabClosed`).
- [`extension/entrypoints/extract.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/extension/entrypoints/extract.ts): Reads and deletes `window.__BYB_CAPTURE_ATTEMPT_ID__` and attaches `captureId` on `BYB_EXTRACTION_RESULT` / `BYB_EXTRACTION_ERROR`.
- [`extension/entrypoints/background.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/extension/entrypoints/background.ts): Uses `browser.storage.session` exclusively (no `storage.local` fallback), runs `cleanupLegacyLocalCaptureKey()` on startup, binds `captureId` on `action.onClicked`, routes `runtime.onMessage` through `handleExtractionMessage`, and wires `tabs.onUpdated`, `tabs.onActivated`, `tabs.onRemoved`.
- [`extension/entrypoints/sidepanel/App.tsx`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/extension/entrypoints/sidepanel/App.tsx): Clears stale `captureResult`, `selectedProductId`, `userConfirmedMatch`, `analysis`, and `advisorAnswer` on `stale_navigation`, errors, or `runtimeSnap.stage === "failed"`; enforces monotonic `captureSeqRef` and `advisorSeqRef`; cleans up both `unsubRuntime()` and `browser.storage.onChanged.removeListener(listener)`.
- [`tests/extension/capture-router.test.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/tests/extension/capture-router.test.ts): `4/4` tests passed.

---

## 4. Captured-Price Advisor Context Correctness (Phase D)

- [`src/contracts/advisor.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/src/contracts/advisor.ts) & [`src/application/advisor/advisor-service.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/src/application/advisor/advisor-service.ts): Added `capturedRootOffer` to `advisorBaseSchema`, `AdvisorExplainInput`, `computeContextSignature()`, and `tools.analyzeProduct()` (single-product and counterfactual paths).
- [`extension/src/api/client.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/extension/src/api/client.ts): Passes `capturedRootOffer` to `explainWithAdvisor()`.
- [`tests/w2/advisor-captured-price.test.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/tests/w2/advisor-captured-price.test.ts): `1/1` test passed (`$402.00` captured, `$406.00` catalog, `$363.00` owned hub, `$210.00` 12m, `CAPTURE_TOKEN_INVALID`).

---

## 5. E2E Hardening (Phases F, G)

- [`tests/e2e/extension-serverless.spec.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/tests/e2e/extension-serverless.spec.ts): Added `captureId` correlation and `"Explain cost"` `$402.00` assertion (`1 passed` in `20.7s`).
- [`tests/e2e/static-website.spec.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/tests/e2e/static-website.spec.ts): Added React Router `<NavLink>` click, `goBack()`, `status.generation === 1`, and Graph Explorer structured table assertions (`Matter Bridge`, `Power Adapter`, `REQUIRES`) (`1 passed` in `24.9s`).
- [`tests/e2e/extension.spec.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/tests/e2e/extension.spec.ts): Updated `invokeCompiledCaptureOnFixture` to register `activeCaptureAttempt` in `chrome.storage.session` and inject `window.__BYB_CAPTURE_ATTEMPT_ID__` before executing `/extract.js` (`1 passed` in `25.8s`).
- [`tests/e2e/wasm-w2-runtime.spec.ts`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/tests/e2e/wasm-w2-runtime.spec.ts): Rebuilt `experiments/relate-wasm/dist` via `npm run wasm:poc:build` so `computeContextSignature` matches `nativeServices.advisorService` (`5 passed` in `51.7s` across `test:e2e:wasm`).

---

## 6. Firebase Hosting Emulator & Clean-Environment Reproducibility (Phases I, J)

- **Firebase Hosting Emulator (`firebase-tools@15.38.1`, Node `v26.12.1`, npm `11.20.0`):**
  - `npx -y firebase-tools@latest emulators:exec --only hosting --project demo-beforeyoubuy ...` exited `0`.
  - Verified HTTP `200` on `/`, `/compare?products=prod-cloudcam-lite`, `/products/prod-cloudcam-lite`, `/products/prod-cloudcam-lite/`, `/setup`, `/explore`, `/assets/index-*.js`, `/assets/intelligence.worker-*.js`, `/assets/relate_bg-*.wasm` (`Content-Type: application/wasm`).
  - Verified HTTP `404` on `/nonexistent-route`, `/assets/nonexistent.js`, `/assets/nonexistent.wasm`.
- **Clean-Environment Reproducibility:**
  - Isolated copy verified `npm ci` (`249` packages, `0` vulnerabilities), `typecheck`, `typecheck:browser`, `typecheck:extension`, `build:web:static`, and `build:extension` all exited `0` (`CLEAN_REPRO_SUCCESS=true`).

---

## 7. Release Security Audit & Release Candidate Artifacts (Phases K, L)

- **Security Audit on `web/dist/` (6 files) and `extension/.output/chrome-mv3/` (11 files):**
  - `bgStorageLocalSet = 0`, `bgStorageLocalRemove = 1`
  - `manifest.version = "0.1.0"`, `manifest.permissions = ["activeTab", "scripting", "sidePanel", "storage"]`, `manifest.host_permissions = null`
  - `simulateFatalWorkerFailureHits = 0`, `secretHits = 0`, `relateDbInBuilds = 0`
- **Release Candidate Directory:** `artifacts/release-candidate/`
  - `beforeyoubuy-web-static.zip` (`3,024,426` bytes, SHA-256 `7a6d84496dbb3c4ea86df7dfcb3ae4b4d278be138d3816722169c601a548e109`)
  - `beforeyoubuy-chrome-mv3.zip` (`2,870,480` bytes, SHA-256 `63dfb0cd178d595125f6a35ccd4f64b52539ebd6684cf5011a457d1eb10e4f59`)
  - `SHA256SUMS.txt`
  - `release-manifest.json`
  - `verification-summary.md`

---

## 8. Documentation & Submission Drafts (Phases M, N)

- [`.gitignore`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/.gitignore) (added `web/dist-http/`, `extension/.output-http/`, `artifacts/.tmp-*`)
- [`README.md`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/README.md)
- [`docs/submission/hackathon-submission-draft.md`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/docs/submission/hackathon-submission-draft.md)
- [`docs/migration/m8-w5-manual-toolbar-checklist.md`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/docs/migration/m8-w5-manual-toolbar-checklist.md)

---

## 9. Complete Final Regression Matrix

| Command | Exit | Result |
| --- | --- | --- |
| `npm run typecheck` | `0` | Passed |
| `npm run typecheck:browser` | `0` | Passed |
| `npm run typecheck:extension` | `0` | Passed |
| `npm run build` | `0` | Passed |
| `npm run build:web:static` | `0` | Passed (`web/dist/`) |
| `npm run build:web:http` | `0` | Passed (`web/dist-http/`) |
| `npm run build:extension` | `0` | Passed (`extension/.output/chrome-mv3/`) |
| `npm run build:extension:http` | `0` | Passed (`extension/.output-http/chrome-mv3/`) |
| `npm run wasm:poc:build` | `0` | Passed (`experiments/relate-wasm/dist/`) |
| `npm run verify:catalog` | `0` | `109` nodes, `218` rels, `15` constraints, `12` checks |
| `npm run verify:commercial` | `0` | `65` nodes, `119` rels, `4` checks |
| `npm test` | `0` | `30` files, `153` tests passed |
| `npm run test:wasm` | `0` | `4` files, `13` tests passed |
| `npm run test:e2e` | `0` | `6` passed |
| `npm run test:e2e:extension` | `0` | `1` passed |
| `npm run test:e2e:wasm` | `0` | `5` passed |
| `npm run test:e2e:static` | `0` | `1` passed |
| `npm run test:e2e:extension:wasm` | `0` | `1` passed |

---

## 10. M7 A–K & 38-Gate Readiness Summary

- **M7 Capabilities A–K (Browser-Native WASM Parity):** All 11 capabilities (A: recursive dependency traversal, B: TCO 12/36/60m, C: recurring subscriptions, D: consumables/replacements, E: owned-equipment savings, F: evidence-backed compatibility, G: technical readiness, H: feature-specific comparison, I: product identity resolution, J: browser extension product capture + captured-price advisor, K: interactive Cytoscape graph + deterministic advisor) verified via Vitest and Playwright E2E.
- **38-Gate Release Matrix:**
  - **Gates 1–23, 26–38:** **PASS** (verified by automated Vitest, Playwright WASM/static/extension suites, Firebase Hosting emulator, clean-environment `npm ci`, and security audit).
  - **Gate 24 (Physical Chrome Toolbar Icon Invocation):** `NOT TESTED` in automation — execute [`m8-w5-manual-toolbar-checklist.md`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/docs/migration/m8-w5-manual-toolbar-checklist.md).
  - **Gate 25 (Live Third-Party Retailer DOM Capture):** `NOT TESTED` in automation — execute [`m8-w5-manual-toolbar-checklist.md`](file:///d:/personal-project/hackathons/relate-neo4j-221126/before-you-buy/docs/migration/m8-w5-manual-toolbar-checklist.md).
