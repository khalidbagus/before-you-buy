# BeforeYouBuy

> **Know what you're really buying.**  
> Graph-powered product ownership, total cost of ownership (TCO), and compatibility intelligence running **100% browser-natively** on **Relate by Neo4j** (`@relate/relate-wasm@1.5.0`), **React 19**, **Tailwind CSS v4**, **Cytoscape.js**, and a serverless **Chrome MV3 Side Panel Extension** (WXT).

---

## 1. The Purchasing Problem
Shoppers buying smart-home devices rarely see the true cost of ownership on a product page. A \$79 camera may require a \$39 proprietary bridge and \$8/month in cloud storage (\$406 over 36 months), or fail to work locally without a microSD slot or Ethernet router port.

## 2. Key Capabilities
- **Recursive Multi-Hop Dependency & TCO Analysis** (`12m`, `36m`, `60m` in integer minor units) across required hardware, recurring subscriptions, consumables, and replacement items.
- **Owned-Equipment Savings** (`Baseline` vs `Personal Incremental` totals based on hubs/bridges/gear you already own).
- **Feature-Eligible Ranking & Honest Uncertainty** (distinguishing `supported`, `unsupported_feature` hardware-only totals, `unknown`, and `reference_msrp` official pricing without live stock claims).
- **3-Valued Open-World Compatibility & Technical Readiness** (`compatible`, `incompatible`, `unknown`).
- **Interactive Relate Graph Explorer** (`Ownership`, `Compatibility`, `Evidence` views, depth `1–5`, connected-path focus, and source citations).
- **Deterministic Graph-Grounded Purchase Advisor** (no external LLM API required; every figure and claim cites Relate graph facts and source IDs).
- **Serverless Chrome MV3 Side Panel Extension** (`activeTab` on-demand capture, identity resolution, and captured-price `$402` vs catalog `$406` comparison).

## 3. Meaningful Relate Usage
BeforeYouBuy models products, offers, price observations, merchants, dependency assertions, technical requirements, compatibility assertions, feature assertions, and sources as a canonical property graph (`Schema v2.3.1`, `15` uniqueness constraints, `174` domain nodes, `337` relationships, `20` catalog products). Variable-length Cypher traversals (`*1..5`) resolve multi-hop dependencies, avoid double-counting shared hubs across cameras, and project subgraphs directly to Cytoscape.

## 4. Browser-Native Architecture
```text
+-----------------------------------+      +------------------------------------+
|  BeforeYouBuy Web App (web/dist)  |      |  Chrome MV3 Extension (.output/)   |
|  React 19 + Cytoscape + Router    |      |  Side Panel + activeTab Extractor  |
+-----------------+-----------------+      +------------------+-----------------+
                  | Typed Worker Protocol                     | Typed Worker Protocol
                  v                                           v
+-----------------------------------+      +------------------------------------+
|  Dedicated Intelligence Worker    |      |  Extension Intelligence Worker     |
|  @relate/relate-wasm@1.5.0 (OPFS) |      |  @relate/relate-wasm@1.5.0 (Mem)   |
+-----------------------------------+      +------------------------------------+
        (Firebase Hosting Spark: static delivery only — zero backend)
```
Both the production website and the Chrome extension execute the **exact same TypeScript domain engines, Cypher queries, and application services** inside Dedicated Module Workers backed by `@relate/relate-wasm@1.5.0`:
- **Static Website (`web/dist/`):** Persists the canonical Relate graph in browser **OPFS** (`storageMode: "opfs"`) with automatic recovery and an explicitly disclosed in-memory fallback (`storageMode: "memory"`) when OPFS is locked by another tab or unavailable. Firebase Hosting serves only static files; there is **zero hosted intelligence backend**.
- **Chrome MV3 Extension (`extension/.output/chrome-mv3/`):** Runs an extension-local Relate WASM worker with an intentional **temporary local in-memory graph** (`storageMode: "memory"`), requiring **zero localhost server** and **zero broad host permissions** (`activeTab`, `scripting`, `sidePanel`, `storage` only).

## 5. Website Instructions (Live & Local)
- **Live Public Website (Firebase Hosting Spark):** https://beforeyoubuy-relate.web.app (verified with Relate WASM + OPFS, `application/wasm`, immutable asset caching, and zero backend requests).
- **Local static preview (without Fastify):**
  ```bash
  npm ci
  npm run build:web:static
  npm run preview:web:static
  ```
  Then open `http://127.0.0.1:4174`.

