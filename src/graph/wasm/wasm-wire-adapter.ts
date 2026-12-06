import {
  assertSafeMonetaryMinor,
  GraphQueryError,
  type GraphNodeValue,
  type GraphPathValue,
  type GraphRelationshipValue,
  type GraphResultGraph,
  type NormalizedQueryResult,
} from "../executor.js";

export interface WasmWireEnvelope {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  stats?: Record<string, number>;
  error: string | null;
}

export interface WasmRenderedRecording {
  kind?: string;
  graph?: {
    nodes?: unknown[];
    rels?: unknown[];
    relationships?: unknown[];
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nodeElementId(rawId: unknown): string {
  if (typeof rawId === "string" && rawId.startsWith("n:")) return rawId;
  return `n:${String(rawId)}`;
}

function relElementId(rawId: unknown): string {
  if (typeof rawId === "string" && rawId.startsWith("r:")) return rawId;
  return `r:${String(rawId)}`;
}

function validateNodeProperties(
  labels: string[],
  props: Record<string, unknown>
): Record<string, unknown> {
  if (labels.includes("PriceObservation") && "amountMinor" in props) {
    assertSafeMonetaryMinor(props.amountMinor, "PriceObservation.amountMinor");
  }
  return normalizeRecord(props);
}

function isRawNode(val: unknown): val is Record<string, unknown> {
  if (!isRecord(val)) return false;
  if (val.kind === "node") {
    return Array.isArray(val.labels) && isRecord(val.properties);
  }
  return (
    val.id !== undefined &&
    Array.isArray(val.labels) &&
    isRecord(val.properties) &&
    val.type === undefined
  );
}

function isRawRelationship(val: unknown): val is Record<string, unknown> {
  if (!isRecord(val)) return false;
  if (val.kind === "relationship") {
    return typeof val.type === "string" && isRecord(val.properties);
  }
  return (
    typeof val.type === "string" &&
    isRecord(val.properties) &&
    (val.start_node !== undefined ||
      val.startElementId !== undefined ||
      val.startId !== undefined)
  );
}

export function normalizeWasmNode(raw: Record<string, unknown>): GraphNodeValue {
  const id = raw.id ?? raw.elementId;
  if (id === undefined || id === null) {
    throw new GraphQueryError(
      "malformed_envelope",
      "WASM node value is missing id/elementId."
    );
  }
  const labels = Array.isArray(raw.labels) ? raw.labels.map(String) : [];
  const rawProps = isRecord(raw.properties) ? raw.properties : {};
  return {
    kind: "node",
    elementId:
      typeof raw.elementId === "string" ? raw.elementId : nodeElementId(id),
    id: id as number | string,
    labels,
    properties: validateNodeProperties(labels, rawProps),
  };
}

export function normalizeWasmRelationship(
  raw: Record<string, unknown>
): GraphRelationshipValue {
  const id = raw.id ?? raw.elementId;
  const startRaw = raw.start_node ?? raw.startId ?? raw.startElementId;
  const endRaw = raw.end_node ?? raw.endId ?? raw.endElementId;
  if (
    id === undefined ||
    id === null ||
    startRaw === undefined ||
    startRaw === null ||
    endRaw === undefined ||
    endRaw === null ||
    typeof raw.type !== "string"
  ) {
    throw new GraphQueryError(
      "malformed_envelope",
      "WASM relationship value is missing required id, type, start_node, or end_node."
    );
  }
  const rawProps = isRecord(raw.properties) ? raw.properties : {};
  return {
    kind: "relationship",
    elementId:
      typeof raw.elementId === "string" ? raw.elementId : relElementId(id),
    id: id as number | string,
    type: raw.type,
    startElementId:
      typeof raw.startElementId === "string"
        ? raw.startElementId
        : nodeElementId(startRaw),
    endElementId:
      typeof raw.endElementId === "string"
        ? raw.endElementId
        : nodeElementId(endRaw),
    startId: startRaw as number | string,
    endId: endRaw as number | string,
    properties: normalizeRecord(rawProps),
  };
}

function isOrderedRawPath(arr: unknown[]): boolean {
  if (arr.length === 0 || arr.length % 2 === 0) return false;
  for (let i = 0; i < arr.length; i++) {
    if (i % 2 === 0) {
      if (!isRawNode(arr[i])) return false;
    } else {
      if (!isRawRelationship(arr[i])) return false;
    }
  }
  return true;
}

export function normalizeWasmValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    if (isOrderedRawPath(value)) {
      const path: GraphPathValue = value.map((el, idx) =>
        idx % 2 === 0
          ? normalizeWasmNode(el as Record<string, unknown>)
          : normalizeWasmRelationship(el as Record<string, unknown>)
      );
      return path;
    }
    return value.map((item) => normalizeWasmValue(item));
  }
  if (isRawNode(value)) {
    return normalizeWasmNode(value);
  }
  if (isRawRelationship(value)) {
    return normalizeWasmRelationship(value);
  }
  if (isRecord(value)) {
    return normalizeRecord(value);
  }
  throw new GraphQueryError(
    "unsupported_value",
    `Unsupported value type in WASM wire envelope: ${typeof value}`
  );
}

