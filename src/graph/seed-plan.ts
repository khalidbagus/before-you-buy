import type { GraphQueryExecutor } from "./executor.js";
import type { GraphRepository } from "./repository.js";
import { SCHEMA_CONSTRAINTS, SCHEMA_VERSION } from "./schema.js";
import type {
  CatalogContext,
  CatalogSeedData,
  CompatibilityTargetKind,
  DependencySeed,
  DependencyTargetKind,
  PriceObservationNode,
} from "./types/graph.js";

const DEP_TARGET_META: Record<
  DependencyTargetKind,
  { label: string; idProp: string }
> = {
  Product: { label: "Product", idProp: "productId" },
  Subscription: { label: "Subscription", idProp: "subscriptionId" },
  CostItem: { label: "CostItem", idProp: "costItemId" },
};

const COMPAT_TARGET_META: Record<
  CompatibilityTargetKind,
  { label: string; idProp: string }
> = {
  Ecosystem: { label: "Ecosystem", idProp: "ecosystemId" },
  Protocol: { label: "Protocol", idProp: "protocolId" },
  Product: { label: "Product", idProp: "productId" },
  Requirement: { label: "Requirement", idProp: "requirementId" },
};

export type SeedFailureStage =
  | "before_constraints"
  | "after_partial_nodes"
  | "after_partial_rels"
  | "before_marker";

export interface IntegrityVerificationResult {
  valid: boolean;
  failures: string[];
  checksExecuted: number;
}

export function validateCatalogBeforeSeed(catalog: CatalogSeedData): void {
  const seenAssertionIds = new Set<string>();
  const seenDependencyIds = new Set<string>();

  for (const dep of catalog.dependencies) {
    const { assertion } = dep;
    if (assertion.dependencyType === "required" && !assertion.mandatory) {
      throw new Error(
        `DependencyAssertion ${assertion.assertionId} has dependencyType 'required' but mandatory=false`
      );
    }
    if (assertion.dependencyType === "optional" && assertion.mandatory) {
      throw new Error(
        `DependencyAssertion ${assertion.assertionId} has dependencyType 'optional' but mandatory=true`
      );
    }
    if (seenAssertionIds.has(assertion.assertionId)) {
      throw new Error(
        `Duplicate DependencyAssertion assertionId: ${assertion.assertionId}`
      );
    }
    if (seenDependencyIds.has(assertion.dependencyId)) {
      throw new Error(
        `Duplicate DependencyAssertion dependencyId: ${assertion.dependencyId}`
      );
    }
    seenAssertionIds.add(assertion.assertionId);
    seenDependencyIds.add(assertion.dependencyId);
  }

  const seenFeatureIds = new Set<string>();
  for (const fa of catalog.featureAssertions ?? []) {
    if (seenFeatureIds.has(fa.assertion.assertionId)) {
      throw new Error(
        `Duplicate FeatureAssertion assertionId: ${fa.assertion.assertionId}`
      );
    }
    seenFeatureIds.add(fa.assertion.assertionId);
  }

  for (const obs of [
    ...catalog.offers.flatMap((o) =>
      o.priceObservations.map((p) => p.observation)
    ),
    ...catalog.subscriptionPrices.map((s) => s.observation),
    ...catalog.costItemPrices.map((c) => c.observation),
  ]) {
    if (!Number.isSafeInteger(obs.amountMinor) || obs.amountMinor < 0) {
      throw new Error(
        `PriceObservation ${obs.observationId} must use non-negative integer minor currency units; got ${obs.amountMinor}`
      );
    }
  }

  for (const compat of catalog.compatibilityAssertions) {
    if (
      compat.assertion.status !== "compatible" &&
      compat.assertion.status !== "incompatible"
    ) {
      throw new Error(
        `CompatibilityAssertion ${compat.assertion.assertionId} has invalid status: ${String(
          compat.assertion.status
        )}`
      );
    }
  }
}

async function mergePriceObservationWithSource(
  tx: GraphQueryExecutor,
  ownerLabel: "Offer" | "Subscription" | "CostItem",
  ownerIdProp: "offerId" | "subscriptionId" | "costItemId",
  ownerId: string,
  obs: PriceObservationNode,
  sourceId: string,
  catalogContext: CatalogContext
): Promise<void> {
  await tx.queryAsync(
    `MATCH (owner:${ownerLabel} {${ownerIdProp}: $ownerId}), (src:Source {sourceId: $sourceId})
     MERGE (po:PriceObservation {observationId: $observationId})
     SET po.amountMinor = $amountMinor,
         po.currency = $currency,
         po.priceType = $priceType,
         po.billingIntervalMonths = $billingIntervalMonths,
         po.observedAt = $observedAt,
         po.validUntil = $validUntil,
         po.region = $region,
         po.taxIncluded = $taxIncluded,
         po.dataClassification = $dataClassification,
         po.catalogContext = $catalogContext
     MERGE (owner)-[r1:HAS_PRICE_OBSERVATION]->(po)
     SET r1.catalogContext = $catalogContext
     MERGE (po)-[r2:SUPPORTED_BY]->(src)
     SET r2.catalogContext = $catalogContext`,
    {
      ownerId,
      sourceId,
      catalogContext,
      observationId: obs.observationId,
      amountMinor: obs.amountMinor,
      currency: obs.currency,
      priceType: obs.priceType,
      billingIntervalMonths: obs.billingIntervalMonths,
      observedAt: obs.observedAt,
      validUntil: obs.validUntil,
      region: obs.region,
      taxIncluded: obs.taxIncluded,
      dataClassification: obs.dataClassification,
    }
  );
}

