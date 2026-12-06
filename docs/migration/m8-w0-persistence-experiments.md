# M8-W0 Transactions, Recovery, and OPFS Persistence Experiments

All experiments were executed in **real Chromium (`159.0.8154.6`)** against the static production build (`http://127.0.0.1:4173`), with evidence recorded in `artifacts/m8-w0-browser-evidence.json`.

---

## 1. Phase G — Transactions & Initialization Recovery

| Experiment | Observed Behavior | Implication |
|---|---|---|
| **G1: Single-Statement Atomicity** | Executed `CREATE (a:TxProbe {k: 'g1-new'}) CREATE (b:TxProbe {k: 'existing'})` where `existing` violated a uniqueness constraint. Returned `semantic error: ConstraintValidationFailed: tx_g1_uniq uniqueness`. Subsequent query for `g1-new` returned `cnt = 0`. | Single Cypher statements roll back on constraint failure. |
| **G2: `executeScript` Failure** | Executed 3-statement script: (1) valid `CREATE (step: 1)`, (2) syntax error, (3) valid `CREATE (step: 3)`. Returned **2 envelopes** (step 1 succeeded with `nodes_created: 1`; step 2 returned syntax error; step 3 did not run). `step: 1` **persisted** (`persistedSteps: [1]`), and DB remained usable (`RETURN 42` succeeded). | `executeScript` is **NOT** atomic across statements. |
| **G3: Explicit Transactions** | Inspected `RelateDb.prototype`: `["constructor", "__destroy_into_raw", "free", "executeScript", "execute", "reset"]`. No `begin`, `commit`, or `rollback`. | `seedCatalog` cannot rely on multi-statement rollback; requires idempotent recoverable initialization. |
| **G4: Interrupted Initialization Recovery** | Opened `opfs://byb_w0_rec_<ts>`, created constraints, seeded only `MatterCam Outdoor` without `_InitMeta` marker, freed DB, reopened. Marker check returned `wasReadyBeforeRecovery: false`. Idempotent recovery re-ran `MERGE`-based seeding, validated `prodCount === 5`, and wrote `_InitMeta { version: "w0-recovery-v1", status: "READY" }`. Final `matterCamCount === 1` (zero duplicates). | Versioned `_InitMeta` marker + `MERGE` constraints safely recover from interrupted seeding without deleting unrelated OPFS data. |

---

## 2. Phase H — OPFS Persistence & Worker Lifecycle

| Experiment | Observed Behavior |
|---|---|
| **H1: OPFS Store Creation** | `RelateDb.open("opfs://byb_w0_opfs_<ts>", false, null)` succeeded in Dedicated Module Worker (`openDbMs: 61.8 ms`). Unique non-seeded `_W0Sentinel` written. |
| **H2: Page Reload Persistence** | `page.reload()` executed; fresh worker reopened `opfs://byb_w0_opfs_<ts>` **without** seeding. `readSentinel` returned the exact sentinel (`rowsFound: 1`). |
| **H3: Full Browser Context Closure & Reopening** | `chromium.launchPersistentContext(tempUserDataDir)` wrote `sentinel-restart-<ts>` to `opfs://byb_w0_restart_poc`, disposed DB, closed context (`ctx1.close()`). Brand new `launchPersistentContext(tempUserDataDir)` reopened `opfs://byb_w0_restart_poc` and read `rowsFound: 1` matching `sentinel-restart-<ts>`. |
| **H4: Worker Recreation** | Tested both graceful `db.free()` (`dispose`) and forced `worker.terminate()` + `recreateWorker()`. Reopening OPFS succeeded and sentinel remained intact. |
| **H5: Multi-Tab Locking** | Tab 2 attempting `RelateDb.open("opfs://byb_w0_opfs_<ts>", false, null)` while Tab 1 held the handle failed with `error.message: "storage locked: opfs://byb_w0_opfs_<ts>"` (`isWasmTrap: false`). Tab 1 remained functional. After Tab 1 called `dispose` (`db.free()`), Tab 2 successfully opened the OPFS store (`openDbMs: 34.6 ms`). |
| **H6: Explicit In-Memory Fallback** | When `allowMemoryFallback: true` on Tab 2's locked OPFS attempt, worker fell back to `new RelateDb(false, null)` and explicitly reported `backingMode: "memory"`, `fallbackUsed: true`, `fallbackReason: "storage locked: ..."`. |
| **H7: WASM Traps & Recovery** | `isWasmTrap` from `@relate/relate-wasm/trap.js` verified on normal Cypher/lock errors (`isWasmTrap: false`) and worker termination handling. Actual Rust panic/stack-overflow WASM trap was **not** intentionally triggered (`NOT VERIFIED` for live trap reproduction; worker recreation path is verified). |
