# M8-W0 Browser Compatibility and Dependency Audit

**Milestone:** M8-W0  
**Scope:** Audit of all 15 architectural subsystems for browser/Dedicated-Worker compatibility without modifying production runtime code.

---

## 1. Executive Summary

The BeforeYouBuy codebase is already well-layered for a browser-native migration:

- **100% of `src/domain/**` and `src/contracts/**`** are pure TypeScript with zero Node.js or native dependencies.
- **All core application services** (`OwnershipAnalysisService`, `ProductComparisonService`, `CompatibilityAnalysisService`, `ProductCaptureService`, `buildSharedAnalysisContext`, `fact-bundle-builder`, `intelligence-tools`) depend only on the `GraphRepository` interface and pure domain functions, meaning they can run **directly inside a Dedicated Web Worker** without importing `@relate/relate` or Fastify.
- **Only two small `node:crypto` calls** in `src/application/` (`createHash` in `advisor-service.ts`, `randomBytes` in `capture-session-registry.ts`) and one `process.env` reader (`advisor/providers/index.ts`) prevent `src/application/**` from bundling cleanly for the browser today.
- **The `src/graph/queries/*.ts` layer** imports only TypeScript types from `@relate/relate` (`NodeValue`, `RelationshipValue`, `PathValue`, `Result`), with one structural API dependency: `getProductGraph` in `src/graph/queries/dependencies.ts` calls `result.graph()`, which does not exist directly on `@relate/relate-wasm`'s `RelateDb.execute()` return value (though `renderResult([wireJson])` provides an equivalent `graph` object—see `m8-w0-native-wasm-api-matrix.md`).

---

## 2. Classification Matrix (15 Subsystems)

| # | Subsystem | Primary Files | Classification | Browser-Incompatible Symbols |
|---|---|---|---|---|
| 1 | `GraphRepository` interface | `src/graph/repository.ts`, `src/graph/types/graph.ts` | **Browser-safe as written** | None |
| 2 | Native `RelateGraphRepository` | `src/graph/relate/relate-graph-repository.ts` | **Requires runtime-specific adapter** | `RelateDatabaseHandle` (`runInTransaction`, `checkpoint`) |
| 3 | Database lifecycle manager | `src/graph/database.ts` | **Native-only (remain native-only)** | `node:fs`, `node:path`, `@relate/relate` (`Database`, `Connection`) |
| 4 | Schema initialization | `src/graph/schema.ts` | **Requires separation of pure logic from infra** | `RelateDatabaseHandle` type & `db.checkpoint()` call (`SCHEMA_CONSTRAINTS` is pure) |
| 5 | Catalog seeding | `data/catalog/*.ts`, `src/graph/seed/*.ts` | **Split: `data/catalog/` browser-safe; `src/graph/seed/` native-only** | `node:path`, `node:assert/strict`, `process.argv`, `process.env` in `src/graph/seed/*.ts` |
| 6 | Ownership analysis service | `src/application/ownership-analysis-service.ts`, `src/application/analysis-context.ts`, `src/domain/ownership/*.ts` | **Browser-safe as written** | None |
| 7 | Product comparison service | `src/application/product-comparison-service.ts` | **Browser-safe as written** | None |
| 8 | Compatibility analysis service | `src/application/compatibility-analysis-service.ts`, `src/domain/compatibility/*.ts` | **Browser-safe as written** | None |
| 9 | Setup processing | `src/domain/setup/*.ts`, `src/graph/queries/setups.ts` | **Browser-safe after minimal changes** | Type-only `@relate/relate` imports in `src/graph/queries/setups.ts` |
| 10 | Identity resolution | `src/domain/identity/resolve-identity.ts`, `src/application/product-capture-service.ts` | **Browser-safe as written** | None |
| 11 | Capture session registry | `src/application/capture-session-registry.ts` | **Browser-safe after minimal changes** | `node:crypto` (`randomBytes` at L1, L43) |
| 12 | Deterministic advisor | `src/application/advisor/advisor-service.ts`, `fact-bundle-builder.ts`, `intelligence-tools.ts`, `src/domain/advisor/*.ts` | **Browser-safe after minimal changes** | `node:crypto` (`createHash` at L1, L113 of `advisor-service.ts`) |
| 13 | External LLM provider integration | `src/application/advisor/providers/index.ts`, `openai-provider.ts`, `disabled-provider.ts` | **Requires runtime-specific adapter** | `process.env.*` in `providers/index.ts:6-11`; `OPENAI_API_KEY` must never ship in browser bundles |
| 14 | Frontend API client | `web/src/api/client.ts`, `web/src/api/contracts.ts`, `web/src/api/errors.ts` | **Requires runtime-specific adapter** | `fetch("/api/...")` HTTP transport assuming Fastify |
| 15 | Cytoscape graph DTO construction | `src/graph/queries/dependencies.ts` (`getProductGraph`), `web/src/lib/graph-transform.ts` | **Split: `graph-transform.ts` browser-safe; `getProductGraph` needs WASM `Result.graph()` adapter** | `res.graph()` in `src/graph/queries/dependencies.ts:313,359,377,388,401,412,424,432` |

