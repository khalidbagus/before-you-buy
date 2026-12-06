import { BaseGraphRepository } from "../base-graph-repository.js";
import { GraphQueryError, type GraphQueryExecutor } from "../executor.js";
import type { SeedResult } from "../repository.js";
import { initializeSchema, SCHEMA_CONSTRAINTS, SCHEMA_VERSION } from "../schema.js";
import {
  computeCatalogFingerprint,
  executeCatalogSeed,
  verifyCanonicalGraphIntegrity,
  type IntegrityVerificationResult,
  type SeedFailureStage,
} from "../seed-plan.js";
import type {
  CatalogSeedData,
  CatalogStats,
  SchemaInitResult,
} from "../types/graph.js";
import type { WasmDatabaseHandle } from "./wasm-database-handle.js";

export interface WasmInitMetaRecord {
  id: string;
  schemaVersion: string;
  catalogFingerprint: string;
  catalogVersions: string[];
  status: "INITIALIZING" | "READY";
  updatedAt: string;
}

export interface WasmCatalogInitResult {
  schemaVersion: string;
  catalogFingerprint: string;
  reseeded: boolean;
  recoveredFromIncomplete: boolean;
  activeConstraintsCount: number;
  integrity: IntegrityVerificationResult;
  combinedStats: CatalogStats;
  timingsMs: {
    schemaMs: number;
    seedMs: number;
    validateMs: number;
    totalMs: number;
  };
}

class ReadyGuardedExecutor implements GraphQueryExecutor {
  constructor(
    private readonly inner: GraphQueryExecutor,
    private readonly isReady: () => boolean
  ) {}

  queryAsync(cypher: string, params?: Record<string, unknown>) {
    if (!this.isReady()) {
      throw new GraphQueryError(
        "storage_error",
        "WasmGraphRepository is not READY; catalog initialization has not completed."
      );
    }
    return this.inner.queryAsync(cypher, params);
  }
}

export class WasmGraphRepository extends BaseGraphRepository {
  private ready = false;
  private readonly rawHandle: WasmDatabaseHandle;

  constructor(handle: WasmDatabaseHandle) {
    let repoRef: WasmGraphRepository | null = null;
    const guarded = new ReadyGuardedExecutor(handle, () =>
      repoRef ? repoRef.ready : false
    );
    super(guarded);
    this.rawHandle = handle;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    repoRef = this;
  }

  get isReady(): boolean {
    return this.ready;
  }

  get backingMode() {
    return this.rawHandle.backingMode;
  }

  get fallbackUsed(): boolean {
    return this.rawHandle.fallbackUsed;
  }

  get fallbackReason(): string | null {
    return this.rawHandle.fallbackReason;
  }

  get storeName(): string | null {
    return this.rawHandle.storeName;
  }

  /**
   * Direct access for internal integrity/diagnostic checks during initialization.
   */
  private async rawStats(
    catalogContext?: "illustrative" | "commercial"
  ): Promise<CatalogStats> {
    const wasReady = this.ready;
    this.ready = true;
    try {
      return await this.getCatalogStats(catalogContext);
    } finally {
      this.ready = wasReady;
    }
  }

  initializeSchema(): Promise<SchemaInitResult> {
    return initializeSchema(this.rawHandle);
  }

  async seedCatalog(catalog: CatalogSeedData): Promise<SeedResult> {
    await this.initializeSchema();
    const catalogContext = await executeCatalogSeed(this.rawHandle, catalog);
    this.ready = true;
    const stats = await this.getCatalogStats(catalogContext);
    return {
      catalogVersion: catalog.catalogVersion,
      bookmark: null,
      stats,
    };
  }

  async readInitMeta(): Promise<WasmInitMetaRecord | null> {
    const res = await this.rawHandle.queryAsync(
      `MATCH (m:_InitMeta {id: 'catalog'})
       RETURN m.schemaVersion AS schemaVersion,
              m.catalogFingerprint AS catalogFingerprint,
              m.catalogVersions AS catalogVersions,
              m.status AS status,
              m.updatedAt AS updatedAt`
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      id: "catalog",
      schemaVersion: String(row.schemaVersion ?? ""),
      catalogFingerprint: String(row.catalogFingerprint ?? ""),
      catalogVersions: Array.isArray(row.catalogVersions)
        ? row.catalogVersions.map(String)
        : [],
      status:
        row.status === "READY" || row.status === "INITIALIZING"
          ? row.status
          : "INITIALIZING",
      updatedAt: String(row.updatedAt ?? ""),
    };
  }

