export type GraphScalarParam = string | number | boolean | null | undefined;
export type GraphParamValue =
  | GraphScalarParam
  | GraphParamValue[]
  | { [key: string]: GraphParamValue };

export interface GraphNodeValue {
  kind: "node";
  elementId: string;
  id: number | bigint | string;
  labels: string[];
  properties: Record<string, unknown>;
}

export interface GraphRelationshipValue {
  kind: "relationship";
  elementId: string;
  id: number | bigint | string;
  type: string;
  startElementId: string;
  endElementId: string;
  startId: number | bigint | string;
  endId: number | bigint | string;
  properties: Record<string, unknown>;
}

export type GraphPathValue = Array<GraphNodeValue | GraphRelationshipValue>;

export interface GraphResultGraph {
  nodes: Array<{
    elementId: string;
    labels: string[];
    properties: Record<string, unknown>;
  }>;
  relationships: Array<{
    elementId: string;
    type: string;
    startElementId: string;
    endElementId: string;
    properties: Record<string, unknown>;
  }>;
}

export interface NormalizedQueryResult {
  readonly rows: Array<Record<string, unknown>>;
  graph(): GraphResultGraph;
}

export interface GraphQueryExecutor {
  queryAsync(
    cypher: string,
    params?: Record<string, unknown>
  ): Promise<NormalizedQueryResult>;
}

export type GraphQueryErrorKind =
  | "query_error"
  | "malformed_envelope"
  | "unsupported_value"
  | "storage_error"
  | "runtime_error";

export class GraphQueryError extends Error {
  readonly kind: GraphQueryErrorKind;
  readonly isWasmTrap: boolean;
  readonly cypher?: string;

  constructor(
    kind: GraphQueryErrorKind,
    message: string,
    options?: { isWasmTrap?: boolean; cypher?: string; cause?: unknown }
  ) {
    super(message, { cause: options?.cause });
    this.name = "GraphQueryError";
    this.kind = kind;
    this.isWasmTrap = Boolean(options?.isWasmTrap);
    this.cypher = options?.cypher;
  }
}

/**
 * Validates that a financial minor-unit field is a non-negative safe JS integer.
 * Rejects floats, NaN, Infinity, strings, null, and values exceeding Number.MAX_SAFE_INTEGER.
 */
export function assertSafeMonetaryMinor(
  value: unknown,
  context = "amountMinor"
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new GraphQueryError(
      "unsupported_value",
      `Invalid monetary minor-unit integer for ${context}: expected non-negative safe integer, got ${String(
        value
      )} (${typeof value})`
    );
  }
  return value;
}
