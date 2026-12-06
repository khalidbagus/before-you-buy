import type {
  GraphNodeValue,
  GraphQueryExecutor as QueryExecutor,
} from "../executor.js";
import type {
  CostSharingPolicy,
  DependencyAssertionNode,
  DependencyAssertionRecord,
  DependencyEvidenceItem,
  FeatureAssertionNode,
  FeatureAssertionRecord,
  PriceEvidenceItem,
  ProductEvidenceBundle,
  SourceNode,
} from "../types/graph.js";
import { getCompatibilityAssertions } from "./compatibility.js";
import {
  decodeNodeProperties,
  resolveDependencyTarget,
  toPriceObservationNode,
  toSourceNode,
} from "./helpers.js";

function normalizeDependencyAssertion(node: GraphNodeValue): DependencyAssertionNode {
  const raw = decodeNodeProperties<DependencyAssertionNode>(node);
  return {
    ...raw,
    costSharingPolicy: (raw.costSharingPolicy ?? "unknown") as CostSharingPolicy,
    validFrom: raw.validFrom ?? null,
    validUntil: raw.validUntil ?? null,
    notes: raw.notes ?? null,
  };
}

/** Retrieve DependencyAssertion records and their Sources for a set of product IDs. */
export async function getDependencyAssertionsForProducts(
  executor: QueryExecutor,
  productIds: string[]
): Promise<DependencyAssertionRecord[]> {
  if (productIds.length === 0) {
    return [];
  }

  const res = await executor.queryAsync(
    `MATCH (p:Product)-[:HAS_DEPENDENCY_ASSERTION]->(da:DependencyAssertion)-[:ABOUT_TARGET]->(target)
     WHERE p.productId IN $productIds
     OPTIONAL MATCH (da)-[:SUPPORTED_BY]->(s:Source)
     RETURN p.productId AS sourceProductId, da, target, s
     ORDER BY p.productId ASC, da.assertionId ASC, s.sourceId ASC`,
    { productIds }
  );

  const byAssertion = new Map<string, DependencyAssertionRecord>();
  const seenSources = new Set<string>();

  for (const row of res.rows) {
    const assertion = normalizeDependencyAssertion(row.da as GraphNodeValue);
    const { targetKind, targetId, targetName } = resolveDependencyTarget(
      row.target as GraphNodeValue
    );
    const sourceProductId = String(row.sourceProductId);
    const key = `${sourceProductId}:${assertion.assertionId}`;

    let entry = byAssertion.get(key);
    if (!entry) {
      entry = {
        sourceProductId,
        targetKind,
        targetId,
        targetName,
        assertion,
        sources: [],
      };
      byAssertion.set(key, entry);
    }

    if (row.s) {
      const source = toSourceNode(row.s as GraphNodeValue);
      const srcKey = `${key}:${source.sourceId}`;
      if (!seenSources.has(srcKey)) {
        seenSources.add(srcKey);
        entry.sources.push(source);
      }
    }
  }

  return [...byAssertion.values()];
}