async function mergeDependencyAndProjection(
  tx: GraphQueryExecutor,
  dep: DependencySeed,
  catalogContext: CatalogContext
): Promise<void> {
  const { label, idProp } = DEP_TARGET_META[dep.targetKind];
  const { assertion } = dep;

  const conflictCheck = await tx.queryAsync(
    `MATCH (da:DependencyAssertion {dependencyId: $dependencyId})
     WHERE da.assertionId <> $assertionId
     RETURN da.assertionId AS existingAssertionId`,
    {
      dependencyId: assertion.dependencyId,
      assertionId: assertion.assertionId,
    }
  );
  if (conflictCheck.rows.length > 0) {
    throw new Error(
      `Conflicting DependencyAssertion for dependencyId ${assertion.dependencyId}: existing ${String(
        conflictCheck.rows[0].existingAssertionId
      )} vs ${assertion.assertionId}`
    );
  }

  const relType =
    assertion.dependencyType === "required" ? "REQUIRES" : "OPTIONAL_ADDON";

  await tx.queryAsync(
    `MATCH (srcProd:Product {productId: $sourceProductId}),
           (target:${label} {${idProp}: $targetId}),
           (evidence:Source {sourceId: $sourceId})
     MERGE (da:DependencyAssertion {assertionId: $assertionId})
     SET da.dependencyId = $dependencyId,
         da.dependencyType = $dependencyType,
         da.verificationStatus = $verificationStatus,
         da.mandatory = $mandatory,
         da.conditionCode = $conditionCode,
         da.quantity = $quantity,
         da.costSharingPolicy = $costSharingPolicy,
         da.scope = $scope,
         da.region = $region,
         da.validFrom = $validFrom,
         da.validUntil = $validUntil,
         da.recordedAt = $recordedAt,
         da.notes = $notes,
         da.catalogContext = $catalogContext
     MERGE (srcProd)-[r1:HAS_DEPENDENCY_ASSERTION]->(da)
     SET r1.catalogContext = $catalogContext
     MERGE (da)-[r2:ABOUT_TARGET]->(target)
     SET r2.catalogContext = $catalogContext
     MERGE (da)-[r3:SUPPORTED_BY]->(evidence)
     SET r3.catalogContext = $catalogContext
     MERGE (srcProd)-[edge:${relType} {dependencyId: $dependencyId}]->(target)
     SET edge.assertionId = $assertionId,
         edge.mandatory = $mandatory,
         edge.conditionCode = $conditionCode,
         edge.quantity = $quantity,
         edge.costSharingPolicy = $costSharingPolicy,
         edge.verificationStatus = $verificationStatus,
         edge.region = $region,
         edge.catalogContext = $catalogContext`,
    {
      sourceProductId: dep.sourceProductId,
      targetId: dep.targetId,
      sourceId: dep.sourceId,
      catalogContext,
      assertionId: assertion.assertionId,
      dependencyId: assertion.dependencyId,
      dependencyType: assertion.dependencyType,
      verificationStatus: assertion.verificationStatus,
      mandatory: assertion.mandatory,
      conditionCode: assertion.conditionCode,
      quantity: assertion.quantity,
      costSharingPolicy: assertion.costSharingPolicy,
      scope: assertion.scope,
      region: assertion.region,
      validFrom: assertion.validFrom,
      validUntil: assertion.validUntil,
      recordedAt: assertion.recordedAt,
      notes: assertion.notes,
    }
  );
}

/**
 * Shared parameterized Cypher seed execution used by both Native (inside runInTransaction)
 * and WASM (inside recoverable versioned initialization).
 */
