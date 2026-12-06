import type {
  GraphNodeValue,
  GraphQueryExecutor as QueryExecutor,
  GraphRelationshipValue,
} from "../executor.js";
import type {
  CatalogContext,
  EcosystemNode,
  ProductNode,
  ProtocolNode,
  RequirementNode,
  SetupOptionsData,
  UserSetupDetail,
  UserSetupNode,
} from "../types/graph.js";
import {
  decodeNodeProperties,
  toEcosystemNode,
  toProductNode,
  toProtocolNode,
  toRequirementNode,
} from "./helpers.js";

/** Retrieve UserSetup with owned products, capabilities, ecosystems, and protocols. */
export async function getUserSetup(
  executor: QueryExecutor,
  setupId: string
): Promise<UserSetupDetail | null> {
  const setupRes = await executor.queryAsync(
    `MATCH (u:UserSetup {setupId: $setupId})
     RETURN u`,
    { setupId }
  );

  if (setupRes.rows.length === 0) {
    return null;
  }

  const rawSetup = decodeNodeProperties<UserSetupNode>(setupRes.rows[0].u as GraphNodeValue);
  const setup: UserSetupNode = {
    ...rawSetup,
    inventoryComplete: Boolean(rawSetup.inventoryComplete ?? false),
    explicitlyAbsentProductIds: Array.isArray(rawSetup.explicitlyAbsentProductIds)
      ? rawSetup.explicitlyAbsentProductIds.map(String)
      : [],
    configuredProductIds: Array.isArray(rawSetup.configuredProductIds)
      ? rawSetup.configuredProductIds.map(String)
      : [],
  };

  const ownedRes = await executor.queryAsync(
    `MATCH (u:UserSetup {setupId: $setupId})-[r:OWNS]->(p:Product)
     RETURN r, p
     ORDER BY p.productId ASC`,
    { setupId }
  );

  const capRes = await executor.queryAsync(
    `MATCH (:UserSetup {setupId: $setupId})-[:HAS_CAPABILITY]->(req:Requirement)
     RETURN req
     ORDER BY req.requirementId ASC`,
    { setupId }
  );

  const ecoRes = await executor.queryAsync(
    `MATCH (:UserSetup {setupId: $setupId})-[:USES_ECOSYSTEM]->(eco:Ecosystem)
     RETURN eco
     ORDER BY eco.ecosystemId ASC`,
    { setupId }
  );

  const protoRes = await executor.queryAsync(
    `MATCH (:UserSetup {setupId: $setupId})-[:HAS_PROTOCOL]->(proto:Protocol)
     RETURN proto
     ORDER BY proto.protocolId ASC`,
    { setupId }
  );

  const ownedProducts: Array<{
    product: ProductNode;
    quantity: number;
    verifiedAt: string;
  }> = ownedRes.rows.map((row) => {
    const rel = row.r as GraphRelationshipValue;
    return {
      product: toProductNode(row.p as GraphNodeValue),
      quantity: Number(rel.properties.quantity),
      verifiedAt: String(rel.properties.verifiedAt),
    };
  });

  const capabilities: RequirementNode[] = capRes.rows.map((row) =>
    toRequirementNode(row.req as GraphNodeValue)
  );
  const ecosystems: EcosystemNode[] = ecoRes.rows.map((row) =>
    toEcosystemNode(row.eco as GraphNodeValue)
  );
  const protocols: ProtocolNode[] = protoRes.rows.map((row) =>
    toProtocolNode(row.proto as GraphNodeValue)
  );

  return {
    setup,
    ownedProducts,
    capabilities,
    ecosystems,
    protocols,
  };
}

/** Retrieve catalog metadata needed for user setup & ecosystem configuration UI. */
export async function getSetupOptions(
  executor: QueryExecutor,
  filter?: { catalogContext?: CatalogContext }
): Promise<SetupOptionsData> {
  const ctx = filter?.catalogContext;
  const ctxFilter = (alias: string) =>
    ctx ? `COALESCE(${alias}.catalogContext, 'illustrative') = $catalogContext` : "";
  const params: Record<string, string> = ctx ? { catalogContext: ctx } : {};

  const [productsRes, ecoRes, protoRes, reqRes, setupsRes] = await Promise.all([
    executor.queryAsync(
      `MATCH (p:Product)
       WHERE p.productType IN ['hub', 'accessory', 'storage_device']
       ${ctx ? `AND ${ctxFilter("p")}` : ""}
       RETURN p
       ORDER BY p.productType ASC, p.name ASC`,
      params
    ),
    executor.queryAsync(
      `MATCH (e:Ecosystem)
       ${ctx ? `WHERE ${ctxFilter("e")}` : ""}
       RETURN e
       ORDER BY e.name ASC`,
      params
    ),
    executor.queryAsync(
      `MATCH (pr:Protocol)
       ${ctx ? `WHERE ${ctxFilter("pr")}` : ""}
       RETURN pr
       ORDER BY pr.name ASC`,
      params
    ),
    executor.queryAsync(
      `MATCH (r:Requirement)
       ${ctx ? `WHERE ${ctxFilter("r")}` : ""}
       RETURN r
       ORDER BY r.requirementId ASC`,
      params
    ),
    executor.queryAsync(
      `MATCH (u:UserSetup)
       ${ctx ? `WHERE ${ctxFilter("u")}` : ""}
       RETURN u
       ORDER BY u.setupId ASC`,
      params
    ),
  ]);

  return {
    hubsAndAccessories: productsRes.rows.map((r) =>
      toProductNode(r.p as GraphNodeValue)
    ),
    ecosystems: ecoRes.rows.map((r) => toEcosystemNode(r.e as GraphNodeValue)),
    protocols: protoRes.rows.map((r) => toProtocolNode(r.pr as GraphNodeValue)),
    requirements: reqRes.rows.map((r) => toRequirementNode(r.r as GraphNodeValue)),
    seededSetups: setupsRes.rows.map((r) => {
      const s = decodeNodeProperties<UserSetupNode>(r.u as GraphNodeValue);
      return {
        setupId: s.setupId,
        name: s.name,
        region: s.region,
        currency: s.currency,
        inventoryComplete: Boolean(s.inventoryComplete ?? false),
      };
    }),
  };
}
