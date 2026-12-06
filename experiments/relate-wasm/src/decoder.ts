import type {
  CostSharingPolicy,
  DependencyChainStep,
  DependencyTargetKind,
  GraphProjection,
  GraphProjectionNode,
  GraphProjectionRelationship,
  MandatoryDependencyItem,
  RawDependencyEdge,
  RawDependencyNode,
  RawDependencyPath,
  VerificationStatus,
} from "../../../src/graph/types/graph.js";

/**
 * Shape of a parsed Relate WASM wire envelope from `RelateDb.execute()`.
 */
export interface WasmWireEnvelope {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  stats?: Record<string, number>;
  error: string | null;
}

/**
 * Shape of a Node value inside a WASM wire envelope (verified against live WASM output).
 */
export interface WasmNodeValue {
  kind?: "node";
  elementId?: string;
  id?: number | string;
  labels: string[];
  properties: Record<string, unknown>;
}

/**
 * Shape of a Relationship value inside a WASM wire envelope.
 */
export interface WasmRelationshipValue {
  kind?: "relationship";
  elementId?: string;
  id?: number | string;
  type: string;
  startElementId?: string;
  endElementId?: string;
  startId?: number | string;
  endId?: number | string;
  start_node?: number | string;
  end_node?: number | string;
  properties: Record<string, unknown>;
}

/**
 * Shape returned by `renderResult([wireJson])`.
 */
export interface WasmRenderedRecording {
  kind?: string;
  text?: string;
  table?: unknown;
  graph?: {
    nodes?: Array<{
      elementId?: string;
      id?: number | string;
      labels: string[];
      properties: Record<string, unknown>;
    }>;
    rels?: WasmRelationshipValue[];
    relationships?: WasmRelationshipValue[];
  };
  stats?: Record<string, number>;
}

export function parseWireEnvelope(wireJson: string): WasmWireEnvelope {
  const parsed = JSON.parse(wireJson) as WasmWireEnvelope;
  return {
    columns: Array.isArray(parsed.columns) ? parsed.columns : [],
    rows: Array.isArray(parsed.rows) ? parsed.rows : [],
    stats: parsed.stats,
    error: parsed.error ?? null,
  };
}

export function getCanonicalEntityId(
  properties: Record<string, unknown>,
  fallback?: string
): string {
  const candidates = [
    properties.productId,
    properties.subscriptionId,
    properties.costItemId,
    properties.requirementId,
    properties.ecosystemId,
    properties.protocolId,
    properties.assertionId,
    properties.offerId,
    properties.merchantId,
    properties.observationId,
    properties.sourceId,
    properties.setupId,
  ];
  for (const val of candidates) {
    if (typeof val === "string" && val.length > 0) {
      return val;
    }
  }
  return fallback ?? "unknown";
}

export function resolveWasmDependencyTarget(node: WasmNodeValue): {
  targetKind: DependencyTargetKind;
  targetId: string;
  targetName: string;
} {
  const props = node.properties ?? {};
  const labels = node.labels ?? [];
  if (labels.includes("Product")) {
    return {
      targetKind: "Product",
      targetId: String(props.productId),
      targetName: String(props.name),
    };
  }
  if (labels.includes("Subscription")) {
    return {
      targetKind: "Subscription",
      targetId: String(props.subscriptionId),
      targetName: String(props.name),
    };
  }
  if (labels.includes("CostItem")) {
    return {
      targetKind: "CostItem",
      targetId: String(props.costItemId),
      targetName: String(props.name),
    };
  }
  throw new Error(`Unsupported dependency target labels: ${labels.join(", ")}`);
}

export function decodeWasmChainSteps(
  rels: WasmRelationshipValue[]
): DependencyChainStep[] {
  return rels.map((rel) => ({
    dependencyId: String(rel.properties.dependencyId),
    assertionId: String(rel.properties.assertionId),
    mandatory: Boolean(rel.properties.mandatory),
    conditionCode: String(rel.properties.conditionCode),
    quantity: Number(rel.properties.quantity),
    costSharingPolicy: (rel.properties.costSharingPolicy ??
      "unknown") as CostSharingPolicy,
    verificationStatus: String(
      rel.properties.verificationStatus
    ) as VerificationStatus,
    region: String(rel.properties.region),
  }));
}