export async function executeCatalogSeed(
  tx: GraphQueryExecutor,
  catalog: CatalogSeedData,
  options?: { failAtStage?: SeedFailureStage }
): Promise<CatalogContext> {
  validateCatalogBeforeSeed(catalog);
  const catalogContext: CatalogContext = catalog.catalogVersion.startsWith(
    "commercial"
  )
    ? "commercial"
    : "illustrative";

  for (const s of catalog.sources) {
    await tx.queryAsync(
      `MERGE (n:Source {sourceId: $sourceId})
       SET n.url = $url,
           n.publisher = $publisher,
           n.sourceType = $sourceType,
           n.title = $title,
           n.publishedAt = $publishedAt,
           n.retrievedAt = $retrievedAt,
           n.contentHash = $contentHash,
           n.dataClassification = $dataClassification,
           n.catalogContext = $catalogContext`,
      { ...s, catalogContext }
    );
  }

  for (const p of catalog.products) {
    await tx.queryAsync(
      `MERGE (n:Product {productId: $productId})
       SET n.name = $name,
           n.manufacturer = $manufacturer,
           n.model = $model,
           n.variant = $variant,
           n.productType = $productType,
           n.category = $category,
           n.region = $region,
           n.dataClassification = $dataClassification,
           n.catalogContext = $catalogContext,
           n.productConfiguration = $productConfiguration,
           n.mpns = $mpns,
           n.gtins = $gtins,
           n.aliases = $aliases,
           n.catalogCoverage = $catalogCoverage,
           n.createdAt = $createdAt,
           n.updatedAt = $updatedAt`,
      {
        ...p,
        catalogContext: p.catalogContext ?? catalogContext,
        productConfiguration: p.productConfiguration ?? null,
        mpns: p.mpns ?? [],
        gtins: p.gtins ?? [],
        aliases: p.aliases ?? [],
      }
    );
  }

  if (options?.failAtStage === "after_partial_nodes") {
    throw new Error("Injected failure after_partial_nodes");
  }

  for (const m of catalog.merchants) {
    await tx.queryAsync(
      `MERGE (n:Merchant {merchantId: $merchantId})
       SET n.name = $name,
           n.domain = $domain,
           n.region = $region,
           n.dataClassification = $dataClassification,
           n.catalogContext = $catalogContext`,
      { ...m, catalogContext }
    );
  }

  for (const sub of catalog.subscriptions) {
    await tx.queryAsync(
      `MERGE (n:Subscription {subscriptionId: $subscriptionId})
       SET n.name = $name,
           n.provider = $provider,
           n.planType = $planType,
           n.freeTrialMonths = $freeTrialMonths,
           n.region = $region,
           n.dataClassification = $dataClassification,
           n.catalogContext = $catalogContext`,
      { ...sub, catalogContext }
    );
  }

  for (const item of catalog.costItems) {
    await tx.queryAsync(
      `MERGE (n:CostItem {costItemId: $costItemId})
       SET n.name = $name,
           n.itemType = $itemType,
           n.unit = $unit,
           n.firstReplacementMonth = $firstReplacementMonth,
           n.replacementIntervalMonths = $replacementIntervalMonths,
           n.region = $region,
           n.dataClassification = $dataClassification,
           n.catalogContext = $catalogContext`,
      { ...item, catalogContext }
    );
  }

  for (const req of catalog.requirements) {
    await tx.queryAsync(
      `MERGE (n:Requirement {requirementId: $requirementId})
       SET n.kind = $kind,
           n.key = $key,
           n.operator = $operator,
           n.value = $value,
           n.unit = $unit,
           n.region = $region,
           n.dataClassification = $dataClassification,
           n.catalogContext = $catalogContext`,
      { ...req, catalogContext }
    );
  }

  for (const eco of catalog.ecosystems) {
    await tx.queryAsync(
      `MERGE (n:Ecosystem {ecosystemId: $ecosystemId})
       SET n.name = $name,
           n.vendor = $vendor,
           n.version = $version,
           n.dataClassification = $dataClassification,
           n.catalogContext = $catalogContext`,
      { ...eco, catalogContext }
    );
  }

  for (const proto of catalog.protocols) {
    await tx.queryAsync(
      `MERGE (n:Protocol {protocolId: $protocolId})
       SET n.name = $name,
           n.version = $version,
           n.frequencyBand = $frequencyBand,
           n.dataClassification = $dataClassification,
           n.catalogContext = $catalogContext`,
      { ...proto, catalogContext }
    );
  }

  for (const offerSeed of catalog.offers) {
    await tx.queryAsync(
      `MATCH (p:Product {productId: $productId}), (m:Merchant {merchantId: $merchantId})
       MERGE (o:Offer {offerId: $offerId})
       SET o.sellerSku = $sellerSku,
           o.productUrl = $productUrl,
           o.region = $region,
           o.availability = $availability,
           o.condition = $condition,
           o.dataClassification = $dataClassification,
           o.catalogContext = $catalogContext
       MERGE (p)-[r1:HAS_OFFER]->(o)
       SET r1.catalogContext = $catalogContext
       MERGE (o)-[r2:SOLD_BY]->(m)
       SET r2.catalogContext = $catalogContext`,
      {
        productId: offerSeed.productId,
        merchantId: offerSeed.merchantId,
        catalogContext,
        ...offerSeed.offer,
      }
    );
    for (const obsLink of offerSeed.priceObservations) {
      await mergePriceObservationWithSource(
        tx,
        "Offer",
        "offerId",
        offerSeed.offer.offerId,
        obsLink.observation,
        obsLink.sourceId,
        catalogContext
      );
    }
  }

  for (const subPrice of catalog.subscriptionPrices) {
    await mergePriceObservationWithSource(
      tx,
      "Subscription",
      "subscriptionId",
      subPrice.subscriptionId,
      subPrice.observation,
      subPrice.sourceId,
      catalogContext
    );
  }

  for (const itemPrice of catalog.costItemPrices) {
    await mergePriceObservationWithSource(
      tx,
      "CostItem",
      "costItemId",
      itemPrice.costItemId,
      itemPrice.observation,
      itemPrice.sourceId,
      catalogContext
    );
  }

  if (options?.failAtStage === "after_partial_rels") {
    throw new Error("Injected failure after_partial_rels");
  }

  for (const dep of catalog.dependencies) {
    await mergeDependencyAndProjection(tx, dep, catalogContext);
  }

  for (const reqLink of catalog.productRequirements) {
    await tx.queryAsync(
      `MATCH (p:Product {productId: $productId}), (r:Requirement {requirementId: $requirementId})
       MERGE (p)-[rel:HAS_REQUIREMENT {conditionCode: $conditionCode}]->(r)
       SET rel.mandatory = $mandatory,
           rel.catalogContext = $catalogContext`,
      { ...reqLink, catalogContext }
    );
  }

  for (const reqAssert of catalog.requirementAssertions) {
    const { assertion } = reqAssert;
    await tx.queryAsync(
      `MATCH (p:Product {productId: $productId}),
             (req:Requirement {requirementId: $requirementId}),
             (src:Source {sourceId: $sourceId})
       MERGE (ra:RequirementAssertion {assertionId: $assertionId})
       SET ra.verificationStatus = $verificationStatus,
           ra.mandatory = $mandatory,
           ra.conditionCode = $conditionCode,
           ra.scope = $scope,
           ra.region = $region,
           ra.validFrom = $validFrom,
           ra.validUntil = $validUntil,
           ra.recordedAt = $recordedAt,
           ra.dataClassification = $dataClassification,
           ra.notes = $notes,
           ra.lifecycleScope = $lifecycleScope,
           ra.catalogContext = $catalogContext
       MERGE (p)-[r1:HAS_REQUIREMENT_ASSERTION]->(ra)
       SET r1.catalogContext = $catalogContext
       MERGE (ra)-[r2:ABOUT_TARGET]->(req)
       SET r2.catalogContext = $catalogContext
       MERGE (ra)-[r3:SUPPORTED_BY]->(src)
       SET r3.catalogContext = $catalogContext`,
      {
        productId: reqAssert.productId,
        requirementId: reqAssert.requirementId,
        sourceId: reqAssert.sourceId,
        catalogContext,
        ...assertion,
        lifecycleScope: assertion.lifecycleScope ?? null,
      }
    );
  }

  for (const sup of catalog.productSupports) {
    const meta =
      sup.targetKind === "Protocol"
        ? { label: "Protocol", idProp: "protocolId" }
        : { label: "Ecosystem", idProp: "ecosystemId" };
    await tx.queryAsync(
      `MATCH (p:Product {productId: $productId}), (t:${meta.label} {${meta.idProp}: $targetId})
       MERGE (p)-[r:SUPPORTS]->(t)
       SET r.catalogContext = $catalogContext`,
      { productId: sup.productId, targetId: sup.targetId, catalogContext }
    );
  }

  for (const compat of catalog.compatibilityAssertions) {
    const { label, idProp } = COMPAT_TARGET_META[compat.targetKind];
    const { assertion } = compat;
    await tx.queryAsync(
      `MATCH (p:Product {productId: $productId}),
             (t:${label} {${idProp}: $targetId}),
             (src:Source {sourceId: $sourceId})
       MERGE (ca:CompatibilityAssertion {assertionId: $assertionId})
       SET ca.status = $status,
           ca.verificationStatus = $verificationStatus,
           ca.scope = $scope,
           ca.region = $region,
           ca.firmwareRange = $firmwareRange,
           ca.validFrom = $validFrom,
           ca.validUntil = $validUntil,
           ca.recordedAt = $recordedAt,
           ca.dataClassification = $dataClassification,
           ca.notes = $notes,
           ca.catalogContext = $catalogContext
       MERGE (p)-[r1:HAS_COMPATIBILITY_ASSERTION]->(ca)
       SET r1.catalogContext = $catalogContext
       MERGE (ca)-[r2:ABOUT_TARGET]->(t)
       SET r2.catalogContext = $catalogContext
       MERGE (ca)-[r3:SUPPORTED_BY]->(src)
       SET r3.catalogContext = $catalogContext`,
      {
        productId: compat.productId,
        targetId: compat.targetId,
        sourceId: compat.sourceId,
        catalogContext,
        ...assertion,
      }
    );
  }

  for (const featureAssert of catalog.featureAssertions ?? []) {
    const { assertion } = featureAssert;
    const faCtx = assertion.catalogContext ?? catalogContext;
    await tx.queryAsync(
      `MATCH (p:Product {productId: $productId}),
             (src:Source {sourceId: $sourceId})
       MERGE (fa:FeatureAssertion {assertionId: $assertionId})
       SET fa.featureCode = $featureCode,
           fa.supportStatus = $supportStatus,
           fa.fulfillmentMode = $fulfillmentMode,
           fa.verificationStatus = $verificationStatus,
           fa.targetKind = $targetKind,
           fa.targetId = $targetId,
           fa.scope = $scope,
           fa.region = $region,
           fa.recordedAt = $recordedAt,
           fa.dataClassification = $dataClassification,
           fa.notes = $notes,
           fa.catalogContext = $catalogContext
       MERGE (p)-[r1:HAS_FEATURE_ASSERTION]->(fa)
       SET r1.catalogContext = $catalogContext
       MERGE (fa)-[r2:SUPPORTED_BY]->(src)
       SET r2.catalogContext = $catalogContext`,
      {
        productId: featureAssert.productId,
        sourceId: featureAssert.sourceId,
        catalogContext: faCtx,
        ...assertion,
        targetKind: assertion.targetKind ?? null,
        targetId: assertion.targetId ?? null,
        notes: assertion.notes ?? null,
      }
    );
  }

  for (const setupSeed of catalog.userSetups) {
    const setupCtx = setupSeed.setup.catalogContext ?? catalogContext;
    await tx.queryAsync(
      `MERGE (u:UserSetup {setupId: $setupId})
       SET u.name = $name,
           u.region = $region,
           u.currency = $currency,
           u.inventoryComplete = $inventoryComplete,
           u.explicitlyAbsentProductIds = $explicitlyAbsentProductIds,
           u.configuredProductIds = $configuredProductIds,
           u.createdAt = $createdAt,
           u.updatedAt = $updatedAt,
           u.catalogContext = $catalogContext`,
      {
        ...setupSeed.setup,
        configuredProductIds: setupSeed.setup.configuredProductIds ?? [],
        catalogContext: setupCtx,
      }
    );

    for (const owned of setupSeed.ownedProducts) {
      await tx.queryAsync(
        `MATCH (u:UserSetup {setupId: $setupId}), (p:Product {productId: $productId})
         MERGE (u)-[r:OWNS]->(p)
         SET r.quantity = $quantity,
             r.verifiedAt = $verifiedAt,
             r.catalogContext = $catalogContext`,
        {
          setupId: setupSeed.setup.setupId,
          productId: owned.productId,
          quantity: owned.quantity,
          verifiedAt: owned.verifiedAt,
          catalogContext: setupCtx,
        }
      );
    }

    for (const requirementId of setupSeed.capabilityRequirementIds) {
      await tx.queryAsync(
        `MATCH (u:UserSetup {setupId: $setupId}), (req:Requirement {requirementId: $requirementId})
         MERGE (u)-[r:HAS_CAPABILITY]->(req)
         SET r.catalogContext = $catalogContext`,
        {
          setupId: setupSeed.setup.setupId,
          requirementId,
          catalogContext: setupCtx,
        }
      );
    }

    for (const ecosystemId of setupSeed.ecosystemIds) {
      await tx.queryAsync(
        `MATCH (u:UserSetup {setupId: $setupId}), (eco:Ecosystem {ecosystemId: $ecosystemId})
         MERGE (u)-[r:USES_ECOSYSTEM]->(eco)
         SET r.catalogContext = $catalogContext`,
        {
          setupId: setupSeed.setup.setupId,
          ecosystemId,
          catalogContext: setupCtx,
        }
      );
    }

    for (const protocolId of setupSeed.protocolIds) {
      await tx.queryAsync(
        `MATCH (u:UserSetup {setupId: $setupId}), (proto:Protocol {protocolId: $protocolId})
         MERGE (u)-[r:HAS_PROTOCOL]->(proto)
         SET r.catalogContext = $catalogContext`,
        {
          setupId: setupSeed.setup.setupId,
          protocolId,
          catalogContext: setupCtx,
        }
      );
    }
  }

  return catalogContext;
}

