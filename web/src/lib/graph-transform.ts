import type { GraphViewMode, ProductGraphResponseDto } from "../api/contracts";
import { formatRequirementLabel } from "./labels";

export interface CytoNodeData {
  id: string;
  label: string;
  primaryLabel: string;
  role:
    | "root"
    | "Product"
    | "Subscription"
    | "CostItem"
    | "Requirement"
    | "Ecosystem"
    | "Protocol"
    | "DependencyAssertion"
    | "CompatibilityAssertion"
    | "RequirementAssertion"
    | "Offer"
    | "Merchant"
    | "PriceObservation"
    | "Source";
  canonicalId: string;
  applicableToScenario: boolean;
  properties: Record<string, unknown>;
}

export interface CytoEdgeData {
  id: string;
  source: string;
  target: string;
  relType: string;
  label: string;
  isActivePath: boolean;
  properties: Record<string, unknown>;
}

export interface CytoscapeElementsBundle {
  nodes: Array<{ data: CytoNodeData }>;
  edges: Array<{ data: CytoEdgeData }>;
  droppedEdgeCount: number;
}

export interface TracedGraphPath {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
}

function pickPrimaryLabel(labels: string[]): CytoNodeData["role"] {
  const known: CytoNodeData["role"][] = [
    "Product",
    "Subscription",
    "CostItem",
    "Requirement",
    "Ecosystem",
    "Protocol",
    "DependencyAssertion",
    "CompatibilityAssertion",
    "RequirementAssertion",
    "Offer",
    "Merchant",
    "PriceObservation",
    "Source",
  ];
  for (const label of known) {
    if (labels.includes(label)) return label;
  }
  return "Product";
}

function getCanonicalId(props: Record<string, unknown>, fallback: string): string {
  const candidates = [
    props.productId,
    props.subscriptionId,
    props.costItemId,
    props.requirementId,
    props.ecosystemId,
    props.protocolId,
    props.assertionId,
    props.offerId,
    props.merchantId,
    props.observationId,
    props.sourceId,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.length > 0) return c;
  }
  return fallback;
}

function getShortDisplayLabel(
  role: CytoNodeData["role"],
  props: Record<string, unknown>,
  priceLabel?: string
): string {
  let base: string;
  if (typeof props.name === "string" && props.name.length > 0) {
    base = props.name;
  } else if (role === "Source") {
    const title = typeof props.title === "string" ? props.title : "";
    if (title.includes("Compatibility")) {
      base = "Compat Notes";
    } else if (title.includes("Catalog")) {
      base = "Catalog Source";
    } else {
      base = title || String(props.sourceId ?? "Source");
    }
  } else if (typeof props.title === "string" && props.title.length > 0) {
    base = props.title;
  } else if (role === "Requirement") {
    const key = String(props.key ?? "req");
    const operator = String(props.operator ?? "");
    const value = String(props.value ?? "");
    const unit = typeof props.unit === "string" ? props.unit : null;
    if (key === "ethernet_port") {
      base = "Router Ethernet";
    } else if (key === "wifi_band") {
      base = `${value} Wi-Fi`;
    } else if (key === "ios_version") {
      base = `iOS ${value}+`;
    } else {
      base = formatRequirementLabel(key, operator, value, unit);
    }
  } else if (role === "PriceObservation") {
    const minor = typeof props.amountMinor === "number" ? props.amountMinor : 0;
    const cur = typeof props.currency === "string" ? props.currency : "USD";
    base = `${cur} ${(minor / 100).toFixed(minor % 100 === 0 ? 0 : 2)}`;
  } else if (role === "Offer") {
    base = `Offer ${String(props.sellerSku ?? props.offerId ?? "")}`;
  } else if (
    role === "DependencyAssertion" ||
    role === "CompatibilityAssertion" ||
    role === "RequirementAssertion"
  ) {
    base = String(props.assertionId ?? role);
  } else {
    base = getCanonicalId(props, role);
  }

  return priceLabel ? `${base}\n(${priceLabel})` : base;
}

const EDGE_SHORT_LABELS: Record<string, string> = {
  REQUIRES: "REQUIRES",
  OPTIONAL_ADDON: "OPTIONAL",
  HAS_REQUIREMENT: "NEEDS SPEC",
  HAS_REQUIREMENT_ASSERTION: "REQ ASSERTION",
  HAS_DEPENDENCY_ASSERTION: "DEP ASSERTION",
  HAS_COMPATIBILITY_ASSERTION: "COMPAT ASSERTION",
  ABOUT_TARGET: "TARGETS",
  SUPPORTED_BY: "EVIDENCE",
  SUPPORTS: "SUPPORTS",
  HAS_OFFER: "OFFER",
  SOLD_BY: "SELLER",
  HAS_PRICE_OBSERVATION: "PRICE",
};

/**
 * Traces an actual connected path in `graph.relationships` from the root Product
 * to `targetElementId` (including directly connected Source citations on assertions/prices).
 * Never invents shortcut edges.
 */