export function decodeMandatoryDependencies(
  envelope: WasmWireEnvelope
): MandatoryDependencyItem[] {
  const visited = new Map<string, MandatoryDependencyItem>();
  for (const row of envelope.rows) {
    const targetNode = row.target as WasmNodeValue;
    const { targetKind, targetId, targetName } =
      resolveWasmDependencyTarget(targetNode);
    const dedupKey = `${targetKind}:${targetId}`;
    if (visited.has(dedupKey)) {
      continue;
    }
    const rels = Array.isArray(row.rels)
      ? (row.rels as WasmRelationshipValue[])
      : [];
    visited.set(dedupKey, {
      targetKind,
      targetId,
      targetName,
      hopDepth: Number(row.hopDepth),
      chain: decodeWasmChainSteps(rels),
      targetProperties: { ...targetNode.properties },
    });
  }
  return [...visited.values()];
}

export function isWasmNodeElement(el: unknown): el is WasmNodeValue {
  if (!el || typeof el !== "object") return false;
  const rec = el as Record<string, unknown>;
  if (rec.kind === "node") return true;
  return Array.isArray(rec.labels) && typeof rec.properties === "object";
}

export function decodeWasmDependencyPaths(
  envelope: WasmWireEnvelope
): RawDependencyPath[] {
  const paths: RawDependencyPath[] = [];
  for (const row of envelope.rows) {
    const rawPath = row.p;
    // Handle both array [node, rel, node, ...] and { nodes, relationships } path shapes
    let pathNodes: WasmNodeValue[] = [];
    let pathRels: WasmRelationshipValue[] = [];

    if (Array.isArray(rawPath)) {
      for (const el of rawPath) {
        if (isWasmNodeElement(el)) {
          pathNodes.push(el);
        } else if (el && typeof el === "object") {
          pathRels.push(el as WasmRelationshipValue);
        }
      }
    } else if (rawPath && typeof rawPath === "object") {
      const obj = rawPath as {
        nodes?: WasmNodeValue[];
        relationships?: WasmRelationshipValue[];
        segments?: Array<{
          start: WasmNodeValue;
          relationship: WasmRelationshipValue;
          end: WasmNodeValue;
        }>;
      };
      if (Array.isArray(obj.nodes) && Array.isArray(obj.relationships)) {
        pathNodes = obj.nodes;
        pathRels = obj.relationships;
      } else if (Array.isArray(obj.segments) && obj.segments.length > 0) {
        pathNodes.push(obj.segments[0].start);
        for (const seg of obj.segments) {
          pathRels.push(seg.relationship);
          pathNodes.push(seg.end);
        }
      }
    }

    const nodes: RawDependencyNode[] = [];
    const seenKeys = new Set<string>();
    let hasCycle = false;

    for (const node of pathNodes) {
      const resolved = resolveWasmDependencyTarget(node);
      const key = `${resolved.targetKind}:${resolved.targetId}`;
      if (seenKeys.has(key)) hasCycle = true;
      seenKeys.add(key);
      nodes.push({
        kind: resolved.targetKind,
        id: resolved.targetId,
        name: resolved.targetName,
        properties: { ...node.properties },
      });
    }

    const edges: RawDependencyEdge[] = [];
    for (let i = 0; i < pathRels.length; i++) {
      const rel = pathRels[i];
      const src = nodes[i];
      const dst = nodes[i + 1];
      if (!src || !dst) continue;
      edges.push({
        dependencyId: String(rel.properties.dependencyId),
        assertionId: String(rel.properties.assertionId),
        mandatory: Boolean(rel.properties.mandatory),
        conditionCode: String(rel.properties.conditionCode),
        quantity: Number(rel.properties.quantity),
        costSharingPolicy: (rel.properties.costSharingPolicy ??
          "unknown") as CostSharingPolicy,
        verificationStatus: String(
          rel.properties.verificationStatus
        ) as VerificationStatus,
        region: String(rel.properties.region),
        sourceProductId: src.id,
        targetKind: dst.kind,
        targetId: dst.id,
      });
    }

    paths.push({
      hopDepth: edges.length,
      nodes,
      edges,
      hasCycle,
    });
  }

  return paths.sort((a, b) => a.hopDepth - b.hopDepth);
}