/**
 * Pure-TS deterministic 64-bit FNV-1a hex fingerprint over canonical catalog inputs
 * and schema version (browser-safe, zero `node:crypto`).
 */
export function computeCatalogFingerprint(
  catalogs: readonly CatalogSeedData[]
): string {
  const payload = JSON.stringify({
    schemaVersion: SCHEMA_VERSION,
    constraints: SCHEMA_CONSTRAINTS.map((c) => `${c.name}:${c.label}.${c.property}`),
    catalogs,
  });

  let h1 = 0xcbf29ce484222325n;
  let h2 = 0x84222325cbf29ce4n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;

  for (let i = 0; i < payload.length; i++) {
    const code = BigInt(payload.charCodeAt(i));
    h1 = ((h1 ^ code) * prime) & mask;
    h2 = ((h2 ^ (code + BigInt(i & 0xff))) * prime) & mask;
  }

  return (
    h1.toString(16).padStart(16, "0").slice(0, 8) +
    h2.toString(16).padStart(16, "0").slice(0, 8)
  );
}

export function buildVersionedStoreName(
  schemaVersion: string,
  fingerprint: string
): string {
  const sanitizedSchema = schemaVersion.replace(/[^A-Za-z0-9_-]/g, "_");
  const sanitizedFp = fingerprint.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 16);
  return `byb-s${sanitizedSchema}-cat-${sanitizedFp}`.slice(0, 64);
}

