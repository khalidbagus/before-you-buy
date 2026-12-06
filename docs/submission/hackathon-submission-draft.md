# BeforeYouBuy — Hackathon Submission Draft (M8-W6)

**Competition:** Relate by Neo4j Hackathon  
**Deadline:** December 11, 2026 at 6:00 PM PST (December 12, 2026 at 09:00 WIB)  
**Status:** Draft submission copy ready for owner Devpost review — NOT submitted.

---

## Project Title & Tagline

- **Title:** BeforeYouBuy
- **Tagline:** Know what you're really buying — uncover hidden hardware dependencies, subscriptions, and real multi-year ownership costs before checkout.
- **Demo URL:** https://beforeyoubuy-relate.web.app
- **Public GitHub Repository:** https://github.com/khalidbagus/before-you-buy (Topics: `relate`, `relate-neo4j-hackathon`)
- **Extension Release Asset:** https://github.com/khalidbagus/before-you-buy/releases/tag/v0.1.0 (`beforeyoubuy-chrome-mv3.zip` + `SHA256SUMS.txt`)

## Elevator Pitch
BeforeYouBuy is a 100% browser-native graph intelligence platform and Chrome Side Panel companion powered by Relate WASM that uncovers multi-hop hardware dependencies, recurring subscriptions, and real 12/36/60-month total cost of ownership before you buy — with zero hosted backend.

## Inspiration
Smart-home product pages advertise sticker prices, not the proprietary hubs, power adapters, microSD cards, and mandatory cloud subscriptions required to actually use them. Flat comparison tables fail when two cameras share the same hub, when an adapter is two hops away in a dependency chain, or when a buyer already owns compatible equipment.

## What It Does
- **Browser-Native Graph Ownership Analysis:** Computes deterministic 12-, 36-, and 60-month total cost of ownership in integer minor units (`$406` vs `$129` illustrative; commercial US device comparisons with feature-profile filtering and owned-hub deductions).
- **Multi-Hop Dependency & Compatibility Explorer:** Traverses `REQUIRES*1..5` chains (e.g., `MatterCam Outdoor -> Matter Bridge -> Power Adapter`), deduplicates shared hardware, and surfaces evidence-backed `SUPPORTED_BY` citations in an interactive Cytoscape graph.
- **Deterministic Purchase Advisor ("Ask BeforeYouBuy"):** Answers cost-driver, hardware/subscription dependency, and feature-limitation questions strictly from verified graph facts and claim-specific sources.
- **Serverless Chrome MV3 Side Panel:** Captures product identity and listing price via least-privilege `activeTab` injection, reconciles captured offers against catalog pricing (`$402` captured vs `$406` catalog, `$363` with owned hub), and executes its own local Relate WASM memory graph.

## How We Built It & Meaningful Relate Usage
- **Shared Runtime-Neutral Core:** A single TypeScript `GraphRepository` + `BaseGraphRepository` and deterministic domain engines run identically on Node (`@relate/relate@1.5.0`) and in the browser (`@relate/relate-wasm@1.5.0`).
- **Canonical Property Graph:** Schema `v2.3.1` enforces `15` uniqueness constraints across `174` canonical nodes and `337` relationships (isolated Illustrative and Commercial US catalogs).
- **Website & Extension Isolation:** The web app (`web/dist/`) runs Relate WASM inside a Dedicated Module Worker with OPFS persistence (and automatic lock fallback to in-memory storage). The Chrome MV3 extension (`extension/.output/chrome-mv3/`) runs an independent local Relate WASM worker (`storageMode: "memory"`) with serialized capture-attempt orchestration and session-only transient storage.

## Built With
- `@relate/relate-wasm` (`1.5.0`) & `@relate/relate` (`1.5.0`)
- TypeScript, React `19.3.1`, React Router `8.5.3`, Vite `8.4.1`, Cytoscape `3.35.0`
- WXT `0.21.5` (Chrome MV3 Extension), Zod `4.6.7`
- Vitest (`32` files, `162` tests), Playwright (`14` E2E specs across `5` suites), Firebase Hosting (Spark static delivery only)