---

## 3. Detailed Module-by-Module Findings

### 3.1 Graph Layer (`src/graph/`)

1. **`src/graph/database.ts`** (Native-only, Complexity: N/A — keep native for CLI/tests)
   - Imports: `node:fs` (L1), `node:path` (L2), `@relate/relate` (L3).
   - Symbols: `RelateDatabaseHandle`, `Database.open`, `db.connect()`, `conn.begin/commit/rollback`, `db.checkpoint()`, `fs.mkdirSync`.
   - Mitigation: Replace at runtime via a `WasmDatabaseHandle` implementing a shared `QueryExecutor` interface inside the Dedicated Worker.

2. **`src/graph/schema.ts`** (Minimal change, Complexity: Low)
   - `SCHEMA_VERSION` (`"2.3.0"`) and `SCHEMA_CONSTRAINTS` (14 constraints) are pure data.
   - `initializeSchema(db)` (L53-77) imports `type RelateDatabaseHandle` and calls `db.checkpoint()` (L70).
   - Mitigation: Accept a generic `QueryExecutor` (with optional `checkpoint?()`).

3. **`src/graph/queries/*.ts`** (`compatibility.ts`, `dependencies.ts`, `helpers.ts`, `products.ts`, `provenance.ts`, `requirements.ts`, `setups.ts`) (Minimal change / Adapter, Complexity: Low–Medium)
   - All 7 files import type-only symbols (`NodeValue`, `RelationshipValue`, `PathValue`, `Result`) from `@relate/relate`.
   - `src/graph/queries/dependencies.ts` (`getProductGraph`, L310–447) calls `res.graph()` 7 times.
   - Mitigation: Define shared graph value types in `src/graph/types/query.ts` (decoupled from `@relate/relate`), and have `WasmQueryExecutor.queryAsync()` return a `QueryResult` whose `.graph()` method decodes via `renderResult([wireJson]).graph` or extracts nodes/relationships from `rows`.

4. **`src/graph/relate/relate-graph-repository.ts`** (Adapter, Complexity: Medium)
   - `seedCatalog` (L287–686) calls `this.db.runInTransaction(async (tx) => ...)` and `await this.db.checkpoint()`.
   - Because `@relate/relate-wasm` lacks multi-statement explicit transactions and `checkpoint()`, a `WasmGraphRepository` (or a `GraphDatabaseAdapter` injected into a shared repository) must use recoverable versioned initialization rather than assuming transactional rollback on `seedCatalog`.

5. **`src/graph/seed/*.ts`** & **`src/poc/*.ts`** (Native-only)
   - CLI scripts using `node:path`, `node:assert/strict`, `node:child_process`, `process.argv`, `process.env`. Not needed in browser bundle; browser worker will import `data/catalog/demo-catalog.ts` and `data/catalog/commercial/commercial-catalog.ts` directly.

