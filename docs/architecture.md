# BeforeYouBuy — Architecture (M4)

## Layered Dependency Flow

```text
HTTP Request (Fastify 5 + Zod 4)
  -> SharedAnalysisContext (setup normalization + single dependency resolution)
  -> Application Services (OwnershipAnalysisService, CompatibilityAnalysisService, ProductComparisonService)
  -> GraphRepository Abstraction (RelateGraphRepository -> RelateDatabaseHandle)
  -> Pure Domains: Ownership (src/domain/ownership/) + Setup (src/domain/setup/) + Compatibility (src/domain/compatibility/)
  -> Typed Evidence-Backed Response
```

## Module Boundaries

1. **Graph Layer (`src/graph/`):**
   - `RelateDatabaseHandle` owns a single writable `Database` + `Connection` per directory store per process, serializing `conn.queryAsync()` and `begin()`/`commit()`/`rollback()` transactions via an internal promise queue.
   - Performs no authoritative financial arithmetic in Cypher; returns raw dependency paths, offers, price observations, assertions, `UserSetup` data, and `result.graph()` projections.
2. **Pure Domain Layer (`src/domain/ownership/`):**
   - Zero imports from Fastify, Relate, database handles, or HTTP types.
   - `condition-evaluator.ts`: explicit deterministic evaluation of `conditionCode`s.
   - `dependency-resolver.ts`: path applicability, cycle/depth truncation checks, assertion conflict detection, cost-sharing quantity aggregation (`shared` vs `per_parent`), and `UserSetup` product ownership deduction.
   - `price-selector.ts`: deterministic offer/subscription/costItem price selection with freshness and provenance tracking.
   - `tco-engine.ts`: integer-minor-unit calculations for one-time, recurring, and scheduled replacement items with independent baseline & incremental completeness.
3. **Application Layer (`src/application/`):**
   - `OwnershipAnalysisService`: coordinates repository reads, domain resolution, price selection, and TCO calculation using a single captured `asOf`.
   - `ProductComparisonService`: compares 2–5 independent purchase alternatives on identical horizon/currency/region/setup/`asOf` without combining shared baskets or ranking incomplete estimates.
4. **HTTP Layer (`src/api/`):**
   - `buildApp()` separates Fastify app construction (testable with `app.inject()`) from `server.ts` (startup catalog existence check, `127.0.0.1:3000` binding, graceful shutdown).
   - `app.close()` stops HTTP traffic cleanly; Relate's native directory lock is released when the owning OS process exits.
