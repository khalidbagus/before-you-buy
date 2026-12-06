import initWasm, {
  RelateDb,
  renderResult,
  type InitInput,
} from "@relate/relate-wasm";
import { isWasmTrap } from "@relate/relate-wasm/trap.js";
import {
  GraphQueryError,
  type GraphQueryExecutor,
  type NormalizedQueryResult,
} from "../executor.js";
import { normalizeWasmQueryResult } from "./wasm-wire-adapter.js";

export type WasmBackingMode = "opfs" | "memory";

export interface WasmOpenOptions {
  mode: WasmBackingMode;
  storeName?: string;
  readOnly?: boolean;
  allowMemoryFallback?: boolean;
  wasmInput?: InitInput | Promise<InitInput>;
}

const OPFS_NAME_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

let wasmModuleInitialized = false;

export async function ensureRelateWasmInitialized(
  wasmInput?: InitInput | Promise<InitInput>
): Promise<void> {
  if (wasmModuleInitialized) return;
  if (wasmInput !== undefined) {
    await initWasm({ module_or_path: wasmInput });
  } else {
    await initWasm();
  }
  wasmModuleInitialized = true;
}

export function validateOpfsStoreName(storeName: string): string {
  if (!OPFS_NAME_REGEX.test(storeName)) {
    throw new GraphQueryError(
      "storage_error",
      `Invalid OPFS storeName "${storeName}". Must match ^[A-Za-z0-9_-]{1,64}$.`
    );
  }
  return storeName;
}

/**
 * Worker-scoped handle around a `@relate/relate-wasm` `RelateDb` instance.
 */
export class WasmDatabaseHandle implements GraphQueryExecutor {
  private db: RelateDb | null;
  readonly backingMode: WasmBackingMode;
  readonly requestedMode: WasmBackingMode;
  readonly fallbackUsed: boolean;
  readonly fallbackReason: string | null;
  readonly storeName: string | null;
  readonly readOnly: boolean;
  private disposed = false;

  private constructor(
    db: RelateDb,
    meta: {
      backingMode: WasmBackingMode;
      requestedMode: WasmBackingMode;
      fallbackUsed: boolean;
      fallbackReason: string | null;
      storeName: string | null;
      readOnly: boolean;
    }
  ) {
    this.db = db;
    this.backingMode = meta.backingMode;
    this.requestedMode = meta.requestedMode;
    this.fallbackUsed = meta.fallbackUsed;
    this.fallbackReason = meta.fallbackReason;
    this.storeName = meta.storeName;
    this.readOnly = meta.readOnly;
  }

  static async open(options: WasmOpenOptions): Promise<WasmDatabaseHandle> {
    await ensureRelateWasmInitialized(options.wasmInput);

    const readOnly = Boolean(options.readOnly);
    const requestedMode = options.mode;

    if (requestedMode === "memory") {
      const db = new RelateDb(readOnly, null);
      return new WasmDatabaseHandle(db, {
        backingMode: "memory",
        requestedMode,
        fallbackUsed: false,
        fallbackReason: null,
        storeName: null,
        readOnly,
      });
    }

    const storeName = validateOpfsStoreName(options.storeName ?? "");
    try {
      const db = await RelateDb.open(`opfs://${storeName}`, readOnly, null);
      return new WasmDatabaseHandle(db, {
        backingMode: "opfs",
        requestedMode,
        fallbackUsed: false,
        fallbackReason: null,
        storeName,
        readOnly,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (options.allowMemoryFallback) {
        const memDb = new RelateDb(readOnly, null);
        return new WasmDatabaseHandle(memDb, {
          backingMode: "memory",
          requestedMode,
          fallbackUsed: true,
          fallbackReason: msg,
          storeName: null,
          readOnly,
        });
      }
      throw new GraphQueryError("storage_error", msg, {
        isWasmTrap: isWasmTrap(err),
        cause: err,
      });
    }
  }

  async queryAsync(
    cypher: string,
    params?: Record<string, unknown>
  ): Promise<NormalizedQueryResult> {
    if (this.disposed || !this.db) {
      throw new GraphQueryError(
        "runtime_error",
        "WasmDatabaseHandle has been disposed."
      );
    }

    const paramsJson = params ? JSON.stringify(params) : null;
    let wireJson: string;
    try {
      wireJson = this.db.execute(cypher, paramsJson);
    } catch (err) {
      const trapped = isWasmTrap(err);
      throw new GraphQueryError(
        "runtime_error",
        err instanceof Error ? err.message : String(err),
        { isWasmTrap: trapped, cypher, cause: err }
      );
    }

    return normalizeWasmQueryResult(wireJson, renderResult, cypher);
  }

  reset(): void {
    if (this.disposed || !this.db) {
      throw new GraphQueryError(
        "runtime_error",
        "Cannot reset a disposed WasmDatabaseHandle."
      );
    }
    try {
      this.db.reset();
    } catch (err) {
      throw new GraphQueryError(
        "storage_error",
        err instanceof Error ? err.message : String(err),
        { isWasmTrap: isWasmTrap(err), cause: err }
      );
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.db) {
      try {
        this.db.free();
      } catch {
        // Ignore double-free or already trapped handle
      }
      this.db = null;
    }
  }
}