### 3.2 Application Layer (`src/application/`)

1. **`src/application/advisor/advisor-service.ts`** (Minimal change, Complexity: Trivial)
   - Line 1: `import { createHash } from "node:crypto";`
   - Line 113: `return createHash("sha256").update(normalized).digest("hex").slice(0, 16);`
   - Mitigation: Replace with a pure-TS synchronous SHA-256 or deterministic FNV-1a/WebCrypto hash helper (note `computeContextSignature` is synchronous, so a ~40-line pure-TS SHA-256 or async `crypto.subtle.digest` works without changing callers if pure-TS sync is used).
   - Existing tests: `tests/advisor/advisor-deterministic.test.ts`, `tests/advisor/provider-fallback.test.ts`.

2. **`src/application/capture-session-registry.ts`** (Minimal change, Complexity: Trivial)
   - Line 1: `import { randomBytes } from "node:crypto";`
   - Line 43: `const token = randomBytes(24).toString("base64url");`
   - Mitigation: Use `globalThis.crypto.getRandomValues(new Uint8Array(24))` + base64url encoding (works in both Node 20+ and all modern browsers/Workers).
   - Existing tests: `tests/api-capture.test.ts`.

3. **`src/application/advisor/providers/index.ts`** (Runtime adapter, Complexity: Trivial)
   - Lines 6–11: reads `process.env.ADVISOR_LLM_MODE`, `process.env.OPENAI_API_KEY`, `process.env.OPENAI_MODEL`.
   - Mitigation: In browser worker, instantiate `DisabledAdvisorProvider` directly (never import `providers/index.ts` or embed `OPENAI_API_KEY`).

4. **Pure Browser-Safe Application Services** (Zero changes required):
   - `src/application/ownership-analysis-service.ts`
   - `src/application/product-comparison-service.ts`
   - `src/application/compatibility-analysis-service.ts`
   - `src/application/product-capture-service.ts`
   - `src/application/analysis-context.ts`
   - `src/application/errors.ts`
   - `src/application/advisor/fact-bundle-builder.ts`
   - `src/application/advisor/intelligence-tools.ts`
   - `src/application/advisor/providers/disabled-provider.ts`

### 3.3 Domain, Contracts & Data (`src/domain/`, `src/contracts/`, `data/catalog/`)

- All files in `src/domain/**` (ownership, compatibility, identity, setup, capture, advisor), `src/contracts/**` (`zod` schemas), and `data/catalog/**` are **100% browser-safe as written**.

### 3.4 API & Frontend (`src/api/`, `web/src/`)

- `src/api/**`: Fastify HTTP server, `@fastify/static`, `node:fs`, `node:path`, `process.exit`. Native-only; will be replaced in the browser by the Dedicated Worker message router.
- `web/src/api/client.ts`: Uses `fetch("/api/...")`. In W1/W2, will be switched behind an `IntelligenceClient` interface to communicate with the Dedicated Worker via `postMessage`.
- `web/src/lib/graph-transform.ts`: Pure TypeScript (`transformGraphToCytoscape`, `traceConnectedGraphPath`), **100% browser-safe as written**.

---

## 4. Recommended Worker Boundary

```text
Main Thread (React + Vite)
  └── Typed IntelligenceClient (postMessage + requestId correlation)
        │
        ▼ (Dedicated Module Worker)
  ├── RelateDb (@relate/relate-wasm, OPFS-backed or :memory: fallback)
  ├── WasmQueryExecutor + GraphRepository (WasmGraphRepository)
  ├── Application Services (Ownership, Comparison, Compatibility, Capture, Advisor [deterministic])
  └── Domain Engines + Canonical Catalog Seed Data (data/catalog/*)
```

All `RelateDb` handles, Cypher queries, catalog seeding, and domain/application computations stay inside the Dedicated Worker; only typed request/response DTOs cross `postMessage`.
