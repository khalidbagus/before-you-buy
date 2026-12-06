import type {
  GraphNodeValue,
  GraphPathValue,
  GraphQueryExecutor as QueryExecutor,
  GraphRelationshipValue,
  GraphResultGraph,
} from "../executor.js";
import type {
  CostSharingPolicy,
  GraphProjection,
  GraphProjectionNode,
  GraphProjectionRelationship,
  GraphViewMode,
  MandatoryDependencyItem,
  OptionalAddonItem,
  PriceObservationWithSource,
  RawDependencyEdge,
  RawDependencyNode,
  RawDependencyPath,
  SharedDependencyItem,
  SubscriptionDependencyItem,
  VerificationStatus,
} from "../types/graph.js";
import {
  decodeChainSteps,
  resolveDependencyTarget,
  toPriceObservationNode,
  toSourceNode,
  toSubscriptionNode,
  validateMaxDepth,
} from "./helpers.js";

/**
 * Q3: Bounded recursive traversal of mandatory dependencies (maxDepth defaults to 5).
 * Excludes OPTIONAL_ADDON relationships and deduplicates repeated paths by target,
 * preserving the shortest hop depth.
 */
export async function getMandatoryDependencies(
  executor: QueryExecutor,
  productId: string,
  maxDepth?: number
): Promise<MandatoryDependencyItem[]> {
  const depth = validateMaxDepth(maxDepth);

  const res = await executor.queryAsync(
    `MATCH p = (root:Product {productId: $productId})-[:REQUIRES*1..${depth}]->(target)
     WHERE ALL(rel IN relationships(p) WHERE rel.mandatory = true)
       AND (target:Product OR target:Subscription OR target:CostItem)
     RETURN target, length(p) AS hopDepth, relationships(p) AS rels
     ORDER BY hopDepth ASC`,
    { productId }
  );

  const visited = new Map<string, MandatoryDependencyItem>();
  for (const row of res.rows) {
    const targetNode = row.target as GraphNodeValue;
    const { targetKind, targetId, targetName } = resolveDependencyTarget(targetNode);
    const dedupKey = `${targetKind}:${targetId}`;
    if (visited.has(dedupKey)) {
      continue;
    }

    const rels = row.rels as GraphRelationshipValue[];
    visited.set(dedupKey, {
      targetKind,
      targetId,
      targetName,
      hopDepth: Number(row.hopDepth),
      chain: decodeChainSteps(rels),
      targetProperties: { ...targetNode.properties },
    });
  }

  return [...visited.values()];
}

/**
 * Retrieve unflattened mandatory dependency paths up to (maxDepth + 1) hops so the
 * domain dependency resolver can evaluate path applicability, detect cycles,
 * and detect traversal truncation beyond maxDepth.
 */
