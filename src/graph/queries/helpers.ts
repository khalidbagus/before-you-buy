import type { GraphNodeValue, GraphRelationshipValue } from "../executor.js";
import type {
  CatalogContext,
  CatalogCoverage,
  CompatibilityTargetKind,
  CostItemNode,
  CostSharingPolicy,
  DependencyChainStep,
  DependencyTargetKind,
  EcosystemNode,
  MerchantNode,
  OfferNode,
  PriceObservationNode,
  ProductConfiguration,
  ProductNode,
  ProtocolNode,
  RequirementNode,
  SourceNode,
  SubscriptionNode,
  VerificationStatus,
} from "../types/graph.js";

const DEFAULT_MAX_DEPTH = 5;
const MAX_ALLOWED_DEPTH = 10;

export function validateMaxDepth(maxDepth?: number): number {
  const depth = maxDepth ?? DEFAULT_MAX_DEPTH;
  if (!Number.isSafeInteger(depth) || depth < 1 || depth > MAX_ALLOWED_DEPTH) {
    throw new RangeError(
      `maxDepth must be an integer between 1 and ${MAX_ALLOWED_DEPTH}; received ${String(maxDepth)}`
    );
  }
  return depth;
}

export function decodeNodeProperties<T>(node: GraphNodeValue): T {
  return node.properties as unknown as T;
}

export function resolveDependencyTarget(node: GraphNodeValue): {
  targetKind: DependencyTargetKind;
  targetId: string;
  targetName: string;
} {
  const props = node.properties;
  if (node.labels.includes("Product")) {
    return {
      targetKind: "Product",
      targetId: String(props.productId),
      targetName: String(props.name),
    };
  }
  if (node.labels.includes("Subscription")) {
    return {
      targetKind: "Subscription",
      targetId: String(props.subscriptionId),
      targetName: String(props.name),
    };
  }
  if (node.labels.includes("CostItem")) {
    return {
      targetKind: "CostItem",
      targetId: String(props.costItemId),
      targetName: String(props.name),
    };
  }
  throw new Error(`Unsupported dependency target labels: ${node.labels.join(", ")}`);
}

export function resolveCompatibilityTarget(node: GraphNodeValue): {
  targetKind: CompatibilityTargetKind;
  targetId: string;
  targetName: string;
} {
  const props = node.properties;
  if (node.labels.includes("Ecosystem")) {
    return {
      targetKind: "Ecosystem",
      targetId: String(props.ecosystemId),
      targetName: String(props.name),
    };
  }
  if (node.labels.includes("Protocol")) {
    return {
      targetKind: "Protocol",
      targetId: String(props.protocolId),
      targetName: String(props.name),
    };
  }
  if (node.labels.includes("Product")) {
    return {
      targetKind: "Product",
      targetId: String(props.productId),
      targetName: String(props.name),
    };
  }
  if (node.labels.includes("Requirement")) {
    return {
      targetKind: "Requirement",
      targetId: String(props.requirementId),
      targetName: `${String(props.key)} ${String(props.operator)} ${String(props.value)}`,
    };
  }
  throw new Error(`Unsupported compatibility target labels: ${node.labels.join(", ")}`);
}

export function decodeChainSteps(rels: GraphRelationshipValue[]): DependencyChainStep[] {
  return rels.map((rel) => ({
    dependencyId: String(rel.properties.dependencyId),
    assertionId: String(rel.properties.assertionId),
    mandatory: Boolean(rel.properties.mandatory),
    conditionCode: String(rel.properties.conditionCode),
    quantity: Number(rel.properties.quantity),
    costSharingPolicy: (rel.properties.costSharingPolicy ?? "unknown") as CostSharingPolicy,
    verificationStatus: String(
      rel.properties.verificationStatus
    ) as VerificationStatus,
    region: String(rel.properties.region),
  }));
}

export function toProductNode(node: GraphNodeValue): ProductNode {
  const p = decodeNodeProperties<ProductNode>(node);
  return {
    ...p,
    variant: p.variant ?? null,
    catalogContext: (p.catalogContext ?? "illustrative") as CatalogContext,
    productConfiguration: (p.productConfiguration ?? null) as ProductConfiguration | null,
    mpns: Array.isArray(p.mpns) ? p.mpns.map(String) : undefined,
    gtins: Array.isArray(p.gtins) ? p.gtins.map(String) : undefined,
    aliases: Array.isArray(p.aliases) ? p.aliases.map(String) : undefined,
    catalogCoverage: (p.catalogCoverage ?? "unverified") as CatalogCoverage,
  };
}

export function toOfferNode(node: GraphNodeValue): OfferNode {
  const o = decodeNodeProperties<OfferNode>(node);
  return { ...o, productUrl: o.productUrl ?? null };
}

export function toMerchantNode(node: GraphNodeValue): MerchantNode {
  const m = decodeNodeProperties<MerchantNode>(node);
  return { ...m, domain: m.domain ?? null };
}

export function toPriceObservationNode(node: GraphNodeValue): PriceObservationNode {
  const po = decodeNodeProperties<PriceObservationNode>(node);
  return {
    ...po,
    billingIntervalMonths: po.billingIntervalMonths ?? null,
    validUntil: po.validUntil ?? null,
  };
}

export function toSubscriptionNode(node: GraphNodeValue): SubscriptionNode {
  const s = decodeNodeProperties<SubscriptionNode>(node);
  return { ...s, freeTrialMonths: s.freeTrialMonths ?? 0 };
}

export function toCostItemNode(node: GraphNodeValue): CostItemNode {
  const c = decodeNodeProperties<CostItemNode>(node);
  return {
    ...c,
    firstReplacementMonth: c.firstReplacementMonth ?? null,
    replacementIntervalMonths: c.replacementIntervalMonths ?? null,
  };
}

export function toRequirementNode(node: GraphNodeValue): RequirementNode {
  const r = decodeNodeProperties<RequirementNode>(node);
  return { ...r, unit: r.unit ?? null };
}

export function toEcosystemNode(node: GraphNodeValue): EcosystemNode {
  const e = decodeNodeProperties<EcosystemNode>(node);
  return { ...e, version: e.version ?? null };
}

export function toProtocolNode(node: GraphNodeValue): ProtocolNode {
  const p = decodeNodeProperties<ProtocolNode>(node);
  return { ...p, version: p.version ?? null, frequencyBand: p.frequencyBand ?? null };
}

export function toSourceNode(node: GraphNodeValue): SourceNode {
  const s = decodeNodeProperties<SourceNode>(node);
  return {
    ...s,
    url: s.url ?? null,
    publishedAt: s.publishedAt ?? null,
    contentHash: s.contentHash ?? null,
  };
}