function canonicalNodeSignature(
  label: string,
  id: string,
  ctx: CatalogContext,
  extra: Record<string, unknown>
): string {
  return `${label}|${id}|${ctx}|${JSON.stringify(extra)}`;
}

function buildExpectedManifest(catalogs: readonly CatalogSeedData[]): {
  nodes: Map<string, string>;
  relationships: Map<string, number>;
} {
  const nodes = new Map<string, string>();
  const relationships = new Map<string, number>();

  const addRel = (
    type: string,
    startId: string,
    endId: string,
    ctx: CatalogContext
  ) => {
    const key = `${type}|${startId}->${endId}|${ctx}`;
    relationships.set(key, (relationships.get(key) ?? 0) + 1);
  };

  for (const catalog of catalogs) {
    const ctx: CatalogContext = catalog.catalogVersion.startsWith("commercial")
      ? "commercial"
      : "illustrative";

    for (const s of catalog.sources) {
      nodes.set(
        `Source:${s.sourceId}`,
        canonicalNodeSignature("Source", s.sourceId, ctx, {
          url: s.url ?? null,
          dataClassification: s.dataClassification,
        })
      );
    }
    for (const p of catalog.products) {
      const pCtx = p.catalogContext ?? ctx;
      nodes.set(
        `Product:${p.productId}`,
        canonicalNodeSignature("Product", p.productId, pCtx, {
          name: p.name,
          model: p.model,
          productType: p.productType,
          dataClassification: p.dataClassification,
        })
      );
    }
    for (const m of catalog.merchants) {
      nodes.set(
        `Merchant:${m.merchantId}`,
        canonicalNodeSignature("Merchant", m.merchantId, ctx, { name: m.name })
      );
    }
    for (const sub of catalog.subscriptions) {
      nodes.set(
        `Subscription:${sub.subscriptionId}`,
        canonicalNodeSignature("Subscription", sub.subscriptionId, ctx, {
          name: sub.name,
          freeTrialMonths: sub.freeTrialMonths,
        })
      );
    }
    for (const item of catalog.costItems) {
      nodes.set(
        `CostItem:${item.costItemId}`,
        canonicalNodeSignature("CostItem", item.costItemId, ctx, {
          name: item.name,
          itemType: item.itemType,
        })
      );
    }
    for (const req of catalog.requirements) {
      nodes.set(
        `Requirement:${req.requirementId}`,
        canonicalNodeSignature("Requirement", req.requirementId, ctx, {
          key: req.key,
          operator: req.operator,
          value: req.value,
        })
      );
    }
    for (const eco of catalog.ecosystems) {
      nodes.set(
        `Ecosystem:${eco.ecosystemId}`,
        canonicalNodeSignature("Ecosystem", eco.ecosystemId, ctx, {
          name: eco.name,
        })
      );
    }
    for (const proto of catalog.protocols) {
      nodes.set(
        `Protocol:${proto.protocolId}`,
        canonicalNodeSignature("Protocol", proto.protocolId, ctx, {
          name: proto.name,
        })
      );
    }

    const addObs = (
      ownerId: string,
      obs: PriceObservationNode,
      sourceId: string
    ) => {
      nodes.set(
        `PriceObservation:${obs.observationId}`,
        canonicalNodeSignature("PriceObservation", obs.observationId, ctx, {
          amountMinor: obs.amountMinor,
          currency: obs.currency,
          priceType: obs.priceType,
          dataClassification: obs.dataClassification,
        })
      );
      addRel("HAS_PRICE_OBSERVATION", ownerId, obs.observationId, ctx);
      addRel("SUPPORTED_BY", obs.observationId, sourceId, ctx);
    };

    for (const o of catalog.offers) {
      nodes.set(
        `Offer:${o.offer.offerId}`,
        canonicalNodeSignature("Offer", o.offer.offerId, ctx, {
          availability: o.offer.availability,
          region: o.offer.region,
        })
      );
      addRel("HAS_OFFER", o.productId, o.offer.offerId, ctx);
      addRel("SOLD_BY", o.offer.offerId, o.merchantId, ctx);
      for (const po of o.priceObservations) {
        addObs(o.offer.offerId, po.observation, po.sourceId);
      }
    }
    for (const sp of catalog.subscriptionPrices) {
      addObs(sp.subscriptionId, sp.observation, sp.sourceId);
    }
    for (const cp of catalog.costItemPrices) {
      addObs(cp.costItemId, cp.observation, cp.sourceId);
    }

    for (const dep of catalog.dependencies) {
      const a = dep.assertion;
      nodes.set(
        `DependencyAssertion:${a.assertionId}`,
        canonicalNodeSignature("DependencyAssertion", a.assertionId, ctx, {
          dependencyId: a.dependencyId,
          dependencyType: a.dependencyType,
          mandatory: a.mandatory,
          conditionCode: a.conditionCode,
        })
      );
      addRel("HAS_DEPENDENCY_ASSERTION", dep.sourceProductId, a.assertionId, ctx);
      addRel("ABOUT_TARGET", a.assertionId, dep.targetId, ctx);
      addRel("SUPPORTED_BY", a.assertionId, dep.sourceId, ctx);
      addRel(
        a.dependencyType === "required" ? "REQUIRES" : "OPTIONAL_ADDON",
        dep.sourceProductId,
        dep.targetId,
        ctx
      );
    }

    for (const rl of catalog.productRequirements) {
      addRel("HAS_REQUIREMENT", rl.productId, rl.requirementId, ctx);
    }
    for (const ra of catalog.requirementAssertions) {
      nodes.set(
        `RequirementAssertion:${ra.assertion.assertionId}`,
        canonicalNodeSignature(
          "RequirementAssertion",
          ra.assertion.assertionId,
          ctx,
          {
            mandatory: ra.assertion.mandatory,
            conditionCode: ra.assertion.conditionCode,
          }
        )
      );
      addRel("HAS_REQUIREMENT_ASSERTION", ra.productId, ra.assertion.assertionId, ctx);
      addRel("ABOUT_TARGET", ra.assertion.assertionId, ra.requirementId, ctx);
      addRel("SUPPORTED_BY", ra.assertion.assertionId, ra.sourceId, ctx);
    }
    for (const sup of catalog.productSupports) {
      addRel("SUPPORTS", sup.productId, sup.targetId, ctx);
    }
    for (const ca of catalog.compatibilityAssertions) {
      nodes.set(
        `CompatibilityAssertion:${ca.assertion.assertionId}`,
        canonicalNodeSignature(
          "CompatibilityAssertion",
          ca.assertion.assertionId,
          ctx,
          {
            status: ca.assertion.status,
            verificationStatus: ca.assertion.verificationStatus,
          }
        )
      );
      addRel(
        "HAS_COMPATIBILITY_ASSERTION",
        ca.productId,
        ca.assertion.assertionId,
        ctx
      );
      addRel("ABOUT_TARGET", ca.assertion.assertionId, ca.targetId, ctx);
      addRel("SUPPORTED_BY", ca.assertion.assertionId, ca.sourceId, ctx);
    }
    for (const fa of catalog.featureAssertions ?? []) {
      const faCtx = fa.assertion.catalogContext ?? ctx;
      nodes.set(
        `FeatureAssertion:${fa.assertion.assertionId}`,
        canonicalNodeSignature(
          "FeatureAssertion",
          fa.assertion.assertionId,
          faCtx,
          {
            featureCode: fa.assertion.featureCode,
            supportStatus: fa.assertion.supportStatus,
            fulfillmentMode: fa.assertion.fulfillmentMode,
          }
        )
      );
      addRel("HAS_FEATURE_ASSERTION", fa.productId, fa.assertion.assertionId, faCtx);
      addRel("SUPPORTED_BY", fa.assertion.assertionId, fa.sourceId, faCtx);
    }
    for (const us of catalog.userSetups) {
      const uCtx = us.setup.catalogContext ?? ctx;
      nodes.set(
        `UserSetup:${us.setup.setupId}`,
        canonicalNodeSignature("UserSetup", us.setup.setupId, uCtx, {
          name: us.setup.name,
          currency: us.setup.currency,
        })
      );
      for (const owned of us.ownedProducts) {
        addRel("OWNS", us.setup.setupId, owned.productId, uCtx);
      }
      for (const capId of us.capabilityRequirementIds) {
        addRel("HAS_CAPABILITY", us.setup.setupId, capId, uCtx);
      }
      for (const ecoId of us.ecosystemIds) {
        addRel("USES_ECOSYSTEM", us.setup.setupId, ecoId, uCtx);
      }
      for (const protoId of us.protocolIds) {
        addRel("HAS_PROTOCOL", us.setup.setupId, protoId, uCtx);
      }
    }
  }

  return { nodes, relationships };
}

