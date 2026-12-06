export type DiagnosticOperation =
  | "initialize"
  | "executeQuery"
  | "executeFixtures"
  | "verifyPersistence"
  | "writeSentinel"
  | "readSentinel"
  | "runTransactionExperiments"
  | "runRecoveryExperiment"
  | "getGraph"
  | "getStatus"
  | "dispose"
  | "initProductionCatalog"
  | "runFullRepositoryParity"
  | "runFinancialSmokeTests"
  | "runW1RecoverySuite"
  | "runFullCatalogPerf";

export type BackingMode = "memory" | "opfs";

export interface InitializePayload {
  mode: BackingMode;
  storeName?: string;
  readOnly?: boolean;
  allowMemoryFallback?: boolean;
}

export interface ExecuteQueryPayload {
  cypher: string;
  params?: Record<string, unknown> | null;
}

export interface SentinelPayload {
  sentinelId: string;
  label?: string;
  createdAt?: string;
}

export interface RecoveryPayload {
  storeName: string;
  interruptBeforeMarker?: boolean;
}

export interface DiagnosticRequest<T = unknown> {
  requestId: string;
  operation: DiagnosticOperation;
  payload?: T;
}

export interface DiagnosticError {
  code: string;
  message: string;
  isWasmTrap: boolean;
  raw?: string;
}

export interface DiagnosticResponse<T = unknown> {
  requestId: string;
  operation: DiagnosticOperation;
  ok: boolean;
  durationMs: number;
  data?: T;
  error?: DiagnosticError;
}

export interface WorkerStatus {
  initialized: boolean;
  backingMode: BackingMode | null;
  requestedMode: BackingMode | null;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  storeName: string | null;
  coldInitMs: number | null;
  openDbMs: number | null;
  wasmTrapped: boolean;
}
