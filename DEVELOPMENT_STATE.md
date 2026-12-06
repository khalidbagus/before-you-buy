# BeforeYouBuy — Development State

**Last updated:** 2026-12-06  
**Current phase:** M6.1 Complete (Stopped pending Lead Technical Architect review)

## Milestone Status

| Milestone | Status | Notes |
|---|---|---|
| **M0** — Environment Reconnaissance & Relate Verification | **Completed** | Windows 11 Pro x64, Node `v26.12.1`, npm `11.20.0`, `@relate/relate@1.5.0` verified. |
| **M1** — Relate Proof of Concept | **Completed** | Minimal persistent directory POC (`src/poc/`) and 5 Vitest tests. |
| **M2** — Graph Foundation, Schema & Curated Catalog | **Completed** | Canonical schema, `GraphRepository`, `RelateGraphRepository`, 14 Vitest tests. |
| **M3** — Backend API & Deterministic TCO Engine | **Completed + Audited** | Fastify `5.12.8`, Zod `4.6.7`, integer-minor-unit TCO engine, regression checks verified. |
| **M4** — Evidence-Backed Compatibility & User Ecosystem | **Completed** | `RequirementAssertion` schema `2.1.0` (14 constraints), catalog `illustrative-v1.1.0` (109 nodes, 218 rels), pure setup/compatibility domain, `CompatibilityAnalysisService`, `POST /api/compatibility`, `GET /api/setup-options`. |
| **M5 + M5.1** — Web Application, Graph Visualization & Refinements | **Completed** | React 19 + Vite 8 + Tailwind v4 + Cytoscape 3.35 SPA served by `@fastify/static@11.0.0`, consumer-facing structured insights (`format-insight.ts`, zero `minor units`), human-readable labels (`labels.ts`), progressive-disclosure Graph Explorer (`traceConnectedGraphPath`), mobile-first Compare hierarchy (`390x844` / `375x667`), high-contrast open-world Ecosystem setup. |
| **M6** — Chrome MV3 Extension, Identity Resolution & Controlled Capture | **Accepted (Conditional)** | WXT `0.21.5` + `@wxt-dev/module-react@1.2.2` Chrome MV3 Side Panel extension (`activeTab`, `scripting`, `sidePanel`, `storage`, `http://127.0.0.1:3000/*`), JSON-LD/`@graph`/DOM extraction, deterministic identity resolution (`src/domain/identity/resolve-identity.ts`), `POST /api/capture`, request-scoped `capturedRootOffer` override on `/api/analyze`, loopback/`chrome-extension://` CORS guard, 10 synthetic retailer HTML fixtures. |
| **M6.1** — Commercial US Catalog, Feature-Based Ownership & Extension Hardening | **Completed** | Schema `2.2.0` (`catalogContext` isolation across all nodes/edges), `commercial-us-v1.0.0` (Ring Indoor Cam 2nd Gen, TP-Link Tapo C120 + Samsung 128GB PRO Endurance / Tapo Care, eufyCam S330 Add-on + HomeBase 3, 3 commercial setups), `usageProfile` + `storagePreference` + `featureFulfillment` + non-double-charging path arbitration, server-side `captureToken` product binding (`400 CAPTURED_OFFER_PRODUCT_MISMATCH`), loopback `Host` header guard (`403 FORBIDDEN_HOST`), `ALLOWED_EXTENSION_ORIGINS`, MPN/conflict/kit-vs-addon identity hardening, blocked ambiguous variant CTA + stale edit invalidation + compact confirmed summary + human-readable labels, Web Catalog Switcher (`Commercial (US)` / `Illustrative Demo`), commercial fixtures & E2E suites. |

## Versions & Metadata

- **Schema Version:** `2.2.0` (`14` unique constraints)
- **Catalog Versions:** `illustrative-v1.1.0` (`109` nodes, `218` relationships) & `commercial-us-v1.0.0` (`57` nodes, `103` relationships)
- **Backend Dependencies:** `@relate/relate@1.5.0`, `fastify@5.12.8`, `@fastify/static@11.0.0`, `zod@4.6.7`
- **Frontend Dependencies:** `react@19.3.1`, `react-dom@19.3.1`, `react-router@8.5.3`, `cytoscape@3.35.0`, `lucide-react@1.88.0`
- **Extension / Tooling DevDependencies:** `wxt@0.21.5`, `@wxt-dev/module-react@1.2.2`, `typescript@7.0.2`, `vite@8.4.1`, `@vitejs/plugin-react@6.3.1`, `tailwindcss@4.3.5`, `@tailwindcss/vite@4.3.5`, `vitest@5.1.2`, `@playwright/test@1.65.2`, `tsx@4.23.15`, `@types/node@26.6.11`, `@types/react@19.3.3`, `@types/react-dom@19.3.0`, `@types/cytoscape@3.31.0`