export function traceConnectedGraphPath(
  graph: ProductGraphResponseDto,
  targetElementId: string
): TracedGraphPath | null {
  const rootNode = graph.nodes.find(
    (n) =>
      n.labels.includes("Product") && n.properties.productId === graph.productId
  );
  if (!rootNode) return null;

  if (rootNode.elementId === targetElementId) {
    return { nodeIds: new Set([rootNode.elementId]), edgeIds: new Set() };
  }

  // Forward adjacency BFS first
  const forwardAdj = new Map<
    string,
    Array<{ nextId: string; edgeId: string }>
  >();
  const undirectedAdj = new Map<
    string,
    Array<{ nextId: string; edgeId: string }>
  >();

  for (const rel of graph.relationships) {
    const fList = forwardAdj.get(rel.startElementId) ?? [];
    fList.push({ nextId: rel.endElementId, edgeId: rel.elementId });
    forwardAdj.set(rel.startElementId, fList);

    const uStart = undirectedAdj.get(rel.startElementId) ?? [];
    uStart.push({ nextId: rel.endElementId, edgeId: rel.elementId });
    undirectedAdj.set(rel.startElementId, uStart);

    const uEnd = undirectedAdj.get(rel.endElementId) ?? [];
    uEnd.push({ nextId: rel.startElementId, edgeId: rel.elementId });
    undirectedAdj.set(rel.endElementId, uEnd);
  }

  function bfs(
    adj: Map<string, Array<{ nextId: string; edgeId: string }>>
  ): { nodeIds: Set<string>; edgeIds: Set<string> } | null {
    const queue = [rootNode!.elementId];
    const visited = new Set<string>([rootNode!.elementId]);
    const parent = new Map<string, { prevId: string; edgeId: string }>();

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current === targetElementId) {
        const nodeIds = new Set<string>([current]);
        const edgeIds = new Set<string>();
        let cursor = current;
        while (parent.has(cursor)) {
          const step = parent.get(cursor)!;
          nodeIds.add(step.prevId);
          edgeIds.add(step.edgeId);
          cursor = step.prevId;
        }
        return { nodeIds, edgeIds };
      }
      for (const edge of adj.get(current) ?? []) {
        if (!visited.has(edge.nextId)) {
          visited.add(edge.nextId);
          parent.set(edge.nextId, { prevId: current, edgeId: edge.edgeId });
          queue.push(edge.nextId);
        }
      }
    }
    return null;
  }

  const traced = bfs(forwardAdj) ?? bfs(undirectedAdj);
  if (!traced) return null;

  // Also include directly backing Source node(s) and asserted target Requirement/Product on traced nodes
  for (const rel of graph.relationships) {
    if (
      (rel.type === "SUPPORTED_BY" || rel.type === "ABOUT_TARGET") &&
      traced.nodeIds.has(rel.startElementId)
    ) {
      traced.nodeIds.add(rel.endElementId);
      traced.edgeIds.add(rel.elementId);
    }
  }

  return traced;
}

export function transformGraphToCytoscape(
  graph: ProductGraphResponseDto,
  options: {
    view?: GraphViewMode;
    activeDependencyIds?: string[];
    applicableNodeCanonicalIds?: string[];
    nodePricesByCanonicalId?: Record<string, string>;
    focusedPath?: TracedGraphPath | null;
  } = {}
): CytoscapeElementsBundle {
  const activeDepSet = new Set(options.activeDependencyIds ?? []);
  const applicableNodeSet = new Set(options.applicableNodeCanonicalIds ?? []);
  const focused = options.focusedPath ?? null;
  const showNodePrices = options.view === "ownership";

  const nodeIdSet = new Set<string>();
  const nodes: Array<{ data: CytoNodeData }> = [];

  for (const node of graph.nodes) {
    if (focused && !focused.nodeIds.has(node.elementId)) {
      continue;
    }
    nodeIdSet.add(node.elementId);
    const baseRole = pickPrimaryLabel(node.labels);
    const canonicalId = getCanonicalId(node.properties, node.elementId);
    const isRoot = baseRole === "Product" && canonicalId === graph.productId;
    const role: CytoNodeData["role"] = isRoot ? "root" : baseRole;

    const priceLabel = showNodePrices
      ? options.nodePricesByCanonicalId?.[canonicalId]
      : undefined;

    const applicableToScenario =
      isRoot || applicableNodeSet.has(canonicalId);

    nodes.push({
      data: {
        id: node.elementId,
        label: getShortDisplayLabel(baseRole, node.properties, priceLabel),
        primaryLabel: baseRole,
        role,
        canonicalId,
        applicableToScenario,
        properties: node.properties,
      },
    });
  }

  let droppedEdgeCount = 0;
  const edges: Array<{ data: CytoEdgeData }> = [];

  for (const rel of graph.relationships) {
    if (focused && !focused.edgeIds.has(rel.elementId)) {
      continue;
    }
    if (!nodeIdSet.has(rel.startElementId) || !nodeIdSet.has(rel.endElementId)) {
      droppedEdgeCount += 1;
      continue;
    }

    const depId =
      typeof rel.properties.dependencyId === "string"
        ? rel.properties.dependencyId
        : null;
    const isActivePath =
      focused !== null ||
      (rel.type === "REQUIRES" &&
        (activeDepSet.size === 0 || (depId !== null && activeDepSet.has(depId))));

    edges.push({
      data: {
        id: rel.elementId,
        source: rel.startElementId,
        target: rel.endElementId,
        relType: rel.type,
        label: EDGE_SHORT_LABELS[rel.type] ?? rel.type,
        isActivePath,
        properties: rel.properties,
      },
    });
  }

  return { nodes, edges, droppedEdgeCount };
}