export function decodeRenderedGraph(
  renderedList: WasmRenderedRecording[],
  envelopes: WasmWireEnvelope[] = []
): GraphProjection {
  const nodes = new Map<string, GraphProjectionNode>();
  const rels = new Map<string, GraphProjectionRelationship>();

  for (const rec of renderedList) {
    const g = rec.graph;
    if (!g) continue;
    for (const n of g.nodes ?? []) {
      const elId = String(n.elementId ?? n.id ?? getCanonicalEntityId(n.properties));
      if (!nodes.has(elId)) {
        nodes.set(elId, {
          elementId: elId,
          labels: [...(n.labels ?? [])],
          properties: { ...(n.properties ?? {}) },
        });
      }
    }
    for (const r of g.rels ?? g.relationships ?? []) {
      const recObj = r as unknown as Record<string, unknown>;
      const startId = String(
        r.startElementId ?? r.start_node ?? r.startId ?? recObj.start ?? recObj.source ?? ""
      );
      const endId = String(
        r.endElementId ?? r.end_node ?? r.endId ?? recObj.end ?? recObj.target ?? ""
      );
      const elId = String(
        r.elementId ?? r.id ?? `${startId}-${r.type}-${endId}`
      );
      if (startId && endId && !rels.has(elId)) {
        rels.set(elId, {
          elementId: elId,
          type: r.type,
          startElementId: startId,
          endElementId: endId,
          properties: { ...(r.properties ?? {}) },
        });
      }
    }
  }

  // Fallback/supplement: walk wire envelopes directly for nodes, relationships, and paths
  const visitValue = (val: unknown): void => {
    if (!val || typeof val !== "object") return;
    if (Array.isArray(val)) {
      for (const item of val) visitValue(item);
      return;
    }
    const obj = val as Record<string, unknown>;
    if (isWasmNodeElement(obj)) {
      const elId = String(
        obj.elementId ?? obj.id ?? getCanonicalEntityId(obj.properties)
      );
      if (!nodes.has(elId)) {
        nodes.set(elId, {
          elementId: elId,
          labels: [...(obj.labels ?? [])],
          properties: { ...(obj.properties ?? {}) },
        });
      }
      return;
    }
    if (
      typeof obj.type === "string" &&
      typeof obj.properties === "object" &&
      obj.properties !== null &&
      (obj.startElementId !== undefined ||
        obj.start_node !== undefined ||
        obj.startId !== undefined)
    ) {
      const startId = String(obj.startElementId ?? obj.start_node ?? obj.startId ?? "");
      const endId = String(obj.endElementId ?? obj.end_node ?? obj.endId ?? "");
      const elId = String(
        obj.elementId ?? obj.id ?? `${startId}-${obj.type}-${endId}`
      );
      if (startId && endId && !rels.has(elId)) {
        rels.set(elId, {
          elementId: elId,
          type: obj.type,
          startElementId: startId,
          endElementId: endId,
          properties: { ...(obj.properties as Record<string, unknown>) },
        });
      }
      return;
    }
    for (const child of Object.values(obj)) {
      visitValue(child);
    }
  };

  for (const env of envelopes) {
    for (const row of env.rows) {
      visitValue(row);
    }
  }

  const validRelationships = [...rels.values()].filter(
    (r) => nodes.has(r.startElementId) && nodes.has(r.endElementId)
  );

  return {
    nodes: [...nodes.values()],
    relationships: validRelationships,
  };
}