export async function getDependencyPaths(
  executor: QueryExecutor,
  productId: string,
  maxDepth?: number
): Promise<RawDependencyPath[]> {
  const depth = validateMaxDepth(maxDepth);
  const probeDepth = depth + 1;

  const res = await executor.queryAsync(
    `MATCH p = (root:Product {productId: $productId})-[:REQUIRES*1..${probeDepth}]->(target)
     WHERE target:Product OR target:Subscription OR target:CostItem
     RETURN p`,
    { productId }
  );

  const paths: RawDependencyPath[] = [];
  for (const row of res.rows) {
    const pathVal = row.p as GraphPathValue;
    const nodes: RawDependencyNode[] = [];
    const edges: RawDependencyEdge[] = [];
    const seenNodeKeys = new Set<string>();
    let hasCycle = false;

    for (let i = 0; i < pathVal.length; i++) {
      const element = pathVal[i];
      if (element.kind === "node") {
        const resolved = resolveDependencyTarget(element);
        const nodeKey = `${resolved.targetKind}:${resolved.targetId}`;
        if (seenNodeKeys.has(nodeKey)) {
          hasCycle = true;
        }
        seenNodeKeys.add(nodeKey);
        nodes.push({
          kind: resolved.targetKind,
          id: resolved.targetId,
          name: resolved.targetName,
          properties: { ...element.properties },
        });
      }
    }

    let edgeIndex = 0;
    for (let i = 1; i < pathVal.length; i += 2) {
      const rel = pathVal[i] as GraphRelationshipValue;
      const srcNode = nodes[edgeIndex];
      const dstNode = nodes[edgeIndex + 1];
      edgeIndex += 1;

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
        sourceProductId: srcNode.id,
        targetKind: dstNode.kind,
        targetId: dstNode.id,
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

/** Retrieve PriceObservations with Sources for a specific Subscription. */
export async function getSubscriptionPrices(
  executor: QueryExecutor,
  subscriptionId: string
): Promise<PriceObservationWithSource[]> {
  const res = await executor.queryAsync(
    `MATCH (:Subscription {subscriptionId: $subscriptionId})-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)-[:SUPPORTED_BY]->(s:Source)
     RETURN po, s
     ORDER BY po.observedAt DESC, po.observationId ASC`,
    { subscriptionId }
  );
  return res.rows.map((row) => ({
    observation: toPriceObservationNode(row.po as GraphNodeValue),
    source: toSourceNode(row.s as GraphNodeValue),
  }));
}

/** Retrieve PriceObservations with Sources for a specific CostItem. */
export async function getCostItemPrices(
  executor: QueryExecutor,
  costItemId: string
): Promise<PriceObservationWithSource[]> {
  const res = await executor.queryAsync(
    `MATCH (:CostItem {costItemId: $costItemId})-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)-[:SUPPORTED_BY]->(s:Source)
     RETURN po, s
     ORDER BY po.observedAt DESC, po.observationId ASC`,
    { costItemId }
  );
  return res.rows.map((row) => ({
    observation: toPriceObservationNode(row.po as GraphNodeValue),
    source: toSourceNode(row.s as GraphNodeValue),
  }));
}

/** Q4: Retrieve optional additions separately from mandatory dependencies. */
export async function getOptionalAddons(
  executor: QueryExecutor,
  productId: string
): Promise<OptionalAddonItem[]> {
  const res = await executor.queryAsync(
    `MATCH (root:Product {productId: $productId})-[r:OPTIONAL_ADDON]->(target)
     WHERE target:Product OR target:Subscription OR target:CostItem
     RETURN r, target
     ORDER BY r.dependencyId ASC`,
    { productId }
  );

  return res.rows.map((row) => {
    const rel = row.r as GraphRelationshipValue;
    const targetNode = row.target as GraphNodeValue;
    const { targetKind, targetId, targetName } = resolveDependencyTarget(targetNode);
    return {
      targetKind,
      targetId,
      targetName,
      dependencyId: String(rel.properties.dependencyId),
      assertionId: String(rel.properties.assertionId),
      mandatory: false,
      conditionCode: String(rel.properties.conditionCode),
      quantity: Number(rel.properties.quantity),
      verificationStatus: String(
        rel.properties.verificationStatus
      ) as VerificationStatus,
      region: String(rel.properties.region),
      targetProperties: { ...targetNode.properties },
    };
  });
}

/** Q5: Retrieve mandatory and optional Subscription dependencies with PriceObservations. */
export async function getSubscriptions(
  executor: QueryExecutor,
  productId: string
): Promise<SubscriptionDependencyItem[]> {
  const res = await executor.queryAsync(
    `MATCH (root:Product {productId: $productId})-[r:REQUIRES|OPTIONAL_ADDON]->(sub:Subscription)
     OPTIONAL MATCH (sub)-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)-[:SUPPORTED_BY]->(s:Source)
     RETURN r, sub, po, s
     ORDER BY r.mandatory DESC, sub.subscriptionId ASC, po.observedAt DESC`,
    { productId }
  );

  const byKey = new Map<string, SubscriptionDependencyItem>();
  const seenObs = new Set<string>();

  for (const row of res.rows) {
    const rel = row.r as GraphRelationshipValue;
    const subscription = toSubscriptionNode(row.sub as GraphNodeValue);
    const key = `${subscription.subscriptionId}:${String(rel.properties.dependencyId)}`;

    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        subscription,
        mandatory: rel.type === "REQUIRES" && Boolean(rel.properties.mandatory),
        dependencyId: String(rel.properties.dependencyId),
        assertionId: String(rel.properties.assertionId),
        conditionCode: String(rel.properties.conditionCode),
        verificationStatus: String(
          rel.properties.verificationStatus
        ) as VerificationStatus,
        priceObservations: [],
      };
      byKey.set(key, entry);
    }

    if (row.po && row.s) {
      const observation = toPriceObservationNode(row.po as GraphNodeValue);
      const source = toSourceNode(row.s as GraphNodeValue);
      const obsKey = `${key}:${observation.observationId}:${source.sourceId}`;
      if (!seenObs.has(obsKey)) {
        seenObs.add(obsKey);
        entry.priceObservations.push({ observation, source });
      }
    }
  }

  return [...byKey.values()];
}

/** Q9: Identify mandatory dependencies shared by two products. */
export async function getSharedDependencies(
  executor: QueryExecutor,
  leftProductId: string,
  rightProductId: string,
  maxDepth?: number
): Promise<SharedDependencyItem[]> {
  const depth = validateMaxDepth(maxDepth);

  const res = await executor.queryAsync(
    `MATCH lp = (left:Product {productId: $leftProductId})-[:REQUIRES*1..${depth}]->(shared)
     WHERE ALL(rel IN relationships(lp) WHERE rel.mandatory = true)
       AND (shared:Product OR shared:Subscription OR shared:CostItem)
     WITH shared, min(length(lp)) AS leftHopDepth
     MATCH rp = (right:Product {productId: $rightProductId})-[:REQUIRES*1..${depth}]->(shared)
     WHERE ALL(rel IN relationships(rp) WHERE rel.mandatory = true)
     RETURN shared, leftHopDepth, min(length(rp)) AS rightHopDepth`,
    { leftProductId, rightProductId }
  );

  const results: SharedDependencyItem[] = [];
  for (const row of res.rows) {
    const targetNode = row.shared as GraphNodeValue;
    const { targetKind, targetId, targetName } = resolveDependencyTarget(targetNode);
    results.push({
      targetKind,
      targetId,
      targetName,
      leftHopDepth: Number(row.leftHopDepth),
      rightHopDepth: Number(row.rightHopDepth),
    });
  }

  return results.sort((a, b) => a.targetId.localeCompare(b.targetId));
}

function mergeResultGraph(
  targetNodes: Map<string, GraphProjectionNode>,
  targetRels: Map<string, GraphProjectionRelationship>,
  graph: GraphResultGraph
): void {
  for (const node of graph.nodes) {
    if (!targetNodes.has(node.elementId)) {
      targetNodes.set(node.elementId, {
        elementId: node.elementId,
        labels: [...node.labels],
        properties: { ...node.properties },
      });
    }
  }
  for (const rel of graph.relationships) {
    if (!targetRels.has(rel.elementId)) {
      targetRels.set(rel.elementId, {
        elementId: rel.elementId,
        type: rel.type,
        startElementId: rel.startElementId,
        endElementId: rel.endElementId,
        properties: { ...rel.properties },
      });
    }
  }
}

/**
 * Q10: Project a product's bounded dependency, requirement, compatibility, and
 * evidence neighborhood via result.graph() for Cytoscape.js visualization.
 */
export async function getProductGraph(
  executor: QueryExecutor,
  productId: string,
  maxDepth?: number,
  view: GraphViewMode = "all"
): Promise<GraphProjection> {
  const depth = validateMaxDepth(maxDepth);
  const nodes = new Map<string, GraphProjectionNode>();
  const rels = new Map<string, GraphProjectionRelationship>();

  // 1. Always locate root + mandatory dependency paths so we know all downstream Product IDs.
  const depRes = await executor.queryAsync(
    `MATCH (root:Product {productId: $productId})
     OPTIONAL MATCH depPath = (root)-[:REQUIRES*1..${depth}]->(dep)
       WHERE ALL(rel IN relationships(depPath) WHERE rel.mandatory = true)
     RETURN root, collect(DISTINCT depPath) AS depPaths`,
    { productId }
  );
  mergeResultGraph(nodes, rels, depRes.graph());

  const subjectProductIds = new Set<string>([productId]);
  for (const n of nodes.values()) {
    if (n.labels.includes("Product") && typeof n.properties.productId === "string") {
      subjectProductIds.add(n.properties.productId);
    }
  }
  const productIdList = [...subjectProductIds];

  // 2. Ownership view (optional addons + dependency assertions)
  if (view === "all" || view === "ownership" || view === "evidence") {
    const ownExtras = await executor.queryAsync(
      `MATCH (root:Product {productId: $productId})
       OPTIONAL MATCH (root)-[optRel:OPTIONAL_ADDON]->(optTarget)
       RETURN root, collect(DISTINCT optRel) AS optRels, collect(DISTINCT optTarget) AS optTargets`,
      { productId }
    );
    mergeResultGraph(nodes, rels, ownExtras.graph());
  }

  if (view === "all" || view === "evidence") {
    const depAssertions = await executor.queryAsync(
      `MATCH (p:Product)-[daRel:HAS_DEPENDENCY_ASSERTION]->(da:DependencyAssertion)-[aboutRel:ABOUT_TARGET]->(t)
       WHERE p.productId IN $productIds
       OPTIONAL MATCH (da)-[srcRel:SUPPORTED_BY]->(s:Source)
       RETURN p, daRel, da, aboutRel, t, srcRel, s`,
      { productIds: productIdList }
    );
    mergeResultGraph(nodes, rels, depAssertions.graph());
  }

  // 3. Compatibility view (requirements, requirement assertions, supports, compatibility assertions)
  if (view === "all" || view === "compatibility" || view === "evidence") {
    const reqRes = await executor.queryAsync(
      `MATCH (p:Product)-[reqRel:HAS_REQUIREMENT]->(req:Requirement)
       WHERE p.productId IN $productIds
       OPTIONAL MATCH (p)-[raRel:HAS_REQUIREMENT_ASSERTION]->(ra:RequirementAssertion)-[raAbout:ABOUT_TARGET]->(req)
       OPTIONAL MATCH (ra)-[raSrcRel:SUPPORTED_BY]->(raSrc:Source)
       RETURN p, reqRel, req, raRel, ra, raAbout, raSrcRel, raSrc`,
      { productIds: productIdList }
    );
    mergeResultGraph(nodes, rels, reqRes.graph());

    const compatRes = await executor.queryAsync(
      `MATCH (p:Product)
       WHERE p.productId IN $productIds
       OPTIONAL MATCH (p)-[supRel:SUPPORTS]->(supTarget)
       OPTIONAL MATCH (p)-[caRel:HAS_COMPATIBILITY_ASSERTION]->(ca:CompatibilityAssertion)-[caAbout:ABOUT_TARGET]->(caTarget)
       OPTIONAL MATCH (ca)-[caSrcRel:SUPPORTED_BY]->(caSrc:Source)
       RETURN p, supRel, supTarget, caRel, ca, caAbout, caSrcRel, caSrc`,
      { productIds: productIdList }
    );
    mergeResultGraph(nodes, rels, compatRes.graph());
  }

  // 4. Evidence view (offers, merchants, price observations, sources)
  if (view === "all" || view === "evidence") {
    const offerRes = await executor.queryAsync(
      `MATCH (p:Product)-[offerRel:HAS_OFFER]->(offer:Offer)-[soldRel:SOLD_BY]->(merchant:Merchant)
       WHERE p.productId IN $productIds
       OPTIONAL MATCH (offer)-[poRel:HAS_PRICE_OBSERVATION]->(po:PriceObservation)-[poSrcRel:SUPPORTED_BY]->(poSrc:Source)
       RETURN p, offerRel, offer, soldRel, merchant, poRel, po, poSrcRel, poSrc`,
      { productIds: productIdList }
    );
    mergeResultGraph(nodes, rels, offerRes.graph());

    const subCostRes = await executor.queryAsync(
      `MATCH (root:Product {productId: $productId})-[:REQUIRES|OPTIONAL_ADDON]->(target)-[poRel:HAS_PRICE_OBSERVATION]->(po:PriceObservation)-[poSrcRel:SUPPORTED_BY]->(poSrc:Source)
       WHERE target:Subscription OR target:CostItem
       RETURN target, poRel, po, poSrcRel, poSrc`,
      { productId }
    );
    mergeResultGraph(nodes, rels, subCostRes.graph());
  }

  // Guarantee every returned relationship connects nodes present in the returned node set.
  const validRelationships = [...rels.values()].filter(
    (r) => nodes.has(r.startElementId) && nodes.has(r.endElementId)
  );

  // Keep GraphPathValue import used
  void (0 as unknown as GraphPathValue | undefined);

  return {
    nodes: [...nodes.values()],
    relationships: validRelationships,
  };
}
