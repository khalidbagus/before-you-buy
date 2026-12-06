export const ANALYSIS_AS_OF = "2026-11-15T12:00:00Z";
export const SOURCE_ID = "src-w0-mattercam-catalog";

export interface FixtureQueryExecutor {
  execute(cypher: string, params?: Record<string, unknown> | null): Promise<void> | void;
}

/**
 * Exact copy of the 14 uniqueness constraints from `src/graph/schema.ts` (v2.3.0),
 * kept decoupled so browser worker typecheck does not pull `src/graph/database.ts` (`node:fs`).
 */
export const W0_SCHEMA_CONSTRAINTS = [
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
] as const;

/**
 * Seeds the isolated MatterCam Outdoor + CloudCam Lite (7900 minor units) fixture.
 * Matches canonical IDs and prices from `data/catalog/demo-catalog.ts`.
 */
export async function seedW0FixtureGraph(exec: FixtureQueryExecutor): Promise<void> {
  // 1. Sources
  await exec.execute(
    `MERGE (s:Source {sourceId: $sourceId})
     SET s.url = $url,
         s.publisher = $publisher,
         s.sourceType = $sourceType,
         s.title = $title,
         s.publishedAt = $publishedAt,
         s.retrievedAt = $retrievedAt,
         s.contentHash = $contentHash,
         s.dataClassification = $dataClassification,
         s.catalogContext = $catalogContext`,
    {
      sourceId: SOURCE_ID,
      url: "https://example.test/catalog/mattercam",
      publisher: "BeforeYouBuy W0 Fixture",
      sourceType: "manufacturer_spec",
      title: "W0 MatterCam & CloudCam Reference Catalog",
      publishedAt: "2026-11-01T00:00:00Z",
      retrievedAt: ANALYSIS_AS_OF,
      contentHash: "sha256-w0-fixture",
      dataClassification: "illustrative",
      catalogContext: "illustrative",
    }
  );

  // 2. Products
  const products = [
    {
      productId: "prod-mattercam-outdoor",
      name: "MatterCam Outdoor",
      manufacturer: "MeshVision Demo",
      model: "MCO-410",
      variant: "Outdoor",
      productType: "camera",
      category: "camera",
      region: "US",
    },
    {
      productId: "prod-matter-bridge",
      name: "Matter Bridge",
      manufacturer: "MeshVision Demo",
      model: "MVB-02",
      variant: "Thread/Matter",
      productType: "hub",
      category: "hub",
      region: "US",
    },
    {
      productId: "prod-power-adapter",
      name: "Power Adapter",
      manufacturer: "VaultTech Accessories",
      model: "VPA-12V",
      variant: "12V 2A",
      productType: "accessory",
      category: "accessory",
      region: "US",
    },
    {
      productId: "prod-weatherproof-mount",
      name: "Weatherproof Mount",
      manufacturer: "VaultTech Accessories",
      model: "VWM-01",
      variant: "Universal",
      productType: "accessory",
      category: "accessory",
      region: "US",
    },
    {
      productId: "prod-cloudcam-lite",
      name: "CloudCam Lite",
      manufacturer: "FictionalSense Labs",
      model: "CCL-100",
      variant: "Standard",
      productType: "camera",
      category: "camera",
      region: "US",
    },
  ];

  for (const p of products) {
    await exec.execute(
      `MERGE (n:Product {productId: $productId})
       SET n.name = $name,
           n.manufacturer = $manufacturer,
           n.model = $model,
           n.variant = $variant,
           n.productType = $productType,
           n.category = $category,
           n.region = $region,
           n.dataClassification = 'illustrative',
           n.catalogContext = 'illustrative',
           n.mpns = [$model],
           n.gtins = [],
           n.aliases = [$name]`,
      p
    );
  }

  // 3. Merchant, Offers, PriceObservations
  await exec.execute(
    `MERGE (m:Merchant {merchantId: $merchantId})
     SET m.name = $name, m.domain = $domain, m.region = 'US',
         m.dataClassification = 'illustrative', m.catalogContext = 'illustrative'`,
    {
      merchantId: "merch-techmart-demo",
      name: "TechMart Demo",
      domain: "techmart.example.test",
    }
  );

  const offers = [
    {
      offerId: "offer-mco-techmart",
      productId: "prod-mattercam-outdoor",
      sellerSku: "TM-MCO-410",
      observationId: "obs-mco-techmart",
      amountMinor: 14900,
    },
    {
      offerId: "offer-mb-techmart",
      productId: "prod-matter-bridge",
      sellerSku: "TM-MVB-02",
      observationId: "obs-mb-techmart",
      amountMinor: 4900,
    },
    {
      offerId: "offer-pa-homedirect",
      productId: "prod-power-adapter",
      sellerSku: "HD-VPA-12V",
      observationId: "obs-pa-homedirect",
      amountMinor: 1500,
    },
    {
      offerId: "offer-wm-homedirect",
      productId: "prod-weatherproof-mount",
      sellerSku: "HD-VWM-01",
      observationId: "obs-wm-homedirect",
      amountMinor: 1900,
    },
    {
      offerId: "offer-ccl-homedirect",
      productId: "prod-cloudcam-lite",
      sellerSku: "HD-CCL-100",
      observationId: "obs-ccl-homedirect",
      amountMinor: 7900,
    },
  ];

  for (const o of offers) {
    await exec.execute(
      `MATCH (p:Product {productId: $productId}),
             (m:Merchant {merchantId: 'merch-techmart-demo'}),
             (s:Source {sourceId: $sourceId})
       MERGE (off:Offer {offerId: $offerId})
       SET off.sellerSku = $sellerSku,
           off.productUrl = 'https://techmart.example.test/p/' + $sellerSku,
           off.region = 'US',
           off.availability = 'in_stock',
           off.condition = 'new',
           off.dataClassification = 'illustrative',
           off.catalogContext = 'illustrative'
       MERGE (po:PriceObservation {observationId: $observationId})
       SET po.amountMinor = $amountMinor,
           po.currency = 'USD',
           po.priceType = 'one_time',
           po.billingIntervalMonths = null,
           po.observedAt = $observedAt,
           po.validUntil = null,
           po.region = 'US',
           po.taxIncluded = false,
           po.dataClassification = 'illustrative',
           po.catalogContext = 'illustrative'
       MERGE (p)-[:HAS_OFFER]->(off)
       MERGE (off)-[:SOLD_BY]->(m)
       MERGE (off)-[:HAS_PRICE_OBSERVATION]->(po)
       MERGE (po)-[:SUPPORTED_BY]->(s)`,
      {
        ...o,
        sourceId: SOURCE_ID,
        observedAt: ANALYSIS_AS_OF,
      }
    );
  }

  // 4. Dependencies: MatterCam Outdoor -> Matter Bridge -> Power Adapter (mandatory)
  //    and MatterCam Outdoor -> Weatherproof Mount (optional)
  const deps = [
    {
      sourceProductId: "prod-mattercam-outdoor",
      targetId: "prod-matter-bridge",
      relType: "REQUIRES",
      dependencyId: "dep-mco-matter-bridge",
      assertionId: "assert-dep-mco-matter-bridge",
      dependencyType: "required",
      mandatory: true,
      conditionCode: "always",
      quantity: 1,
      costSharingPolicy: "shared_across_consumers",
    },
    {
      sourceProductId: "prod-matter-bridge",
      targetId: "prod-power-adapter",
      relType: "REQUIRES",
      dependencyId: "dep-mb-power-adapter",
      assertionId: "assert-dep-mb-power-adapter",
      dependencyType: "required",
      mandatory: true,
      conditionCode: "always",
      quantity: 1,
      costSharingPolicy: "shared_across_consumers",
    },
    {
      sourceProductId: "prod-mattercam-outdoor",
      targetId: "prod-weatherproof-mount",
      relType: "OPTIONAL_ADDON",
      dependencyId: "dep-mco-weatherproof-mount",
      assertionId: "assert-dep-mco-weatherproof-mount",
      dependencyType: "optional",
      mandatory: false,
      conditionCode: "optional",
      quantity: 1,
      costSharingPolicy: "dedicated",
    },
  ];

  for (const d of deps) {
    await exec.execute(
      `MATCH (srcProd:Product {productId: $sourceProductId}),
             (target:Product {productId: $targetId}),
             (evidence:Source {sourceId: $sourceId})
       MERGE (da:DependencyAssertion {assertionId: $assertionId})
       SET da.dependencyId = $dependencyId,
           da.dependencyType = $dependencyType,
           da.verificationStatus = 'illustrative',
           da.mandatory = $mandatory,
           da.conditionCode = $conditionCode,
           da.quantity = $quantity,
           da.costSharingPolicy = $costSharingPolicy,
           da.scope = 'hardware',
           da.region = 'US',
           da.validFrom = $recordedAt,
           da.validUntil = null,
           da.recordedAt = $recordedAt,
           da.notes = 'W0 fixture dependency',
           da.catalogContext = 'illustrative'
       MERGE (srcProd)-[:HAS_DEPENDENCY_ASSERTION]->(da)
       MERGE (da)-[:ABOUT_TARGET]->(target)
       MERGE (da)-[:SUPPORTED_BY]->(evidence)
       MERGE (srcProd)-[edge:${d.relType} {dependencyId: $dependencyId}]->(target)
       SET edge.assertionId = $assertionId,
           edge.mandatory = $mandatory,
           edge.conditionCode = $conditionCode,
           edge.quantity = $quantity,
           edge.costSharingPolicy = $costSharingPolicy,
           edge.verificationStatus = 'illustrative',
           edge.region = 'US',
           edge.catalogContext = 'illustrative'`,
      {
        ...d,
        sourceId: SOURCE_ID,
        recordedAt: ANALYSIS_AS_OF,
      }
    );
  }

  // 5. Protocol, Ecosystem, CompatibilityAssertion, Requirement, RequirementAssertion, FeatureAssertion, UserSetup
  await exec.execute(
    `MATCH (p:Product {productId: 'prod-mattercam-outdoor'}),
           (s:Source {sourceId: $sourceId})
     MERGE (proto:Protocol {protocolId: 'proto-matter'})
     SET proto.name = 'Matter', proto.version = '1.3', proto.frequencyBand = '2.4 GHz',
         proto.dataClassification = 'illustrative', proto.catalogContext = 'illustrative'
     MERGE (eco:Ecosystem {ecosystemId: 'eco-apple-home'})
     SET eco.name = 'Apple Home', eco.vendor = 'Apple', eco.version = 'iOS 17+',
         eco.dataClassification = 'illustrative', eco.catalogContext = 'illustrative'
     MERGE (req:Requirement {requirementId: 'req-wifi-24'})
     SET req.kind = 'network', req.key = 'wifi_band', req.operator = 'equals',
         req.value = '2.4GHz', req.unit = null, req.region = 'US',
         req.dataClassification = 'illustrative', req.catalogContext = 'illustrative'
     MERGE (p)-[:SUPPORTS]->(proto)
     MERGE (p)-[:HAS_REQUIREMENT {conditionCode: 'always'}]->(req)
     MERGE (ra:RequirementAssertion {assertionId: 'assert-req-mco-wifi'})
     SET ra.verificationStatus = 'illustrative', ra.mandatory = true,
         ra.conditionCode = 'always', ra.scope = 'network', ra.region = 'US',
         ra.validFrom = $recordedAt, ra.validUntil = null, ra.recordedAt = $recordedAt,
         ra.dataClassification = 'illustrative', ra.notes = 'Requires 2.4GHz Wi-Fi',
         ra.lifecycleScope = 'operating', ra.catalogContext = 'illustrative'
     MERGE (p)-[:HAS_REQUIREMENT_ASSERTION]->(ra)
     MERGE (ra)-[:ABOUT_TARGET]->(req)
     MERGE (ra)-[:SUPPORTED_BY]->(s)
     MERGE (ca:CompatibilityAssertion {assertionId: 'assert-compat-mco-apple'})
     SET ca.status = 'compatible', ca.verificationStatus = 'illustrative',
         ca.scope = 'ecosystem', ca.region = 'US', ca.firmwareRange = '>=1.0.0',
         ca.validFrom = $recordedAt, ca.validUntil = null, ca.recordedAt = $recordedAt,
         ca.dataClassification = 'illustrative', ca.notes = 'Compatible via Matter Bridge',
         ca.catalogContext = 'illustrative'
     MERGE (p)-[:HAS_COMPATIBILITY_ASSERTION]->(ca)
     MERGE (ca)-[:ABOUT_TARGET]->(eco)
     MERGE (ca)-[:SUPPORTED_BY]->(s)
     MERGE (fa:FeatureAssertion {assertionId: 'assert-feat-mco-events'})
     SET fa.featureCode = 'recorded_event_history', fa.supportStatus = 'supported',
         fa.fulfillmentMode = 'cloud_or_hub', fa.verificationStatus = 'illustrative',
         fa.targetKind = 'Ecosystem', fa.targetId = 'eco-apple-home',
         fa.scope = 'storage', fa.region = 'US', fa.recordedAt = $recordedAt,
         fa.dataClassification = 'illustrative', fa.notes = 'Supports recorded events',
         fa.catalogContext = 'illustrative'
     MERGE (p)-[:HAS_FEATURE_ASSERTION]->(fa)
     MERGE (fa)-[:SUPPORTED_BY]->(s)
     MERGE (u:UserSetup {setupId: 'setup-w0-matter-home'})
     SET u.name = 'W0 Matter Home Setup', u.region = 'US', u.currency = 'USD',
         u.inventoryComplete = true, u.explicitlyAbsentProductIds = [],
         u.configuredProductIds = ['prod-matter-bridge'],
         u.createdAt = $recordedAt, u.updatedAt = $recordedAt, u.catalogContext = 'illustrative'
     MERGE (u)-[:OWNS {quantity: 1, verifiedAt: $recordedAt, catalogContext: 'illustrative'}]->(p)
     MERGE (u)-[:USES_ECOSYSTEM {catalogContext: 'illustrative'}]->(eco)
     MERGE (u)-[:HAS_PROTOCOL {catalogContext: 'illustrative'}]->(proto)
     MERGE (u)-[:HAS_CAPABILITY {catalogContext: 'illustrative'}]->(req)`,
    {
      sourceId: SOURCE_ID,
      recordedAt: ANALYSIS_AS_OF,
    }
  );
}
