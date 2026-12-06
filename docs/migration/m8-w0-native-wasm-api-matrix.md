# M8-W0 Native vs WASM API Matrix

**Native Package:** `@relate/relate@1.5.0`  
**WASM Package:** `@relate/relate-wasm@1.5.0` (integrity: `sha512-SmGrJMqaRWU8dPgGdPkHeb1i8o9HPo7YZOijlxNFvnR5jB82bOdzyml43yOqsGZCeCcUPP3VCri8uZ/STrvD4g==`)

---

## 1. API Comparison Table

| Operation | Native API (`@relate/relate@1.5.0`) | WASM API (`@relate/relate-wasm@1.5.0`) | Verified Behavior in M8-W0 | Compatibility Implication |
|---|---|---|---|---|
| **Module Initialization** | Synchronous `require` / C ABI v2 load | `await init(wasmUrl)` (default export `__wbg_init`) or `initSync(bytes)` | Cold init in Chromium Dedicated Worker: `280.2 ms`–`502.6 ms`; warm worker init: `38.4 ms` | Must be async; pass `@relate/relate-wasm/relate_bg.wasm?url` in Vite |
| **In-Memory DB** | `Database.open(":memory:")` + `db.connect()` | `new RelateDb(readOnly?, preview?)` | Verified in Chromium worker (`openDbMs: 13.2 ms`) | Direct 1:1 replacement inside worker |
| **Persistent DB** | `Database.open(dirPath, { readOnly })` | `await RelateDb.open("opfs://<name>", readOnly?, preview?)` | Verified in Chromium Dedicated Worker (`openDbMs: 61.8 ms`); `<name>` must match `^[A-Za-z0-9_-]{1,64}$`; throws on page thread | Must run inside Dedicated Module Worker (not page thread, Service Worker, or SharedWorker) |
| **Single Query** | `await conn.queryAsync(cypher, params)` -> `Result` | `db.execute(cypher, paramsJson)` -> `string` (JSON wire envelope) | Returns `{ columns, rows, stats, error }`; engine errors return in `error` field without throwing | Wrap in `WasmQueryExecutor` that parses JSON and normalizes errors |
| **Multi-Statement Script** | Loop `conn.queryAsync` inside `runInTransaction` | `db.executeScript(script, paramsJson)` -> `string[]` | Executes sequentially, stops on first error; **not atomic across statements** | Cannot replace `runInTransaction`; use recoverable versioned init |
| **Explicit Transactions** | `conn.begin()`, `conn.commit()`, `conn.rollback()` | **Not exposed** (`RelateDb.prototype` has only `free`, `executeScript`, `execute`, `reset`) | Verified `hasBegin=false`, `hasCommit=false`, `hasRollback=false` | `RelateGraphRepository.seedCatalog()` cannot rely on multi-statement rollback |
| **Checkpoint / Flush** | `db.checkpoint()` | **Not exposed** (OPFS uses `FileSystemSyncAccessHandle` slots) | Verified persisted across `page.reload()`, `worker.terminate()`, and browser restart without explicit checkpoint | `initializeSchema` / `seedCatalog` must make `checkpoint()` optional |
| **Disposal / Reset** | Process-scoped writer lease (no JS `close()`) | `db.free()`, `db[Symbol.dispose]()`, `db.reset()` | Verified `db.free()` releases OPFS `storage locked` handle so Tab 2 can open | Enables clean worker shutdown and OPFS lock handoff |
| **Node Value Shape** | `{ kind: "node", elementId, id, labels, properties }` | `{ kind: "node", id, labels, properties }` (no `elementId`) | Verified in Chromium wire envelope | Adapter must map `String(n.id)` or canonical IDs when `elementId` is absent |
| **Relationship Value Shape** | `{ kind: "relationship", elementId, id, type, startElementId, endElementId, startId, endId, properties }` | `{ kind: "relationship", id, type, start_node, end_node, properties }` | Verified in Chromium wire envelope (`start_node`, `end_node`) | **Critical discrepancy:** decoder must read `start_node`/`end_node` |
| **Graph Projection** | `result.graph()` -> `{ nodes, relationships }` | `renderResult([wireJson])` -> JSON `{ graph: { nodes, rels } }` | Verified `renderResult` returns `rels` (not `relationships`) with `start_node`/`end_node` | `getProductGraph` requires a WASM `Result.graph()` adapter |
| **Fatal Crash Detection** | C ABI `RelateError` | `isWasmTrap(err)` from `@relate/relate-wasm/trap.js` | Export verified; returns `false` on normal JS/Cypher errors | Worker should catch `isWasmTrap(err)` and recreate worker |

---

## 2. Documentation Discrepancies Observed

1. **`RelateDb.open()` concurrency:** Multi-tab concurrent open on the same `opfs://<name>` throws `"storage locked: opfs://<name>"` due to exclusive `FileSystemSyncAccessHandle`.
2. **Wire envelope & `renderResult` field names:** Native `@relate/relate` uses `elementId`, `startElementId`, `endElementId`, and `result.graph().relationships`, whereas `@relate/relate-wasm@1.5.0` emits `id`, `start_node`, `end_node`, and `renderResult().graph.rels`.
3. **No `Symbol.dispose` requirement in older TS libs:** `relate.d.ts` declares `[Symbol.dispose]()`, so `skipLibCheck: true` (or `esnext` lib) is required in TypeScript configs.
