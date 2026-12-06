# M8-W0 Feasibility Report (Firebase Spark, Chrome MV3, Performance & Acceptance)

**Project:** BeforeYouBuy  
**Milestone:** M8-W0 (Relate WASM Feasibility, Browser Compatibility Audit & Executable Browser PoC)  
**Technical Recommendation:** **CONDITIONAL GO**

---

## 1. Performance & Bundle Measurements

Measured on Windows (`Node v26.12.1`, `Chromium 159.0.8154.6`, headless) against the **production static build** (`npm run wasm:poc:build` + `npm run wasm:poc:preview` on `http://127.0.0.1:4173`, single-iteration instrumented run unless noted):

| Metric | Observed Value | Notes |
|---|---|---|
| `relate_bg.wasm` raw size | `7,337,548` bytes (`7,337.54 kB`) | Content-hashed in `dist/assets/relate_bg-CTAZTGEE.wasm` |
| `relate_bg.wasm` gzipped size | `2,724.41 kB` | Reported by Vite build |
| Worker bundle (`worker-*.js`) raw size | `43.00 kB` | Includes `relate.js`, `trap.js`, `opfs.js`, `snippets/.../opfs.js`, fixtures, decoder |
| Main entry (`index-*.js` + `index.html`) | `2.72 kB` + `2.16 kB` (`1.17 kB` + `0.99 kB` gzip) | Diagnostic shell |
| Total main dist (`index.html` + `assets/`) | `7,385,445` bytes (`7.39 MB`) | Excludes optional `relate-wasm-raw/` debug copy (`7,375,052` bytes) |
| Cold WASM initialization (`initWasm`) | `502.6 ms` (Test 1) / `280.2 ms` (Test 2) | Dedicated module worker |
| Warm worker WASM initialization | `38.4 ms` | Subsequent worker in same browser context |
| In-memory DB creation (`new RelateDb`) | `13.2 ms` | |
| OPFS DB open (`RelateDb.open`) | `61.8 ms` (new/reload) / `34.6 ms` (reopen) | |
| Fixture graph seeding (W0 MatterCam) | `93.8 ms` | 5 Products, 5 Offers, 3 Deps, assertions |
| Mandatory dependency traversal (`REQUIRES*1..5`) | `21.3 ms` | MatterCam Outdoor -> Bridge -> Power Adapter |
| Result decoding (`decodeMandatoryDependencies`) | `0.4 ms` | Pure JS |

*Caveat:* These timings are from the small W0 fixture graph, not the full 174-node / 337-relationship catalog.

---

## 2. Phase K1 — Firebase Hosting Spark Feasibility (Research & Planning Only)

- **Quotas (Spark No-Cost Plan):** 10 GB storage, 10 GB/month data transfer, $0/month, no credit card/Blaze required. At `~2.72 MB` gzipped per cold `.wasm` transfer, 10 GB/month supports ~3,600+ cold uncached downloads/month; with HTTP caching, repeat visits transfer 0 bytes for `.wasm`.
- **HTTPS & OPFS Context:** Firebase Hosting serves all sites over HTTPS (`*.web.app` / `*.firebaseapp.com`), providing the secure context required for OPFS (`FileSystemSyncAccessHandle` in Dedicated Workers).
- **WASM MIME Type & Caching:** Firebase Hosting serves `.wasm` as `application/wasm` by default; `firebase.json` should still explicitly configure `"Content-Type": "application/wasm"` for `**/*.wasm` and `Cache-Control: public, max-age=31536000, immutable` for hashed `/assets/**` bundles.
- **SPA Rewrites:** Standard `rewrites: [{ "source": "**", "destination": "/index.html" }]` works cleanly without interfering with `/assets/*.wasm` or `/assets/worker-*.js` as long as static files exist at those paths.
- **Cross-Origin Isolation (`COOP`/`COEP`):** **Not required.** `@relate/relate-wasm@1.5.0` does not use `SharedArrayBuffer` or pthreads; verified working in Chromium without COOP/COEP headers.
- **Suitability:** **Suitable** for Firebase Hosting Spark. Actual live Spark deployment remains to be verified in W3/W4.

---

## 3. Phase K2 — Chrome MV3 Extension Feasibility (Research & Planning Only)

Inspected `extension/wxt.config.ts`, `extension/entrypoints/background.ts`, `extension/entrypoints/sidepanel/App.tsx`, and `extension/src/api/client.ts`:
- **Current blocker:** `extension/src/api/client.ts:3` hardcodes `http://127.0.0.1:3000` (`host_permissions: ["http://127.0.0.1:3000/*"]`).
- **CSP Requirement:** Chrome MV3 `extension_pages` CSP prohibits `'unsafe-eval'` and requires `'wasm-unsafe-eval'` to compile WebAssembly:
  ```json
  "content_security_policy": {
    "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';"
  }
  ```
- **Dedicated Worker & Origin Isolation:** Side panel (`sidepanel.html`) can spawn a Dedicated Module Worker bundling local `@relate/relate-wasm` assets (`relate_bg.wasm` packaged inside the extension, no remote WASM). However, **extension-origin OPFS (`chrome-extension://<id>`) is completely separate from website-origin OPFS (`https://<app>.web.app`)**.
- **Side-Panel Lifetime & `activeTab`:** `background.ts` opens `sidePanel` on toolbar click and injects `/extract.js` via `activeTab` + `scripting`. Closing the side panel terminates its worker; re-opening recreates it.
- **Recommendation:** **Extension-local in-memory WASM graph** (`new RelateDb`) seeded from bundled catalog data inside the side panel's Dedicated Worker for M8-W4, avoiding multi-handle OPFS lock contention when the side panel opens/closes rapidly, while keeping `activeTab` capture 100% local and private. (Documented feasibility only; not executed in extension runtime during W0.)

---

## 4. Phase L — M7 Correctness Backlog (Preserved & Untouched)

All 11 M7 backlog items remain open and documented:
- **A.** Weak semantic grounding in optional LLM advisor (W2/W3).
- **B.** Hardcoded dependency hop depth (`maxDepth` defaults) (W1/W2).
- **C.** Overly broad evidence assignment (W2).
- **D.** Incorrect subscription amount presentation (W2).
- **E.** Unsupported natural-language intent handling (W2).
- **F.** Insufficient evidence for selected Tapo microSD card (data/W2).
- **G.** Incorrect generic price freshness and availability classification (W2).
- **H.** Incomplete claim-level commercial evidence associations (data/W2).
- **I.** Unsupported feature configurations presented as complete ownership estimates (W2).
- **J.** Incomplete native Chrome toolbar and live retailer verification (W4).
- **K.** Unverified `FeatureAssertion` uniqueness — **Confirmed in W0 F3** (`featureAssertionDuplicateCount: 2`); fix in W1 `SCHEMA_CONSTRAINTS`.

---

## 5. Acceptance Criteria Summary (28 Criteria)

All 20 Critical Criteria pass (Criteria 11 & 16–18 pass with documented architectural conditions/adapters for W1). Criterion 21–28 pass (H7 live trap reproduction explicitly marked `PASS WITH LIMITATION` as `isWasmTrap` API was verified on non-trap errors and worker recreation was verified, while an intentional Rust panic trap was not forced). Full matrix is in `m8-w0-handover.md`.