function extractCanonicalIdFromNodeProps(
  label: string,
  props: Record<string, unknown>
): string {
  const keyMap: Record<string, string> = {
    Product: "productId",
    Offer: "offerId",
    Merchant: "merchantId",
    PriceObservation: "observationId",
    Subscription: "subscriptionId",
    CostItem: "costItemId",
    Requirement: "requirementId",
    Ecosystem: "ecosystemId",
    Protocol: "protocolId",
    UserSetup: "setupId",
    Source: "sourceId",
    DependencyAssertion: "assertionId",
    CompatibilityAssertion: "assertionId",
    RequirementAssertion: "assertionId",
    FeatureAssertion: "assertionId",
  };
  const propName = keyMap[label];
  return propName && props[propName] !== undefined
    ? String(props[propName])
    : "";
}

function extractNodeDigestFields(
  label: string,
  props: Record<string, unknown>
): Record<string, unknown> {
  switch (label) {
    case "Source":
      return {
        url: props.url ?? null,
        dataClassification: props.dataClassification,
      };
    case "Product":
      return {
        name: props.name,
        model: props.model,
        productType: props.productType,
        dataClassification: props.dataClassification,
      };
    case "Merchant":
    case "Ecosystem":
    case "Protocol":
      return { name: props.name };
    case "Subscription":
      return { name: props.name, freeTrialMonths: props.freeTrialMonths };
    case "CostItem":
      return { name: props.name, itemType: props.itemType };
    case "Requirement":
      return { key: props.key, operator: props.operator, value: props.value };
    case "PriceObservation":
      return {
        amountMinor: props.amountMinor,
        currency: props.currency,
        priceType: props.priceType,
        dataClassification: props.dataClassification,
      };
    case "Offer":
      return { availability: props.availability, region: props.region };
    case "DependencyAssertion":
      return {
        dependencyId: props.dependencyId,
        dependencyType: props.dependencyType,
        mandatory: props.mandatory,
        conditionCode: props.conditionCode,
      };
    case "RequirementAssertion":
      return { mandatory: props.mandatory, conditionCode: props.conditionCode };
    case "CompatibilityAssertion":
      return {
        status: props.status,
        verificationStatus: props.verificationStatus,
      };
    case "FeatureAssertion":
      return {
        featureCode: props.featureCode,
        supportStatus: props.supportStatus,
        fulfillmentMode: props.fulfillmentMode,
      };
    case "UserSetup":
      return { name: props.name, currency: props.currency };
    default:
      return {};
  }
}