function normalizeRecord(rec: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    out[k] = normalizeWasmValue(v);
  }
  return out;
}

export function parseWasmWireEnvelope(
  wireJson: string,
  cypher?: string
): WasmWireEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(wireJson);
  } catch (err) {
    throw new GraphQueryError(
      "malformed_envelope",
      `Failed to parse WASM wire JSON: ${
        err instanceof Error ? err.message : String(err)
      }`,
      { cypher, cause: err }
    );
  }

  if (!isRecord(parsed)) {
    throw new GraphQueryError(
      "malformed_envelope",
      "WASM wire envelope is not a JSON object.",
      { cypher }
    );
  }

  if (parsed.error !== undefined && parsed.error !== null) {
    throw new GraphQueryError(
      "query_error",
      typeof parsed.error === "string"
        ? parsed.error
        : JSON.stringify(parsed.error),
      { cypher }
    );
  }

  if (!Array.isArray(parsed.columns) || !Array.isArray(parsed.rows)) {
    throw new GraphQueryError(
      "malformed_envelope",
      "WASM wire envelope is missing columns or rows arrays.",
      { cypher }
    );
  }

  for (const row of parsed.rows) {
    if (!isRecord(row)) {
      throw new GraphQueryError(
        "malformed_envelope",
        "WASM wire envelope row is not an object.",
        { cypher }
      );
    }
  }

  return {
    columns: parsed.columns.map(String),
    rows: parsed.rows as Array<Record<string, unknown>>,
    stats: isRecord(parsed.stats)
      ? (parsed.stats as Record<string, number>)
      : undefined,
    error: null,
  };
}

function extractGraphFromNormalizedRows(
  rows: Array<Record<string, unknown>>,
  nodes: Map<string, GraphResultGraph["nodes"][number]>,
  rels: Map<string, GraphResultGraph["relationships"][number]>
): void {
  const visit = (val: unknown): void => {
    if (!val || typeof val !== "object") return;
    if (Array.isArray(val)) {
      for (const item of val) visit(item);
      return;
    }
    const rec = val as Record<string, unknown>;
    if (rec.kind === "node") {
      const node = rec as unknown as GraphNodeValue;
      if (!nodes.has(node.elementId)) {
        nodes.set(node.elementId, {
          elementId: node.elementId,
          labels: [...node.labels],
          properties: { ...node.properties },
        });
      }
      return;
    }
    if (rec.kind === "relationship") {
      const rel = rec as unknown as GraphRelationshipValue;
      if (!rels.has(rel.elementId)) {
        rels.set(rel.elementId, {
          elementId: rel.elementId,
          type: rel.type,
          startElementId: rel.startElementId,
          endElementId: rel.endElementId,
          properties: { ...rel.properties },
        });
      }
      return;
    }
    for (const child of Object.values(rec)) {
      visit(child);
    }
  };

  for (const row of rows) {
    visit(row);
  }
}

export function normalizeWasmQueryResult(
  wireJson: string,
  renderResultFn?: (envelopes: string[]) => string,
  cypher?: string
): NormalizedQueryResult {
  const envelope = parseWasmWireEnvelope(wireJson, cypher);
  const normalizedRows = envelope.rows.map((row) => normalizeRecord(row));

  return {
    rows: normalizedRows,
    graph(): GraphResultGraph {
      const nodes = new Map<string, GraphResultGraph["nodes"][number]>();
      const rels = new Map<string, GraphResultGraph["relationships"][number]>();

      if (renderResultFn) {
        try {
          const renderedRaw = renderResultFn([wireJson]);
          const rendered = JSON.parse(renderedRaw) as WasmRenderedRecording;
          const g = rendered?.graph;
          if (g) {
            for (const rawNode of g.nodes ?? []) {
              if (isRawNode(rawNode)) {
                const n = normalizeWasmNode(rawNode);
                if (!nodes.has(n.elementId)) {
                  nodes.set(n.elementId, {
                    elementId: n.elementId,
                    labels: [...n.labels],
                    properties: { ...n.properties },
                  });
                }
              }
            }
            for (const rawRel of g.rels ?? g.relationships ?? []) {
              if (isRawRelationship(rawRel)) {
                const r = normalizeWasmRelationship(rawRel);
                if (!rels.has(r.elementId)) {
                  rels.set(r.elementId, {
                    elementId: r.elementId,
                    type: r.type,
                    startElementId: r.startElementId,
                    endElementId: r.endElementId,
                    properties: { ...r.properties },
                  });
                }
              }
            }
          }
        } catch {
          // Fall back to row extraction below if renderResult fails on a valid envelope
        }
      }

      extractGraphFromNormalizedRows(normalizedRows, nodes, rels);

      return {
        nodes: [...nodes.values()],
        relationships: [...rels.values()].filter(
          (r) => nodes.has(r.startElementId) && nodes.has(r.endElementId)
        ),
      };
    },
  };
}
