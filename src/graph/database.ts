import fs from "node:fs";
import path from "node:path";
import { Database, type Connection, type ParamValue, type Result } from "@relate/relate";
import type { GraphQueryExecutor } from "./executor.js";

export interface DatabaseOpenOptions {
  readOnly?: boolean;
}

export type QueryExecutor = GraphQueryExecutor;

/**
 * Process-scoped handle around an embedded Relate Database + Connection.
 *
 * Relate's Node.js binding holds one writer lease per directory store for the
 * lifetime of the process (no JS close/disconnect API is exposed). Writable
 * filesystem paths are therefore cached in a per-process registry so the same
 * store is never opened twice for writing inside one process.
 */
export class RelateDatabaseHandle implements QueryExecutor {
  private static readonly writableRegistry = new Map<string, RelateDatabaseHandle>();

  private readonly db: Database;
  private readonly conn: Connection;
  readonly uri: string;
  readonly readOnly: boolean;
  private queue: Promise<void> = Promise.resolve();

  private constructor(db: Database, uri: string, readOnly: boolean) {
    this.db = db;
    this.conn = db.connect();
    this.uri = uri;
    this.readOnly = readOnly;
  }

  static open(uri: string, options: DatabaseOpenOptions = {}): RelateDatabaseHandle {
    const readOnly = Boolean(options.readOnly);
    const isMemory = uri === ":memory:";
    const normalizedUri = isMemory ? ":memory:" : path.resolve(uri);

    if (!isMemory && !readOnly) {
      const existing = RelateDatabaseHandle.writableRegistry.get(normalizedUri);
      if (existing) {
        return existing;
      }
      fs.mkdirSync(normalizedUri, { recursive: true });
    }

    const db = Database.open(normalizedUri, readOnly ? { readOnly: true } : undefined);
    const handle = new RelateDatabaseHandle(db, normalizedUri, readOnly);

    if (!isMemory && !readOnly) {
      RelateDatabaseHandle.writableRegistry.set(normalizedUri, handle);
    }

    return handle;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  queryAsync(
    cypher: string,
    params?: Record<string, unknown>
  ): Promise<Result> {
    return this.enqueue(() =>
      this.conn.queryAsync(cypher, params as Record<string, ParamValue> | undefined)
    );
  }

  runInTransaction<T>(
    fn: (tx: QueryExecutor) => Promise<T>
  ): Promise<{ result: T; bookmark: string | null }> {
    return this.enqueue(async () => {
      this.conn.begin();
      const txExecutor: QueryExecutor = {
        queryAsync: (cypher, params) =>
          this.conn.queryAsync(
            cypher,
            params as Record<string, ParamValue> | undefined
          ),
      };
      try {
        const result = await fn(txExecutor);
        const bookmark = this.conn.commit();
        return { result, bookmark };
      } catch (err) {
        try {
          this.conn.rollback();
        } catch {
          // Ignore rollback failure so original error surfaces cleanly.
        }
        throw err;
      }
    });
  }

  checkpoint(): Promise<void> {
    return this.enqueue(async () => {
      if (this.readOnly || this.uri === ":memory:") {
        return;
      }
      this.db.checkpoint();
    });
  }
}