/** Q8: Trace dependency, compatibility, and price observations to Source nodes. */
export async function getEvidenceForProduct(
  executor: QueryExecutor,
  productId: string
): Promise<ProductEvidenceBundle> {
  // 1. Price evidence for product offers AND directly required/optional subscriptions & cost items.
  const offerPriceRes = await executor.queryAsync(
    `MATCH (p:Product {productId: $productId})-[:HAS_OFFER]->(o:Offer)-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)-[:SUPPORTED_BY]->(s:Source)
     OPTIONAL MATCH (o)-[:SOLD_BY]->(m:Merchant)
     RETURN 'Offer' AS subjectKind, o.offerId AS subjectId, coalesce(m.name, o.offerId) AS subjectLabel, po, s
     ORDER BY o.offerId ASC, po.observationId ASC`,
    { productId }
  );

  const depPriceRes = await executor.queryAsync(
    `MATCH (p:Product {productId: $productId})-[:REQUIRES|OPTIONAL_ADDON]->(target)-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)-[:SUPPORTED_BY]->(s:Source)
     WHERE target:Subscription OR target:CostItem
     RETURN CASE WHEN target:Subscription THEN 'Subscription' ELSE 'CostItem' END AS subjectKind,
            coalesce(target.subscriptionId, target.costItemId) AS subjectId,
            target.name AS subjectLabel,
            po,
            s
     ORDER BY subjectId ASC, po.observationId ASC`,
    { productId }
  );

  const priceByObs = new Map<string, PriceEvidenceItem>();
  const seenPriceSources = new Set<string>();

  for (const row of [...offerPriceRes.rows, ...depPriceRes.rows]) {
    const subjectKind = String(row.subjectKind) as "Offer" | "Subscription" | "CostItem";
    const subjectId = String(row.subjectId);
    const subjectLabel = String(row.subjectLabel);
    const observation = toPriceObservationNode(row.po as GraphNodeValue);
    const source = toSourceNode(row.s as GraphNodeValue);
    const key = `${subjectKind}:${subjectId}:${observation.observationId}`;

    let entry = priceByObs.get(key);
    if (!entry) {
      entry = {
        subjectKind,
        subjectId,
        subjectLabel,
        observation,
        sources: [],
      };
      priceByObs.set(key, entry);
    }

    const srcKey = `${key}:${source.sourceId}`;
    if (!seenPriceSources.has(srcKey)) {
      seenPriceSources.add(srcKey);
      entry.sources.push(source);
    }
  }

  // 2. Dependency assertion evidence.
  const depEvidenceRes = await executor.queryAsync(
    `MATCH (p:Product {productId: $productId})-[:HAS_DEPENDENCY_ASSERTION]->(da:DependencyAssertion)-[:ABOUT_TARGET]->(target)
     OPTIONAL MATCH (da)-[:SUPPORTED_BY]->(s:Source)
     RETURN da, target, s
     ORDER BY da.assertionId ASC, s.sourceId ASC`,
    { productId }
  );

  const depByAssertion = new Map<string, DependencyEvidenceItem>();
  const seenDepSources = new Set<string>();

  for (const row of depEvidenceRes.rows) {
    const assertion = normalizeDependencyAssertion(row.da as GraphNodeValue);
    const { targetKind, targetId, targetName } = resolveDependencyTarget(
      row.target as GraphNodeValue
    );

    let entry = depByAssertion.get(assertion.assertionId);
    if (!entry) {
      entry = {
        assertion,
        targetKind,
        targetId,
        targetName,
        sources: [],
      };
      depByAssertion.set(assertion.assertionId, entry);
    }

    if (row.s) {
      const source: SourceNode = toSourceNode(row.s as GraphNodeValue);
      const srcKey = `${assertion.assertionId}:${source.sourceId}`;
      if (!seenDepSources.has(srcKey)) {
        seenDepSources.add(srcKey);
        entry.sources.push(source);
      }
    }
  }

  // 3. Compatibility assertion evidence.
  const compatibilityEvidence = await getCompatibilityAssertions(executor, productId);

  return {
    productId,
    priceEvidence: [...priceByObs.values()],
    dependencyEvidence: [...depByAssertion.values()],
    compatibilityEvidence,
  };
}

/**
 * Retrieve FeatureAssertion + Source provenance for a product from Relate.
 */
export async function getFeatureAssertions(
  executor: QueryExecutor,
  productId: string
): Promise<FeatureAssertionRecord[]> {
  const res = await executor.queryAsync(
    `MATCH (p:Product {productId: $productId})-[:HAS_FEATURE_ASSERTION]->(fa:FeatureAssertion)
     OPTIONAL MATCH (fa)-[:SUPPORTED_BY]->(s:Source)
     RETURN p.productId AS productId, fa, s
     ORDER BY fa.featureCode ASC, fa.assertionId ASC, s.sourceId ASC`,
    { productId }
  );

  const byId = new Map<string, FeatureAssertionRecord>();
  const seenSources = new Set<string>();

  for (const row of res.rows) {
    const raw = decodeNodeProperties<FeatureAssertionNode>(row.fa as GraphNodeValue);
    const assertion: FeatureAssertionNode = {
      ...raw,
      targetKind: raw.targetKind ?? null,
      targetId: raw.targetId ?? null,
      notes: raw.notes ?? null,
      dataClassification: raw.dataClassification ?? "illustrative",
    };

    let entry = byId.get(assertion.assertionId);
    if (!entry) {
      entry = {
        productId: String(row.productId),
        assertion,
        sources: [],
      };
      byId.set(assertion.assertionId, entry);
    }

    if (row.s) {
      const source = toSourceNode(row.s as GraphNodeValue);
      const srcKey = `${assertion.assertionId}:${source.sourceId}`;
      if (!seenSources.has(srcKey)) {
        seenSources.add(srcKey);
        entry.sources.push(source);
      }
    }
  }

  return [...byId.values()];
}
