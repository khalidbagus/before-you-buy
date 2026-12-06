import type {
  GraphNodeValue,
  GraphQueryExecutor as QueryExecutor,
  GraphRelationshipValue,
} from "../executor.js";
import type {
  ProductRequirementAssertionRecord,
  RequirementAssertionNode,
} from "../types/graph.js";
import {
  decodeNodeProperties,
  toRequirementNode,
  toSourceNode,
} from "./helpers.js";

function normalizeRequirementAssertion(node: GraphNodeValue): RequirementAssertionNode {
  const raw = decodeNodeProperties<RequirementAssertionNode>(node);
  return {
    ...raw,
    dataClassification: raw.dataClassification ?? "illustrative",
    validFrom: raw.validFrom ?? null,
    validUntil: raw.validUntil ?? null,
    notes: raw.notes ?? null,
    lifecycleScope: raw.lifecycleScope ?? undefined,
  };
}

/**
 * Batch-retrieve technical requirements and their RequirementAssertion + Source
 * provenance for a list of productIds (root + mandatory dependencies).
 */
export async function getRequirementsForProducts(
  executor: QueryExecutor,
  productIds: string[]
): Promise<ProductRequirementAssertionRecord[]> {
  if (productIds.length === 0) {
    return [];
  }

  const res = await executor.queryAsync(
    `MATCH (p:Product)-[r:HAS_REQUIREMENT]->(req:Requirement)
     WHERE p.productId IN $productIds
     OPTIONAL MATCH (p)-[:HAS_REQUIREMENT_ASSERTION]->(ra:RequirementAssertion)-[:ABOUT_TARGET]->(req)
     OPTIONAL MATCH (ra)-[:SUPPORTED_BY]->(s:Source)
     RETURN p.productId AS productId, r, req, ra, s
     ORDER BY p.productId ASC, req.requirementId ASC, ra.assertionId ASC, s.sourceId ASC`,
    { productIds }
  );

  const byKey = new Map<string, ProductRequirementAssertionRecord>();
  const seenSources = new Set<string>();

  for (const row of res.rows) {
    const productId = String(row.productId);
    const rel = row.r as GraphRelationshipValue;
    const requirement = toRequirementNode(row.req as GraphNodeValue);
    const assertion = row.ra
      ? normalizeRequirementAssertion(row.ra as GraphNodeValue)
      : null;

    const key = `${productId}:${requirement.requirementId}:${assertion?.assertionId ?? "none"}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        productId,
        requirement,
        mandatory: Boolean(rel.properties.mandatory),
        conditionCode: String(rel.properties.conditionCode),
        assertion,
        sources: [],
      };
      byKey.set(key, entry);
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

  return [...byKey.values()];
}

/**
 * Retrieve RequirementAssertion records directly for a list of productIds.
 */
export async function getRequirementAssertionsForProducts(
  executor: QueryExecutor,
  productIds: string[]
): Promise<ProductRequirementAssertionRecord[]> {
  if (productIds.length === 0) {
    return [];
  }

  const res = await executor.queryAsync(
    `MATCH (p:Product)-[:HAS_REQUIREMENT_ASSERTION]->(ra:RequirementAssertion)-[:ABOUT_TARGET]->(req:Requirement)
     WHERE p.productId IN $productIds
     OPTIONAL MATCH (p)-[r:HAS_REQUIREMENT]->(req)
     OPTIONAL MATCH (ra)-[:SUPPORTED_BY]->(s:Source)
     RETURN p.productId AS productId, r, req, ra, s
     ORDER BY p.productId ASC, ra.assertionId ASC, s.sourceId ASC`,
    { productIds }
  );

  const byKey = new Map<string, ProductRequirementAssertionRecord>();
  const seenSources = new Set<string>();

  for (const row of res.rows) {
    const productId = String(row.productId);
    const rel = row.r as GraphRelationshipValue | null;
    const requirement = toRequirementNode(row.req as GraphNodeValue);
    const assertion = normalizeRequirementAssertion(row.ra as GraphNodeValue);
    const key = `${productId}:${assertion.assertionId}`;

    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        productId,
        requirement,
        mandatory: rel ? Boolean(rel.properties.mandatory) : assertion.mandatory,
        conditionCode: rel
          ? String(rel.properties.conditionCode)
          : assertion.conditionCode,
        assertion,
        sources: [],
      };
      byKey.set(key, entry);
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

  return [...byKey.values()];
}
