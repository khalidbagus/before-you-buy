import type { GraphQueryExecutor } from "./executor.js";
import type { SchemaInitResult } from "./types/graph.js";

export const SCHEMA_VERSION = "2.3.1";

export interface ConstraintDefinition {
  name: string;
  label: string;
  property: string;
}

export const SCHEMA_CONSTRAINTS: readonly ConstraintDefinition[] = [
  { name: "product_product_id_unique", label: "Product", property: "productId" },
  { name: "offer_offer_id_unique", label: "Offer", property: "offerId" },
  { name: "merchant_merchant_id_unique", label: "Merchant", property: "merchantId" },
  {
    name: "price_observation_observation_id_unique",
    label: "PriceObservation",
    property: "observationId",
  },
  {
    name: "subscription_subscription_id_unique",
    label: "Subscription",
    property: "subscriptionId",
  },
  { name: "cost_item_cost_item_id_unique", label: "CostItem", property: "costItemId" },
  {
    name: "requirement_requirement_id_unique",
    label: "Requirement",
    property: "requirementId",
  },
  { name: "ecosystem_ecosystem_id_unique", label: "Ecosystem", property: "ecosystemId" },
  { name: "protocol_protocol_id_unique", label: "Protocol", property: "protocolId" },
  { name: "user_setup_setup_id_unique", label: "UserSetup", property: "setupId" },
  { name: "source_source_id_unique", label: "Source", property: "sourceId" },
  {
    name: "dependency_assertion_assertion_id_unique",
    label: "DependencyAssertion",
    property: "assertionId",
  },
  {
    name: "compatibility_assertion_assertion_id_unique",
    label: "CompatibilityAssertion",
    property: "assertionId",
  },
  {
    name: "requirement_assertion_assertion_id_unique",
    label: "RequirementAssertion",
    property: "assertionId",
  },
  {
    name: "feature_assertion_assertion_id_unique",
    label: "FeatureAssertion",
    property: "assertionId",
  },
];

export async function initializeSchema(
  db: GraphQueryExecutor & { checkpoint?(): Promise<void> }
): Promise<SchemaInitResult> {
  for (const constraint of SCHEMA_CONSTRAINTS) {
    const cypher = `CREATE CONSTRAINT ${constraint.name} IF NOT EXISTS FOR (n:${constraint.label}) REQUIRE n.${constraint.property} IS UNIQUE`;
    await db.queryAsync(cypher);
  }

  const showRes = await db.queryAsync("SHOW CONSTRAINTS");
  const activeConstraints = showRes.rows.map((row) => ({
    name: String(row.name),
    labelsOrTypes: Array.isArray(row.labelsOrTypes)
      ? row.labelsOrTypes.map(String)
      : [],
    properties: Array.isArray(row.properties) ? row.properties.map(String) : [],
  }));

  if (db.checkpoint) {
    await db.checkpoint();
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    constraintsExecuted: SCHEMA_CONSTRAINTS.length,
    activeConstraints,
  };
}