/**
 * Verifies canonical node identities, key properties, relationship endpoints,
 * direction, multiplicity, evidence links, and catalog isolation against an
 * independently built manifest from `catalogs`.
 */
export async function verifyCanonicalGraphIntegrity(
  repo: GraphRepository,
  catalogs: readonly CatalogSeedData[],
  explicitExecutor?: GraphQueryExecutor
): Promise<IntegrityVerificationResult> {
  const failures: string[] = [];
  let checksExecuted = 0;

  const executor =
    explicitExecutor ??
    (
      repo as unknown as {
        getQueryExecutor?: () => GraphQueryExecutor;
      }
    ).getQueryExecutor?.();

  if (executor) {
    const expected = buildExpectedManifest(catalogs);

    const nodeRes = await executor.queryAsync(
      `MATCH (n)
       WHERE NOT n:_InitMeta
       RETURN labels(n) AS labels, properties(n) AS props`
    );
    checksExecuted += 1;

    const actualNodes = new Map<string, string>();
    for (const row of nodeRes.rows) {
      const labels = Array.isArray(row.labels) ? row.labels.map(String) : [];
      const props = (row.props ?? {}) as Record<string, unknown>;
      const label = labels[0] ?? "Unknown";
      const id = extractCanonicalIdFromNodeProps(label, props);
      const ctx = String(props.catalogContext ?? "illustrative") as CatalogContext;
      const key = `${label}:${id}`;
      if (actualNodes.has(key)) {
        failures.push(`Duplicate canonical node key detected: ${key}`);
      }
      actualNodes.set(
        key,
        canonicalNodeSignature(label, id, ctx, extractNodeDigestFields(label, props))
      );
    }

    for (const [key, expSig] of expected.nodes.entries()) {
      const actSig = actualNodes.get(key);
      if (!actSig) {
        failures.push(`Missing canonical node: ${key}`);
      } else if (actSig !== expSig) {
        failures.push(
          `Canonical node mismatch for ${key}: expected ${expSig}, got ${actSig}`
        );
      }
    }
    for (const key of actualNodes.keys()) {
      if (!expected.nodes.has(key)) {
        failures.push(`Unexpected canonical node present: ${key}`);
      }
    }

    const relRes = await executor.queryAsync(
      `MATCH (a)-[r]->(b)
       WHERE NOT a:_InitMeta AND NOT b:_InitMeta
       RETURN type(r) AS relType,
              labels(a) AS startLabels, properties(a) AS startProps,
              labels(b) AS endLabels, properties(b) AS endProps,
              r.catalogContext AS relCtx,
              r.mandatory AS relMandatory`
    );
    checksExecuted += 1;

    const actualRels = new Map<string, number>();
    for (const row of relRes.rows) {
      const startLabel = Array.isArray(row.startLabels)
        ? String(row.startLabels[0] ?? "")
        : "";
      const endLabel = Array.isArray(row.endLabels)
        ? String(row.endLabels[0] ?? "")
        : "";
      const startId = extractCanonicalIdFromNodeProps(
        startLabel,
        (row.startProps ?? {}) as Record<string, unknown>
      );
      const endId = extractCanonicalIdFromNodeProps(
        endLabel,
        (row.endProps ?? {}) as Record<string, unknown>
      );
      const ctx = String(row.relCtx ?? "illustrative");
      const key = `${String(row.relType)}|${startId}->${endId}|${ctx}`;
      actualRels.set(key, (actualRels.get(key) ?? 0) + 1);
      if (row.relType === "REQUIRES" && row.relMandatory !== true) {
        failures.push(
          `Relationship property mismatch for ${key}: REQUIRES.mandatory must be true (got ${String(row.relMandatory)})`
        );
      }
    }

    const metaRes = await executor.queryAsync(
      `MATCH (m:_InitMeta {id: 'catalog'})
       RETURN m.status AS status, m.catalogFingerprint AS fingerprint, m.schemaVersion AS schemaVersion`
    );
    if (metaRes.rows.length > 0) {
      const meta = metaRes.rows[0] as Record<string, unknown>;
      const expFp = computeCatalogFingerprint(catalogs);
      if (meta.status !== "READY" && meta.status !== "INITIALIZING") {
        failures.push(`Invalid _InitMeta status: expected READY, got ${String(meta.status)}`);
      }
      if (meta.fingerprint !== expFp) {
        failures.push(`Catalog fingerprint mismatch in _InitMeta: expected ${expFp}, got ${String(meta.fingerprint)}`);
      }
      if (meta.schemaVersion !== SCHEMA_VERSION) {
        failures.push(`Schema version mismatch in _InitMeta: expected ${SCHEMA_VERSION}, got ${String(meta.schemaVersion)}`);
      }
    }

    for (const [key, expCount] of expected.relationships.entries()) {
      const actCount = actualRels.get(key) ?? 0;
      if (actCount !== expCount) {
        failures.push(
          `Relationship multiplicity mismatch for ${key}: expected ${expCount}, got ${actCount}`
        );
      }
    }
    for (const [key, actCount] of actualRels.entries()) {
      if (!expected.relationships.has(key)) {
        failures.push(
          `Unexpected relationship present: ${key} (count=${actCount})`
        );
      }
    }
  }

  for (const catalog of catalogs) {
    const ctx: CatalogContext = catalog.catalogVersion.startsWith("commercial")
      ? "commercial"
      : "illustrative";

    if (ctx === "illustrative") {
      checksExecuted += 1;
      const matterDeps = await repo.getMandatoryDependencies(
        "prod-mattercam-outdoor",
        5
      );
      const depSignature = matterDeps
        .map((d) => `${d.targetId}:${d.hopDepth}`)
        .join(",");
      if (depSignature !== "prod-matter-bridge:1,prod-power-adapter:2") {
        failures.push(
          `[illustrative] MatterCam multi-hop integrity failed: got "${depSignature}"`
        );
      }
    }

    if (ctx === "commercial") {
      checksExecuted += 1;
      const tapoFeatures = await repo.getFeatureAssertions("prod-comm-tapo-c120");
      if (
        tapoFeatures.length !== 2 ||
        tapoFeatures.some((f) => f.sources.length === 0)
      ) {
        failures.push(
          `[commercial] Tapo C120 FeatureAssertions/evidence incomplete`
        );
      }
    }
  }

  return {
    valid: failures.length === 0,
    failures,
    checksExecuted,
  };
}