## Implemented API Endpoints & Production Serving

- `GET /health`
- `GET /api/products` (with single-query `lowestOfferSummary`)
- `GET /api/products/:productId`
- `GET /api/products/:productId/graph` (`?maxDepth=1..5&view=all|ownership|compatibility|evidence`)
- `GET /api/setups/:setupId`
- `GET /api/setup-options`
- `POST /api/analyze` (supports optional request-scoped `capturedRootOffer` root-only price override)
- `POST /api/compatibility`
- `POST /api/compare`
- `POST /api/capture` (non-mutating canonical identity preview & URL sanitization)
- `GET /fixtures/retailers/:slug` (read-only synthetic demonstration retailer HTML fixtures)
- `GET /*` (`@fastify/static` SPA fallback serving `web/dist/index.html`)

## Test & Build Verification Status

- `npm run seed:catalog` + `npm run verify:catalog` (`109` illustrative nodes, `218` illustrative rels, `14` constraints)
- `npm run seed:commercial` + `npm run verify:commercial` (`57` commercial nodes, `103` commercial rels, verified HTTPS citations)
- `npm run typecheck` + `npm run typecheck:extension`: PASS (`0` errors across API, Web, and Extension)
- `npm run build` + `npm run build:extension`: PASS (`dist/`, `web/dist/`, `extension/.output/chrome-mv3/`)
- `npm test`, `npm run test:e2e`, `npm run test:e2e:extension`: PASS
- Visual QA Screenshots: `artifacts/qa/m6_1/01..11.png` captured and visually inspected.

## Remaining Issues / Notes

- Commercial catalog covers curated US USD camera models observed `2026-12-05`; unknown configurations/subscriptions (such as standalone eufyCam S330 cloud plans) are reported explicitly as `unknown`.
- Native Chrome OS toolbar button invocation cannot be synthesized directly via headless Playwright and requires the documented manual toolbar checklist when verifying browser-shell UI outside E2E scripting tests.
- M7+ (AI explanations / MCP / publishing) have NOT been started.
- No `git commit` or `git push` created per governance rules.

## M6.2, M7.0 & M7.1 Update (Commercial Correctness & Graph-Grounded Purchase Advisor)
- **M6.2 Commercial Correctness & Evidence Refinements:**
  - Added Relate-persisted `FeatureAssertion` nodes (`HAS_FEATURE_ASSERTION`, `SUPPORTED_BY`), `RequirementAssertion.lifecycleScope` (`initial_setup`), and `UserSetup.configuredProductIds` (`ALREADY_CONFIGURED_EQUIPMENT`) in schema `2.3.0` (14 constraints preserved).
  - Removed hardcoded `prod-comm-eufycam-s330-addon` check in `OwnershipAnalysisService`; `featureFulfillment` and `storageAlternatives` are now driven by Relate `FeatureAssertion` records and evaluated dependency paths.
  - Added monthly + annual subscription price observations (Ring Solo `$4.99/mo` & `$49.99/yr`, Tapo Care `$3.49/mo` & `$34.99/yr`) with `billingPreference` selection, plus TP-Link FAQ 3048 Endurance microSD provenance.
  - Added `featureEligibleBaselineRanking` / `featureEligibleIncrementalRanking` and fixed `buildComparisonInsight` so unsupported/unknown feature products are excluded from feature-eligible rankings and false integration notices are omitted when 0 integrations are requested.
  - **M6 Native Chrome Toolbar Verification Status:** Unpacked extension build (`dist/extension`), automated WXT/Playwright E2E tests (`npm run test:e2e:extension`), and loopback/CORS/capture-session security tests are verified; interactive native Chrome toolbar icon click + `activeTab` verification on live third-party retail sites remains a manual local browser check outside headless CI.
- **M7.0 Deterministic Graph-Grounded Purchase Advisor:**
  - Implemented read-only `AdvisorIntelligenceTools`, `buildFactBundle`, `validateAdvisorGrounding`, `buildDeterministicExplanation`, `AdvisorService`, and `/api/advisor/{capabilities,explain,ask}`.
  - Integrated `AdvisorPanel` into `ComparePage` and `ProductDetailPage` (with counterfactual setup previews, stale-answer invalidation, and evidence/graph deep links) and lightweight quick actions in the Chrome extension side panel.
- **M7.1 Optional LLM-Assisted Advisor:**
  - Implemented `DisabledAdvisorProvider` (default) and opt-in `OpenAiAdvisorProvider` (`ADVISOR_LLM_MODE=llm_assisted` + `OPENAI_API_KEY`) with outbound secret/HTML/captureToken scrubbing, strict grounding validation, and automatic deterministic fallback.