  /**
   * Versioned, recoverable catalog initialization lifecycle:
   * Inspect _InitMeta -> Determine if recovery needed -> Create & verify 15 constraints ->
   * Execute shared canonical seed plan -> Verify graph integrity -> Write READY marker.
   */
  async initializeCatalogs(
    catalogs: readonly CatalogSeedData[],
    options?: {
      forceReseed?: boolean;
      failAtStage?: SeedFailureStage;
      nowIso?: string;
    }
  ): Promise<WasmCatalogInitResult> {
    const tTotal0 = performance.now();
    this.ready = false;
    const fingerprint = computeCatalogFingerprint(catalogs);
    const existingMeta = await this.readInitMeta();

    const matchesCurrent =
      existingMeta !== null &&
      existingMeta.status === "READY" &&
      existingMeta.schemaVersion === SCHEMA_VERSION &&
      existingMeta.catalogFingerprint === fingerprint;

    let schemaMs = 0;
    let seedMs = 0;
    let validateMs = 0;
    let reseeded = false;
    let recoveredFromIncomplete = false;

    if (matchesCurrent && !options?.forceReseed) {
      // Verify constraints & integrity without unnecessary reseeding
      const tVal0 = performance.now();
      const showRes = await this.rawHandle.queryAsync("SHOW CONSTRAINTS");
      this.ready = true;
      const integrity = await verifyCanonicalGraphIntegrity(this, catalogs);
      validateMs = Math.round((performance.now() - tVal0) * 100) / 100;

      if (showRes.rows.length >= SCHEMA_CONSTRAINTS.length && integrity.valid) {
        const combinedStats = await this.getCatalogStats();
        return {
          schemaVersion: SCHEMA_VERSION,
          catalogFingerprint: fingerprint,
          reseeded: false,
          recoveredFromIncomplete: false,
          activeConstraintsCount: showRes.rows.length,
          integrity,
          combinedStats,
          timingsMs: {
            schemaMs: 0,
            seedMs: 0,
            validateMs,
            totalMs: Math.round((performance.now() - tTotal0) * 100) / 100,
          },
        };
      }
      // Existing metadata claimed READY, but integrity check failed -> recover
      this.ready = false;
      recoveredFromIncomplete = true;
    } else if (existingMeta !== null) {
      recoveredFromIncomplete = true;
    }

    // Mark INITIALIZING before mutating
    await this.rawHandle.queryAsync(
      `MERGE (m:_InitMeta {id: 'catalog'})
       SET m.schemaVersion = $schemaVersion,
           m.catalogFingerprint = $catalogFingerprint,
           m.catalogVersions = $catalogVersions,
           m.status = 'INITIALIZING',
           m.updatedAt = $updatedAt`,
      {
        schemaVersion: SCHEMA_VERSION,
        catalogFingerprint: fingerprint,
        catalogVersions: catalogs.map((c) => c.catalogVersion),
        updatedAt: options?.nowIso ?? new Date().toISOString(),
      }
    );

    if (options?.failAtStage === "before_constraints") {
      throw new Error("Injected failure before_constraints");
    }

    const tSchema0 = performance.now();
    const schemaRes = await this.initializeSchema();
    schemaMs = Math.round((performance.now() - tSchema0) * 100) / 100;

    const tSeed0 = performance.now();
    for (let i = 0; i < catalogs.length; i++) {
      await executeCatalogSeed(
        this.rawHandle,
        catalogs[i],
        i === 0 ? { failAtStage: options?.failAtStage } : undefined
      );
    }
    seedMs = Math.round((performance.now() - tSeed0) * 100) / 100;
    reseeded = true;

    const tVal0 = performance.now();
    // Temporarily enable ready so verifyCanonicalGraphIntegrity can query via Repo
    this.ready = true;
    const integrity = await verifyCanonicalGraphIntegrity(this, catalogs);
    validateMs = Math.round((performance.now() - tVal0) * 100) / 100;

    if (!integrity.valid) {
      this.ready = false;
      throw new GraphQueryError(
        "storage_error",
        `Canonical graph integrity verification failed: ${integrity.failures.join("; ")}`
      );
    }

    if (options?.failAtStage === "before_marker") {
      this.ready = false;
      throw new Error("Injected failure before_marker");
    }

    await this.rawHandle.queryAsync(
      `MERGE (m:_InitMeta {id: 'catalog'})
       SET m.schemaVersion = $schemaVersion,
           m.catalogFingerprint = $catalogFingerprint,
           m.catalogVersions = $catalogVersions,
           m.status = 'READY',
           m.updatedAt = $updatedAt`,
      {
        schemaVersion: SCHEMA_VERSION,
        catalogFingerprint: fingerprint,
        catalogVersions: catalogs.map((c) => c.catalogVersion),
        updatedAt: options?.nowIso ?? new Date().toISOString(),
      }
    );

    const combinedStats = await this.rawStats();
    return {
      schemaVersion: SCHEMA_VERSION,
      catalogFingerprint: fingerprint,
      reseeded,
      recoveredFromIncomplete,
      activeConstraintsCount: schemaRes.activeConstraints.length,
      integrity,
      combinedStats,
      timingsMs: {
        schemaMs,
        seedMs,
        validateMs,
        totalMs: Math.round((performance.now() - tTotal0) * 100) / 100,
      },
    };
  }
}
