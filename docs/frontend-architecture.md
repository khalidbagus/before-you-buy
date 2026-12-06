# Frontend Architecture (`web/`)

## Overview

The BeforeYouBuy web application is a TypeScript single-page application built with React 19, React Router 8, Tailwind CSS v4, Lucide icons, and Cytoscape.js. It consumes the Fastify backend API directly and **never performs client-side TCO arithmetic or compatibility inference**. All totals, rankings, requirement evaluations, compatibility statuses, and provenance come deterministically from the Relate graph via REST endpoints.

## Technology Stack

- **Bundler / Dev Server:** `vite@8.4.1` (`web/vite.config.ts`)
- **UI Library:** `react@19.3.1`, `react-dom@19.3.1`
- **Routing:** `react-router@8.5.3` (`BrowserRouter` routes: `/`, `/compare`, `/explore`, `/setup`, `/products/:productId`, `*`)
- **Styling:** `tailwindcss@4.3.5` + `@tailwindcss/vite@4.3.5` (`web/src/styles/globals.css`)
- **Graph Visualization:** `cytoscape@3.35.0`
- **Icons:** `lucide-react@1.88.0`

## Serving Model

- **Production:** `npm run build` compiles `dist/` (Node.js ESM API) and `web/dist/` (static frontend bundle). `src/api/app.ts` mounts `@fastify/static` on `web/dist` and handles unknown `GET` SPA routes by serving `index.html`, while strictly preserving JSON `404` responses for `/api/*`, `/health`, and file extensions such as `/assets/missing.js`.
- **Development:** `npm run dev:api` runs the Fastify server on `127.0.0.1:3000`; `npm run dev:web` starts Vite on `127.0.0.1:5173` proxying `/api` and `/health` to `http://127.0.0.1:3000`.

## Directory Structure

```text
web/
├── index.html
├── public/favicon.svg
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── App.tsx                       # Route tree wrapped in ScenarioProvider + AppShell
    ├── main.tsx                      # React entrypoint + globals.css
    ├── api/
    │   ├── client.ts                 # Typed fetch wrapper w/ AbortSignal
    │   ├── contracts.ts              # Request/Response DTO contracts
    │   └── errors.ts                 # Structured ApiClientError classification
    ├── state/
    │   └── scenario-context.tsx      # Persistent comparison & setup scenario + EvidenceDrawer
    ├── lib/
    │   ├── format-money.ts           # Display-only minor integer currency formatter
    │   ├── format-date.ts            # UTC date formatting & HTTP(S) URL guard
    │   ├── format-insight.ts         # Structured comparison insight generator (no minor-unit leakage)
    │   ├── labels.ts                 # Consumer-friendly label mappings with neutral fallbacks
    │   ├── graph-transform.ts        # ProductGraphResponseDto -> Cytoscape elements & traceConnectedGraphPath
    │   └── storage.ts                # Versioned sessionStorage validation
    ├── components/
    │   ├── layout/AppShell.tsx       # Persistent synthetic disclosure banner + nav + footer
    │   ├── evidence/EvidenceDrawer.tsx
    │   ├── feedback/StatePanels.tsx  # LoadingPanel, ErrorPanel, EmptyPanel
    │   └── ui/
    │       ├── ProductIllustration.tsx
    │       └── StatusBadges.tsx      # Compatibility, Readiness, Requirement, Estimate badges
    ├── features/
    │   ├── comparison/CostCompositionBar.tsx
    │   └── graph/CytoscapeGraph.tsx  # StrictMode-safe Cytoscape lifecycle + zoom/fit/reset handle
    └── pages/
        ├── DiscoverPage.tsx          # /
        ├── ComparePage.tsx           # /compare
        ├── EcosystemPage.tsx         # /setup
        ├── GraphExplorerPage.tsx     # /explore
        ├── ProductDetailPage.tsx     # /products/:productId
        └── NotFoundPage.tsx          # *
```

## Key Invariants

1. **Zero Local Calculation:** `web/src/lib/format-money.ts` only converts backend integer minor units (`amountMinor`, `totalMinor`, `knownSubtotalMinor`) for display. Unresolved estimates always show `+ unknown costs` or `Cost unavailable` — never `$0`.
2. **Strict Separation of Concepts:** Baseline vs Personal/Incremental totals, Compatibility (`Compatible`/`Incompatible`/`Unknown`) vs Readiness (`Ready`/`Not Ready`/`Unknown`), and Mandatory Dependencies vs Optional Add-ons remain visibly separated across every view.
3. **Open-World Setup Semantics:** Blank fields in the Custom Setup editor omit properties instead of sending `false`, keeping unstated hardware or network capabilities as `Unknown`.
4. **Race-Safe Fetching:** Page effects cancel superseded requests using `AbortController` when switching horizons, setup modes, integrations, or graph view modes.
5. **Dual Graph Accessibility:** `GraphExplorerPage` pairs the interactive `CytoscapeGraph` canvas with a keyboard-navigable structured HTML table mirroring every node and relationship.