## 6. Chrome Extension Installation (Unpacked MV3)
1. Download `beforeyoubuy-chrome-mv3.zip` (and `SHA256SUMS.txt`) from [Releases (v0.1.0)](https://github.com/khalidbagus/before-you-buy/releases/tag/v0.1.0) and extract it (or build locally with `npm run build:extension` -> `extension/.output/chrome-mv3/`).
2. Open `chrome://extensions/` in Google Chrome / Chromium and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder (containing `manifest.json` at its root).
4. Pin **BeforeYouBuy** in the Chrome toolbar if desired.
5. **Try with the synthetic retailer fixture (no Fastify required):**
   ```bash
   npx --yes serve -l 4180 .
   ```
   Open `http://127.0.0.1:4180/tests/fixtures/retailers/cloudcam-lite-promo-75.html` and click the **BeforeYouBuy** toolbar icon to capture `$75` -> `$402` (`$363` with owned hub).

## 7. Reproducible Local Builds & Native Development
- **Verified runtime:** Node `v26.12.1`, npm `11.20.0` (clean `npm ci` tested).
- **Playwright browsers (for E2E suites):** `npx playwright install chromium`
- **Commands:**
  - `npm run typecheck` / `npm run typecheck:browser` / `npm run typecheck:extension`
  - `npm run build:web:static` (browser-native static site -> `web/dist/`)
  - `npm run build:extension` (serverless MV3 extension -> `extension/.output/chrome-mv3/`)
  - `npm run build` & `npm start` (optional native Node/Fastify + `@relate/relate` server for local development)

## 8. Testing
- `npm test` — Full Vitest unit & integration suite (domain engines, native Relate, capture-attempt race router, captured-price advisor, runtime hardening).
- `npm run test:wasm` — WASM wire adapter, protocol, and schema tests.
- `npm run test:e2e:static` — End-to-end Playwright suite against the static `web/dist/` build with Fastify stopped.
- `npm run test:e2e:extension:wasm` — End-to-end Playwright suite against unpacked `extension/.output/chrome-mv3/` with Fastify stopped.
- `npm run test:e2e` & `npm run test:e2e:extension` — Legacy native Fastify HTTP regression suites.

## 9. Catalog & Evidence Model
BeforeYouBuy enforces strict isolation between:
- **Illustrative Demo Catalog (`illustrative-v1.1.0`):** Synthetic demonstration cameras (`CloudCam Lite`, `LocalCam Pro`, `MatterCam Outdoor`, `SecureView Battery`) and synthetic retailer fixtures (`tests/fixtures/retailers/`).
- **Commercial US Catalog (`commercial-us-v1.0.0`):** Curated US USD snapshot (`Ring Indoor Cam (2nd Gen)`, `TP-Link Tapo C120`, `eufyCam S330`) using official reference MSRP (`reference_msrp`, merchant availability unverified) and source citations.

## 10. Privacy Model
- **Zero background browsing surveillance:** Capture runs only on explicit `activeTab` user gesture.
- **Session-only transient capture state:** Extension capture state lives in `browser.storage.session` (never persisted to `storage.local` or uploaded to any backend), with URL credential/tracking/token stripping.
- **Independent origins:** Website OPFS storage and extension in-memory sessions never share capture tokens or private data across origins.

## 11. Known Limitations
- Physical Chrome toolbar click (`chrome.action.onClicked`) and live third-party retailer capture are pending manual desktop verification via [`docs/migration/m8-w5-manual-toolbar-checklist.md`](docs/migration/m8-w5-manual-toolbar-checklist.md) (automated E2E suites test the compiled extension and synthetic HTML fixtures).
- Commercial catalog covers a curated US/USD smart-home camera subset using reference MSRP (`reference_msrp`) rather than live merchant stock/pricing.

## 12. Attribution & Licensing
- Built with `@relate/relate@1.5.0`, `@relate/relate-wasm@1.5.0`, React 19, Vite 8, Tailwind CSS v4, Cytoscape.js, Zod, Fastify 5, and WXT 0.21.5.
- **Project License:** [MIT License](LICENSE)
- **Repository URL:** https://github.com/khalidbagus/before-you-buy