## Challenges Encountered
- Bridging native `@relate/relate` and `@relate/relate-wasm` wire differences (node/relationship/path decoding, explicit transaction absence, and OPFS exclusive-handle locking across tabs) via `WasmWireAdapter` and `ReadyGuardedExecutor`.
- Eliminating MV3 background capture-state races, overlapping injection races, and stale side-panel scenario pairings without broadening `activeTab` permissions.

## Accomplishments & What We Learned
- Eliminated the hosted backend requirement for both the production static website and Chrome MV3 extension while preserving exact numerical parity (`$406` / `$402` captured / `$363` owned-hub).
- Learned how to structure deterministic integer-minor-unit financial engines on top of browser-local Cypher graph traversals with strict schema/fingerprint integrity verification (`a6f8d15d53e67ca3`).

## Known Limitations & Future Roadmap
- **Limitations:** Commercial catalog currently covers a curated US/USD smart-home camera subset (`reference_msrp` is not live merchant availability); browser production runtime uses deterministic advisor templates without external LLM keys; live third-party retailer capture depends on page structured metadata (`json_ld`/`dom`) and `activeTab` user gesture.
- **Roadmap:** Expand verified commercial hardware categories, add user-authored local setup profiles, and support community-curated graph packs.

## Significant AI-Assisted Development Disclosure
AI coding assistants were used during architecture planning, TypeScript/WASM adapter implementation, test authoring, and documentation drafting. All graph schemas, financial invariants, security audits, and automated Vitest/Playwright verification suites were executed and verified locally in this repository.

---

## Demo Video Storyboard (112 seconds — strictly under 2:00 Devpost limit)

> **Primary Storyboard (112s — if Physical Chrome Toolbar Gate passes):**
1. **0:00–0:10 — The Problem (10s):** Show a `$75` smart-camera listing and ask what it actually costs to own over 3 years.
2. **0:10–0:32 — Serverless Extension Capture (22s):** Click the BeforeYouBuy toolbar icon -> Side Panel opens -> confirm `CloudCam Lite` at `$75` -> show `$402` 36-month ownership cost (hub + recurring cloud plan) running in extension-local Relate WASM.
3. **0:32–0:44 — Owned Equipment Savings (12s):** Switch setup to `Owns Proprietary Hub` -> total drops immediately to `$363` with `$39` deduction explained.
4. **0:44–1:08 — Hosted Website & Multi-Hop Relate Graph (24s):** Switch to the live Firebase Hosting site (`0` backend requests, `Powered by Relate WASM · Persistent OPFS`). Open Graph Explorer on `MatterCam Outdoor` to reveal the `Matter Bridge -> Power Adapter` 2-hop `REQUIRES` chain.
5. **1:08–1:28 — Commercial Compare & Feature Eligibility (20s):** Switch to **Commercial (US)** + `Recorded event history` + `Local storage` -> show Ring flagged `Hardware Acquisition Only (Feature Unsupported)` + `Reference MSRP`, Tapo microSD note, and eufy HomeBase 3 savings.
6. **1:28–1:42 — Ask BeforeYouBuy Advisor (14s):** Trigger deterministic advisor explanation grounded in graph facts and `SUPPORTED_BY` citations.
7. **1:42–1:52 — Architecture & Close (10s):** Highlight browser-native Relate WASM (`2.3.1` schema, `174` nodes, `337` rels, zero hosted backend) + **BeforeYouBuy — Know what you're really buying.**

> **Website-First Fallback Storyboard (112s — use if Physical Chrome Toolbar Gate remains pending):**
> Replace `0:10–0:44` with Discover + Compare on the live Firebase Hosting site (`CloudCam Lite` `$406` vs `LocalCam Pro` `$129`, then `Owns Proprietary Hub` `$367`), and in `1:42–1:52` honestly state that the unpacked Chrome MV3 extension shares the same local Relate WASM runtime for `activeTab` capture.
