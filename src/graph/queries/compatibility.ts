import type {
  GraphNodeValue,
  GraphQueryExecutor as QueryExecutor,
} from "../executor.js";
import type {
  CompatibilityAssertionDetail,
  CompatibilityAssertionNode,
  ProductCapabilitiesDetail,
  ProductCompatibilityRecord,
} from "../types/graph.js";
import {
  decodeNodeProperties,
  resolveCompatibilityTarget,
  toEcosystemNode,
  toProtocolNode,
  toSourceNode,
} from "./helpers.js";

function normalizeCompatibilityAssertion(
  node: GraphNodeValue
): CompatibilityAssertionNode {
  const rawAssertion = decodeNodeProperties<CompatibilityAssertionNode>(node);
  return {
    ...rawAssertion,
    dataClassification: rawAssertion.dataClassification ?? "illustrative",
    firmwareRange: rawAssertion.firmwareRange ?? null,
    validFrom: rawAssertion.validFrom ?? null,
    validUntil: rawAssertion.validUntil ?? null,
    notes: rawAssertion.notes ?? null,
  };
}

/** Q7: Retrieve CompatibilityAssertions, their targets, and supporting Sources. */
export async function getCompatibilityAssertions(
  executor: QueryExecutor,
  productId: string
): Promise<CompatibilityAssertionDetail[]> {
  const records = await getCompatibilityAssertionsForProducts(executor, [
    productId,
  ]);
  return records.map(({ productId: _ignored, ...rest }) => rest);
}

/** Batch-retrieve CompatibilityAssertions for multiple products. */
export async function getCompatibilityAssertionsForProducts(
  executor: QueryExecutor,
  productIds: string[]
): Promise<ProductCompatibilityRecord[]> {
  if (productIds.length === 0) {
    return [];
  }

  const res = await executor.queryAsync(
    `MATCH (p:Product)-[:HAS_COMPATIBILITY_ASSERTION]->(ca:CompatibilityAssertion)-[:ABOUT_TARGET]->(target)
     WHERE p.productId IN $productIds
     OPTIONAL MATCH (ca)-[:SUPPORTED_BY]->(s:Source)
     RETURN p.productId AS productId, ca, target, s
     ORDER BY p.productId ASC, ca.assertionId ASC, s.sourceId ASC`,
    { productIds }
  );

  const byKey = new Map<string, ProductCompatibilityRecord>();
  const seenSources = new Set<string>();

  for (const row of res.rows) {
    const productId = String(row.productId);
    const assertion = normalizeCompatibilityAssertion(row.ca as GraphNodeValue);
    const { targetKind, targetId, targetName } = resolveCompatibilityTarget(
      row.target as GraphNodeValue
    );
    const key = `${productId}:${assertion.assertionId}`;

    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        productId,
        assertion,
        targetKind,
        targetId,
        targetName,
        sources: [],
      };
      byKey.set(key, entry);
    }

    if (row.s) {
      const source = toSourceNode(row.s as GraphNodeValue);
      const sourceKey = `${key}:${source.sourceId}`;
      if (!seenSources.has(sourceKey)) {
        seenSources.add(sourceKey);
        entry.sources.push(source);
      }
    }
  }

  return [...byKey.values()];
}

/** Retrieve advertised SUPPORTS Protocol and Ecosystem nodes for a product. */
export async function getProductCapabilities(
  executor: QueryExecutor,
  productId: string
): Promise<ProductCapabilitiesDetail> {
  const protoRes = await executor.queryAsync(
    `MATCH (:Product {productId: $productId})-[:SUPPORTS]->(proto:Protocol)
     RETURN proto
     ORDER BY proto.protocolId ASC`,
    { productId }
  );

  const ecoRes = await executor.queryAsync(
    `MATCH (:Product {productId: $productId})-[:SUPPORTS]->(eco:Ecosystem)
     RETURN eco
     ORDER BY eco.ecosystemId ASC`,
    { productId }
  );

  return {
    productId,
    protocols: protoRes.rows.map((r) => toProtocolNode(r.proto as GraphNodeValue)),
    ecosystems: ecoRes.rows.map((r) => toEcosystemNode(r.eco as GraphNodeValue)),
  };
}

/** Verify whether an Ecosystem, Protocol, or Product integration target exists. */
export async function integrationTargetExists(
  executor: QueryExecutor,
  targetKind: "Ecosystem" | "Protocol" | "Product",
  targetId: string
): Promise<{ exists: boolean; name: string | null }> {
  const meta =
    targetKind === "Ecosystem"
      ? { label: "Ecosystem", idProp: "ecosystemId" }
      : targetKind === "Protocol"
        ? { label: "Protocol", idProp: "protocolId" }
        : { label: "Product", idProp: "productId" };

  const res = await executor.queryAsync(
    `MATCH (t:${meta.label} {${meta.idProp}: $targetId})
     RETURN t.name AS name`,
    { targetId }
  );

  if (res.rows.length === 0) {
    return { exists: false, name: null };
  }
  return { exists: true, name: String(res.rows[0].name) };
}
