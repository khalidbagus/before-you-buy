/// <reference lib="webworker" />
import initWasm, { RelateDb, renderResult } from "@relate/relate-wasm";
import wasmUrl from "@relate/relate-wasm/relate_bg.wasm?url";
import { isWasmTrap } from "@relate/relate-wasm/trap.js";
import { COMMERCIAL_CATALOG } from "../../../data/catalog/commercial/commercial-catalog";
import { DEMO_CATALOG } from "../../../data/catalog/demo-catalog";
import { OwnershipAnalysisService } from "../../../src/application/ownership-analysis-service";
import { buildVersionedStoreName, computeCatalogFingerprint, type SeedFailureStage } from "../../../src/graph/seed-plan";
import { SCHEMA_VERSION } from "../../../src/graph/schema";
import { WasmDatabaseHandle } from "../../../src/graph/wasm/wasm-database-handle";
import { WasmGraphRepository } from "../../../src/graph/wasm/wasm-graph-repository";
import {
  decodeMandatoryDependencies,
  decodeRenderedGraph,
  decodeWasmDependencyPaths,
  parseWireEnvelope,
  type WasmRenderedRecording,
} from "./decoder";
import { seedW0FixtureGraph, W0_SCHEMA_CONSTRAINTS } from "./fixtures";
import type {
  BackingMode,
  DiagnosticError,
  DiagnosticOperation,
  DiagnosticRequest,
  DiagnosticResponse,
  ExecuteQueryPayload,
  InitializePayload,
  RecoveryPayload,
  SentinelPayload,
  WorkerStatus,
} from "./protocol";

let prodHandle: WasmDatabaseHandle | null = null;
let prodRepo: WasmGraphRepository | null = null;

async function handleInitProductionCatalog(payload: {
  mode: BackingMode;
  storeName?: string;
  allowMemoryFallback?: boolean;
  forceReseed?: boolean;
  failAtStage?: SeedFailureStage;
}) {
  if (prodHandle) {
    prodHandle.dispose();
    prodHandle = null;
    prodRepo = null;
  }

  const catalogs = [DEMO_CATALOG, COMMERCIAL_CATALOG];
  const fp = computeCatalogFingerprint(catalogs);
  const effectiveStoreName =
    payload.mode === "opfs"
      ? (payload.storeName ?? buildVersionedStoreName(SCHEMA_VERSION, fp))
      : undefined;

  const tOpen0 = performance.now();
  prodHandle = await WasmDatabaseHandle.open({
    mode: payload.mode,
    storeName: effectiveStoreName,
    allowMemoryFallback: payload.allowMemoryFallback,
    wasmInput: wasmUrl,
  });
  const openMs = Math.round((performance.now() - tOpen0) * 100) / 100;

  prodRepo = new WasmGraphRepository(prodHandle);
  const initResult = await prodRepo.initializeCatalogs(catalogs, {
    forceReseed: payload.forceReseed,
    failAtStage: payload.failAtStage,
  });

  return {
    backingMode: prodHandle.backingMode,
    requestedMode: prodHandle.requestedMode,
    fallbackUsed: prodHandle.fallbackUsed,
    fallbackReason: prodHandle.fallbackReason,
    storeName: prodHandle.storeName,
    openMs,
    ...initResult,
  };
}

function requireProdRepo(): WasmGraphRepository {
  if (!prodRepo) {
    throw new Error("Production WasmGraphRepository not initialized.");
  }
  return prodRepo;
}

async function handleRunFullRepositoryParity() {
  const repo = requireProdRepo();

  const [
    health,
    illustrativeStats,
    commercialStats,
    combinedStats,
    allProducts,
    illustrativeCameras,
    commercialProducts,
    offerSummaries,
    identityRecords,
    cloudCamProduct,
    missingProduct,
    offerOwner,
    missingOfferOwner,
    cloudCamOffers,
    matterMandatory,
    emptyMandatory,
    matterPaths,
    depAssertions,
    cloudCamOptional,
    cloudCamSubs,
    cloudBasicPrices,
    costItemPrices,
    matterReqs,
    reqsForProducts,
    reqAssertions,
    cloudCamCompat,
    compatForProducts,
    matterCaps,
    targetEcoExists,
    targetMissingExists,
    cloudCamEvidence,
    tapoFeatures,
    sharedDeps,
    userSetup,
    missingSetup,
    setupOptions,
    matterGraph,
    dupFeatureRejected,
  ] = await Promise.all([
    repo.checkHealth(),
    repo.getCatalogStats("illustrative"),
    repo.getCatalogStats("commercial"),
    repo.getCatalogStats(),
    repo.listProducts(),
    repo.listProducts({ productType: "camera", catalogContext: "illustrative" }),
    repo.listProducts({ catalogContext: "commercial" }),
    repo.listProductsWithOfferSummaries({ catalogContext: "illustrative" }),
    repo.listProductIdentityRecords(),
    repo.getProduct("prod-cloudcam-lite"),
    repo.getProduct("prod-does-not-exist"),
    repo.getOfferProductId("offer-ccl-homedirect"),
    repo.getOfferProductId("offer-does-not-exist"),
    repo.getOffers("prod-cloudcam-lite"),
    repo.getMandatoryDependencies("prod-mattercam-outdoor", 5),
    repo.getMandatoryDependencies("prod-localcam-pro", 5),
    repo.getDependencyPaths("prod-mattercam-outdoor", 5),
    repo.getDependencyAssertionsForProducts(["prod-mattercam-outdoor", "prod-matter-bridge"]),
    repo.getOptionalAddons("prod-cloudcam-lite"),
    repo.getSubscriptions("prod-cloudcam-lite"),
    repo.getSubscriptionPrices("sub-cloud-basic"),
    repo.getCostItemPrices("cost-battery-pack"),
    repo.getRequirements("prod-mattercam-outdoor"),
    repo.getRequirementsForProducts(["prod-mattercam-outdoor"]),
    repo.getRequirementAssertionsForProducts(["prod-mattercam-outdoor"]),
    repo.getCompatibilityAssertions("prod-cloudcam-lite"),
    repo.getCompatibilityAssertionsForProducts(["prod-cloudcam-lite", "prod-comm-tapo-c120"]),
    repo.getProductCapabilities("prod-mattercam-outdoor"),
    repo.integrationTargetExists("Ecosystem", "eco-apple-home"),
    repo.integrationTargetExists("Ecosystem", "eco-does-not-exist"),
    repo.getEvidenceForProduct("prod-cloudcam-lite"),
    repo.getFeatureAssertions("prod-comm-tapo-c120"),
    repo.getSharedDependencies("prod-cloudcam-lite", "prod-cloudcam-outdoor", 5),
    repo.getUserSetup("setup-owned-hub"),
    repo.getUserSetup("setup-does-not-exist"),
    repo.getSetupOptions({ catalogContext: "commercial" }),
    repo.getProductGraph("prod-mattercam-outdoor", 5, "all"),
    (async () => {
      try {
        await prodHandle!.queryAsync(
          `CREATE (fa:FeatureAssertion {assertionId: 'fa-comm-tapo-local', featureCode: 'dup'})`
        );
        return false;
      } catch {
        return true;
      }
    })(),
  ]);

  return {
    health,
    illustrativeStats,
    commercialStats,
    combinedStats,
    allProductsIds: allProducts.map((p) => p.productId),
    illustrativeCameraIds: illustrativeCameras.map((p) => p.productId),
    commercialProductIds: commercialProducts.map((p) => p.productId),
    offerSummaries: offerSummaries.map((s) => ({
      productId: s.product.productId,
      lowestOfferId: s.lowestOfferSummary?.offerId ?? null,
      amountMinor: s.lowestOfferSummary?.amountMinor ?? null,
    })),
    identityRecordsCount: identityRecords.length,
    cloudCamProduct: cloudCamProduct?.productId ?? null,
    missingProduct,
    offerOwner,
    missingOfferOwner,
    cloudCamOffers: cloudCamOffers.map((o) => ({
      offerId: o.offer.offerId,
      amountMinor: o.priceObservations[0]?.observation.amountMinor ?? null,
    })),
    matterMandatory: matterMandatory.map((m) => ({
      targetId: m.targetId,
      hopDepth: m.hopDepth,
    })),
    emptyMandatoryCount: emptyMandatory.length,
    matterPaths: matterPaths.map((p) => ({
      hopDepth: p.hopDepth,
      nodeIds: p.nodes.map((n) => n.id),
      hasCycle: p.hasCycle,
    })),
    depAssertionsCount: depAssertions.length,
    cloudCamOptionalIds: cloudCamOptional.map((o) => o.targetId),
    cloudCamSubsIds: cloudCamSubs.map((s) => s.subscription.subscriptionId),
    cloudBasicPriceMinor: cloudBasicPrices[0]?.observation.amountMinor ?? null,
    costItemPricesCount: costItemPrices.length,
    matterReqsIds: matterReqs.map((r) => r.requirement.requirementId),
    reqsForProductsCount: reqsForProducts.length,
    reqAssertionsCount: reqAssertions.length,
    cloudCamCompatIds: cloudCamCompat.map((c) => c.assertion.assertionId),
    compatForProductsCount: compatForProducts.length,
    matterCaps: {
      protocols: matterCaps.protocols.map((p) => p.protocolId),
      ecosystems: matterCaps.ecosystems.map((e) => e.ecosystemId),
    },
    targetEcoExists,
    targetMissingExists,
    cloudCamEvidenceCounts: {
      price: cloudCamEvidence.priceEvidence.length,
      dep: cloudCamEvidence.dependencyEvidence.length,
      compat: cloudCamEvidence.compatibilityEvidence.length,
    },
    tapoFeatures: tapoFeatures.map((f) => ({
      assertionId: f.assertion.assertionId,
      supportStatus: f.assertion.supportStatus,
      sourcesCount: f.sources.length,
    })),
    sharedDeps: sharedDeps.map((s) => ({
      targetId: s.targetId,
      leftHopDepth: s.leftHopDepth,
      rightHopDepth: s.rightHopDepth,
    })),
    userSetupOwnedIds: userSetup?.ownedProducts.map((o) => o.product.productId) ?? null,
    missingSetup,
    setupOptionsSummary: {
      ecosystems: setupOptions.ecosystems.length,
      protocols: setupOptions.protocols.length,
      seededSetups: setupOptions.seededSetups.length,
    },
    matterGraphSummary: {
      nodeCount: matterGraph.nodes.length,
      relCount: matterGraph.relationships.length,
    },
    dupFeatureRejected,
  };
}

async function handleRunFinancialSmokeTests() {
  const repo = requireProdRepo();
  const ownership = new OwnershipAnalysisService(repo);
  const asOf = "2026-12-06T00:00:00Z";

  const [
    ccl12,
    ccl36,
    ccl60,
    cclOwned12,
    cclOwned36,
    cclOwned60,
    lcp12,
    lcp36,
    lcp60,
    mco36,
  ] = await Promise.all([
    ownership.analyze({
      productId: "prod-cloudcam-lite",
      horizonMonths: 12,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    }),
    ownership.analyze({
      productId: "prod-cloudcam-lite",
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    }),
    ownership.analyze({
      productId: "prod-cloudcam-lite",
      horizonMonths: 60,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    }),
    ownership.analyze({
      productId: "prod-cloudcam-lite",
      setupId: "setup-demo-home",
      horizonMonths: 12,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    }),
    ownership.analyze({
      productId: "prod-cloudcam-lite",
      setupId: "setup-demo-home",
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    }),
    ownership.analyze({
      productId: "prod-cloudcam-lite",
      setupId: "setup-demo-home",
      horizonMonths: 60,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    }),
    ownership.analyze({
      productId: "prod-localcam-pro",
      horizonMonths: 12,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    }),
    ownership.analyze({
      productId: "prod-localcam-pro",
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    }),
    ownership.analyze({
      productId: "prod-localcam-pro",
      horizonMonths: 60,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    }),
    ownership.analyze({
      productId: "prod-mattercam-outdoor",
      horizonMonths: 36,
      currency: "USD",
      asOf,
      analysisMode: "illustrative",
    }),
  ]);

  return {
    cloudCamLite: {
      m12: ccl12.baseline.totalMinor,
      m36: ccl36.baseline.totalMinor,
      m60: ccl60.baseline.totalMinor,
    },
    cloudCamLiteOwnedHub: {
      m12: cclOwned12.incremental.totalMinor,
      m36: cclOwned36.incremental.totalMinor,
      m60: cclOwned60.incremental.totalMinor,
    },
    localCamPro: {
      m12: lcp12.baseline.totalMinor,
      m36: lcp36.baseline.totalMinor,
      m60: lcp60.baseline.totalMinor,
    },
    matterCamOutdoor: {
      m36: mco36.baseline.totalMinor,
      dependencyDepths: mco36.applicableDependencyPaths.map((p) => ({
        targetId: p.nodeIds[p.nodeIds.length - 1],
        hopDepth: p.hopDepth,
      })),
    },
  };
}

async function handleRunW1RecoverySuite(baseName: string) {
  const catalogs = [DEMO_CATALOG, COMMERCIAL_CATALOG];
  const stages: SeedFailureStage[] = [
    "before_constraints",
    "after_partial_nodes",
    "after_partial_rels",
    "before_marker",
  ];
  const stageResults: Array<{
    stage: SeedFailureStage;
    threwAsExpected: boolean;
    readyBlockedConsumer: boolean;
    recoveredWithoutDupes: boolean;
    reopenNoReseed: boolean;
  }> = [];

  for (const stage of stages) {
    const storeName = `${baseName}_${stage}`.slice(0, 64);
    const h1 = await WasmDatabaseHandle.open({
      mode: "opfs",
      storeName,
      wasmInput: wasmUrl,
    });
    const r1 = new WasmGraphRepository(h1);
    let threwAsExpected = false;
    try {
      await r1.initializeCatalogs(catalogs, { failAtStage: stage });
    } catch {
      threwAsExpected = true;
    }

    let readyBlockedConsumer = false;
    try {
      await r1.listProducts();
    } catch {
      readyBlockedConsumer = true;
    }
    h1.dispose();

    // Reopen and recover
    const h2 = await WasmDatabaseHandle.open({
      mode: "opfs",
      storeName,
      wasmInput: wasmUrl,
    });
    const r2 = new WasmGraphRepository(h2);
    const recRes = await r2.initializeCatalogs(catalogs);
    const recoveredWithoutDupes =
      recRes.recoveredFromIncomplete &&
      recRes.integrity.valid &&
      recRes.combinedStats.totalNodes === 174 &&
      recRes.combinedStats.totalRelationships === 337;
    h2.dispose();

    // Reopen valid store -> should NOT reseed
    const h3 = await WasmDatabaseHandle.open({
      mode: "opfs",
      storeName,
      wasmInput: wasmUrl,
    });
    const r3 = new WasmGraphRepository(h3);
    const reopenRes = await r3.initializeCatalogs(catalogs);
    const reopenNoReseed =
      !reopenRes.reseeded &&
      !reopenRes.recoveredFromIncomplete &&
      reopenRes.integrity.valid;
    h3.dispose();

    stageResults.push({
      stage,
      threwAsExpected,
      readyBlockedConsumer,
      recoveredWithoutDupes,
      reopenNoReseed,
    });
  }

  return { stageResults };
}

async function handleRunFullCatalogPerf(iterations = 5) {
  const repo = requireProdRepo();
  const measure = async (fn: () => Promise<unknown>) => {
    const samples: number[] = [];
    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now();
      await fn();
      samples.push(Math.round((performance.now() - t0) * 100) / 100);
    }
    const sorted = [...samples].sort((a, b) => a - b);
    return {
      samples,
      medianMs: sorted[Math.floor(sorted.length / 2)],
      minMs: sorted[0],
      maxMs: sorted[sorted.length - 1],
    };
  };

  return {
    iterations,
    listProducts: await measure(() => repo.listProducts()),
    listProductsWithOfferSummaries: await measure(() =>
      repo.listProductsWithOfferSummaries({ catalogContext: "illustrative" })
    ),
    getMandatoryDependencies: await measure(() =>
      repo.getMandatoryDependencies("prod-mattercam-outdoor", 5)
    ),
    getSharedDependencies: await measure(() =>
      repo.getSharedDependencies("prod-cloudcam-lite", "prod-cloudcam-outdoor", 5)
    ),
    getEvidenceForProduct: await measure(() =>
      repo.getEvidenceForProduct("prod-cloudcam-lite")
    ),
    getProductGraph: await measure(() =>
      repo.getProductGraph("prod-mattercam-outdoor", 5, "all")
    ),
  };
}

let wasmInitialized = false;
let coldInitMs: number | null = null;
let db: RelateDb | null = null;
let status: WorkerStatus = {
  initialized: false,
  backingMode: null,
  requestedMode: null,
  fallbackUsed: false,
  fallbackReason: null,
  storeName: null,
  coldInitMs: null,
  openDbMs: null,
  wasmTrapped: false,
};

function toError(
  code: string,
  err: unknown,
  raw?: string
): DiagnosticError {
  const trapped = isWasmTrap(err);
  if (trapped) {
    status.wasmTrapped = true;
  }
  const message =
    err instanceof Error ? err.message : typeof err === "string" ? err : String(err);
  return {
    code: trapped ? "WASM_TRAP" : code,
    message,
    isWasmTrap: trapped,
    raw,
  };
}

function executeCypher(
  targetDb: RelateDb,
  cypher: string,
  params?: Record<string, unknown> | null
) {
  const paramsJson = params ? JSON.stringify(params) : null;
  const wireJson = targetDb.execute(cypher, paramsJson);
  const envelope = parseWireEnvelope(wireJson);
  return { wireJson, envelope };
}

function assertNoWireError(
  cypher: string,
  envelope: ReturnType<typeof parseWireEnvelope>
): void {
  if (envelope.error) {
    throw new Error(`Cypher error on [${cypher.slice(0, 60)}...]: ${envelope.error}`);
  }
}

async function ensureWasmReady(): Promise<number> {
  if (!wasmInitialized) {
    const t0 = performance.now();
    await initWasm({ module_or_path: wasmUrl });
    coldInitMs = Math.round((performance.now() - t0) * 100) / 100;
    wasmInitialized = true;
    status.coldInitMs = coldInitMs;
  }
  return coldInitMs ?? 0;
}

async function handleInitialize(payload: InitializePayload): Promise<WorkerStatus> {
  await ensureWasmReady();

  if (db) {
    try {
      db.free();
    } catch {
      // ignore if already freed
    }
    db = null;
  }

  const requestedMode: BackingMode = payload.mode;
  let actualMode: BackingMode = requestedMode;
  let fallbackUsed = false;
  let fallbackReason: string | null = null;
  const storeName = payload.storeName ?? null;
  const readOnly = payload.readOnly ?? false;

  const tOpen0 = performance.now();
  if (requestedMode === "opfs") {
    if (!storeName || !/^[A-Za-z0-9_-]{1,64}$/.test(storeName)) {
      throw new Error(
        `Invalid OPFS storeName "${String(storeName)}". Must match ^[A-Za-z0-9_-]{1,64}$.`
      );
    }
    try {
      db = await RelateDb.open(`opfs://${storeName}`, readOnly, null);
    } catch (err) {
      if (payload.allowMemoryFallback) {
        actualMode = "memory";
        fallbackUsed = true;
        fallbackReason = err instanceof Error ? err.message : String(err);
        db = new RelateDb(readOnly, null);
      } else {
        throw err;
      }
    }
  } else {
    db = new RelateDb(readOnly, null);
  }
  const openDbMs = Math.round((performance.now() - tOpen0) * 100) / 100;

  status = {
    initialized: true,
    backingMode: actualMode,
    requestedMode,
    fallbackUsed,
    fallbackReason,
    storeName: actualMode === "opfs" ? storeName : null,
    coldInitMs,
    openDbMs,
    wasmTrapped: false,
  };
  return { ...status };
}

function requireDb(): RelateDb {
  if (!db) {
    throw new Error("Database not initialized in worker.");
  }
  return db;
}

async function handleExecuteFixtures() {
  const activeDb = requireDb();

  // F2: Parameterized Cypher + monetary integer 7900 + safe integer boundary
  const paramTest = executeCypher(
    activeDb,
    "RETURN $str AS strVal, $intVal AS intVal, $boolVal AS boolVal, $nullVal AS nullVal, $listVal AS listVal, $mapVal AS mapVal, $maxSafe AS maxSafeVal",
    {
      strVal: undefined,
      str: "MatterCam Outdoor",
      intVal: 7900,
      boolVal: true,
      nullVal: null,
      listVal: ["prod-mattercam-outdoor", "prod-matter-bridge"],
      mapVal: { currency: "USD", amountMinor: 7900 },
      maxSafe: Number.MAX_SAFE_INTEGER,
    }
  );
  assertNoWireError("F2 paramTest", paramTest.envelope);

  // F3: Schema constraints (all 14 native constraints) + idempotency + duplicate rejection + FeatureAssertion check
  const constraintResults: Array<{ name: string; error: string | null }> = [];
  for (const c of W0_SCHEMA_CONSTRAINTS) {
    const cypher = `CREATE CONSTRAINT ${c.name} IF NOT EXISTS FOR (n:${c.label}) REQUIRE n.${c.property} IS UNIQUE`;
    const r = executeCypher(activeDb, cypher);
    constraintResults.push({ name: c.name, error: r.envelope.error });
  }
  // Idempotent second run
  const idempotentRes = executeCypher(
    activeDb,
    `CREATE CONSTRAINT product_product_id_unique IF NOT EXISTS FOR (n:Product) REQUIRE n.productId IS UNIQUE`
  );

  // Duplicate Product insertion test
  executeCypher(
    activeDb,
    `MERGE (p:Product {productId: 'prod-dup-test'}) SET p.name = 'Dup 1'`
  );
  const dupProductAttempt = executeCypher(
    activeDb,
    `CREATE (p:Product {productId: 'prod-dup-test', name: 'Dup 2'})`
  );
  executeCypher(
    activeDb,
    `MATCH (p:Product {productId: 'prod-dup-test'}) DELETE p`
  );

  // FeatureAssertion uniqueness check (native schema.ts has NO constraint on FeatureAssertion)
  executeCypher(
    activeDb,
    `CREATE (fa1:FeatureAssertion {assertionId: 'fa-dup-probe', featureCode: 'probe'}),
            (fa2:FeatureAssertion {assertionId: 'fa-dup-probe', featureCode: 'probe'})`
  );
  const faDupCountRes = executeCypher(
    activeDb,
    `MATCH (fa:FeatureAssertion {assertionId: 'fa-dup-probe'}) RETURN count(fa) AS cnt`
  );
  executeCypher(
    activeDb,
    `MATCH (fa:FeatureAssertion {assertionId: 'fa-dup-probe'}) DELETE fa`
  );

  const showConstraintsRes = executeCypher(activeDb, "SHOW CONSTRAINTS");

  // F4: Seed MatterCam Outdoor + CloudCam Lite 7900 fixture
  const tSeed0 = performance.now();
  await seedW0FixtureGraph({
    execute: (cypher, params) => {
      const r = executeCypher(activeDb, cypher, params);
      assertNoWireError(cypher, r.envelope);
    },
  });
  const seedMs = Math.round((performance.now() - tSeed0) * 100) / 100;

  // F5: Native bounded mandatory dependency traversal query (getMandatoryDependencies + getDependencyPaths)
  const tTrav0 = performance.now();
  const mandatoryDepsRes = executeCypher(
    activeDb,
    `MATCH p = (root:Product {productId: $productId})-[:REQUIRES*1..5]->(target)
     WHERE ALL(rel IN relationships(p) WHERE rel.mandatory = true)
       AND (target:Product OR target:Subscription OR target:CostItem)
     RETURN target, length(p) AS hopDepth, relationships(p) AS rels
     ORDER BY hopDepth ASC`,
    { productId: "prod-mattercam-outdoor" }
  );
  assertNoWireError("getMandatoryDependencies", mandatoryDepsRes.envelope);
  const traversalMs = Math.round((performance.now() - tTrav0) * 100) / 100;

  const tDecode0 = performance.now();
  const decodedMandatoryDeps = decodeMandatoryDependencies(mandatoryDepsRes.envelope);
  const decodeMs = Math.round((performance.now() - tDecode0) * 100) / 100;

  const depPathsRes = executeCypher(
    activeDb,
    `MATCH p = (root:Product {productId: $productId})-[:REQUIRES*1..6]->(target)
     WHERE target:Product OR target:Subscription OR target:CostItem
     RETURN p`,
    { productId: "prod-mattercam-outdoor" }
  );
  assertNoWireError("getDependencyPaths", depPathsRes.envelope);
  const decodedPaths = decodeWasmDependencyPaths(depPathsRes.envelope);

  // Secondary mutated fixture test: add a 3rd-hop mandatory dependency temporarily and verify query responds
  executeCypher(
    activeDb,
    `MATCH (pa:Product {productId: 'prod-power-adapter'})
     MERGE (surge:Product {productId: 'prod-surge-protector'})
     SET surge.name = 'Surge Protector', surge.productType = 'accessory', surge.category = 'accessory'
     MERGE (pa)-[r:REQUIRES {dependencyId: 'dep-pa-surge-mutated'}]->(surge)
     SET r.assertionId = 'assert-dep-pa-surge-mutated', r.mandatory = true,
         r.conditionCode = 'always', r.quantity = 1, r.costSharingPolicy = 'dedicated',
         r.verificationStatus = 'illustrative', r.region = 'US'`
  );
  const mutatedDepsRes = executeCypher(
    activeDb,
    `MATCH p = (root:Product {productId: $productId})-[:REQUIRES*1..5]->(target)
     WHERE ALL(rel IN relationships(p) WHERE rel.mandatory = true)
       AND (target:Product OR target:Subscription OR target:CostItem)
     RETURN target, length(p) AS hopDepth, relationships(p) AS rels
     ORDER BY hopDepth ASC`,
    { productId: "prod-mattercam-outdoor" }
  );
  const decodedMutatedDeps = decodeMandatoryDependencies(mutatedDepsRes.envelope);
  // Clean up mutated node/edge so fixture stays canonical
  executeCypher(
    activeDb,
    `MATCH (surge:Product {productId: 'prod-surge-protector'}) DETACH DELETE surge`
  );

  // F6: Result envelopes (scalar, multi-column, empty, node, relationship, path, error, null, list, map)
  const emptyRes = executeCypher(
    activeDb,
    `MATCH (p:Product {productId: 'prod-does-not-exist'}) RETURN p`
  );
  const errorRes = executeCypher(activeDb, `MATCH (p:Product RETURN p`);
  const nodeRelRes = executeCypher(
    activeDb,
    `MATCH (p:Product {productId: 'prod-mattercam-outdoor'})-[r:REQUIRES]->(t:Product)
     RETURN p, r, t`
  );

  // F7: Additional representative application queries
  const offerPriceRes = executeCypher(
    activeDb,
    `MATCH (p:Product {productId: $productId})-[:HAS_OFFER]->(o:Offer)-[:SOLD_BY]->(m:Merchant)
     MATCH (o)-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)-[:SUPPORTED_BY]->(s:Source)
     RETURN o, m, po, s`,
    { productId: "prod-cloudcam-lite" }
  );
  const optionalAddonRes = executeCypher(
    activeDb,
    `MATCH (root:Product {productId: $productId})-[r:OPTIONAL_ADDON]->(target)
     WHERE target:Product OR target:Subscription OR target:CostItem
     RETURN r, target
     ORDER BY r.dependencyId ASC`,
    { productId: "prod-mattercam-outdoor" }
  );
  const depAssertionsRes = executeCypher(
    activeDb,
    `MATCH (p:Product)-[:HAS_DEPENDENCY_ASSERTION]->(da:DependencyAssertion)-[:ABOUT_TARGET]->(target)
     MATCH (da)-[:SUPPORTED_BY]->(s:Source)
     WHERE p.productId IN $productIds
     RETURN p.productId AS sourceProductId, da, target, s`,
    { productIds: ["prod-mattercam-outdoor", "prod-matter-bridge"] }
  );
  const compatRes = executeCypher(
    activeDb,
    `MATCH (p:Product {productId: $productId})-[:HAS_COMPATIBILITY_ASSERTION]->(ca:CompatibilityAssertion)-[:ABOUT_TARGET]->(t)
     MATCH (ca)-[:SUPPORTED_BY]->(s:Source)
     RETURN ca, t, s`,
    { productId: "prod-mattercam-outdoor" }
  );
  const reqRes = executeCypher(
    activeDb,
    `MATCH (p:Product {productId: $productId})-[hr:HAS_REQUIREMENT]->(req:Requirement)
     OPTIONAL MATCH (p)-[:HAS_REQUIREMENT_ASSERTION]->(ra:RequirementAssertion)-[:ABOUT_TARGET]->(req)
     OPTIONAL MATCH (ra)-[:SUPPORTED_BY]->(s:Source)
     RETURN hr, req, ra, s`,
    { productId: "prod-mattercam-outdoor" }
  );
  const featureRes = executeCypher(
    activeDb,
    `MATCH (p:Product {productId: $productId})-[:HAS_FEATURE_ASSERTION]->(fa:FeatureAssertion)-[:SUPPORTED_BY]->(s:Source)
     RETURN fa, s`,
    { productId: "prod-mattercam-outdoor" }
  );
  const setupRes = executeCypher(
    activeDb,
    `MATCH (u:UserSetup {setupId: $setupId})
     OPTIONAL MATCH (u)-[ow:OWNS]->(op:Product)
     OPTIONAL MATCH (u)-[:USES_ECOSYSTEM]->(eco:Ecosystem)
     OPTIONAL MATCH (u)-[:HAS_PROTOCOL]->(proto:Protocol)
     OPTIONAL MATCH (u)-[:HAS_CAPABILITY]->(cap:Requirement)
     RETURN u, collect(DISTINCT op.productId) AS ownedIds, collect(DISTINCT eco.ecosystemId) AS ecoIds,
            collect(DISTINCT proto.protocolId) AS protoIds, collect(DISTINCT cap.requirementId) AS capIds`,
    { setupId: "setup-w0-matter-home" }
  );

  return {
    timings: { seedMs, traversalMs, decodeMs },
    f2Params: paramTest.envelope.rows[0] ?? null,
    f3Constraints: {
      executedCount: constraintResults.length,
      constraintErrors: constraintResults.filter((c) => c.error !== null),
      idempotentError: idempotentRes.envelope.error,
      activeConstraintCount: showConstraintsRes.envelope.rows.length,
      duplicateProductRejected: dupProductAttempt.envelope.error !== null,
      duplicateProductError: dupProductAttempt.envelope.error,
      featureAssertionDuplicateCount: Number(
        faDupCountRes.envelope.rows[0]?.cnt ?? 0
      ),
    },
    f5Traversal: {
      mandatoryDeps: decodedMandatoryDeps,
      dependencyPaths: decodedPaths,
      mutatedFixtureDepsCount: decodedMutatedDeps.length,
      mutatedFixtureTargetIds: decodedMutatedDeps.map((d) => d.targetId),
    },
    f6Envelopes: {
      scalarAndMultiColumn: paramTest.envelope,
      empty: emptyRes.envelope,
      nodeAndRelationship: nodeRelRes.envelope,
      path: depPathsRes.envelope,
      error: errorRes.envelope,
    },
    f7AdditionalQueries: {
      offer7900: {
        error: offerPriceRes.envelope.error,
        amountMinor:
          (offerPriceRes.envelope.rows[0]?.po as { properties?: { amountMinor?: number } })
            ?.properties?.amountMinor ?? null,
      },
      optionalAddons: {
        error: optionalAddonRes.envelope.error,
        count: optionalAddonRes.envelope.rows.length,
        targetIds: optionalAddonRes.envelope.rows.map(
          (r) =>
            (r.target as { properties?: { productId?: string } })?.properties
              ?.productId
        ),
      },
      dependencyAssertions: {
        error: depAssertionsRes.envelope.error,
        count: depAssertionsRes.envelope.rows.length,
      },
      compatibilityAssertions: {
        error: compatRes.envelope.error,
        count: compatRes.envelope.rows.length,
      },
      requirements: {
        error: reqRes.envelope.error,
        count: reqRes.envelope.rows.length,
      },
      featureAssertions: {
        error: featureRes.envelope.error,
        count: featureRes.envelope.rows.length,
      },
      userSetup: {
        error: setupRes.envelope.error,
        row: setupRes.envelope.rows[0] ?? null,
      },
    },
  };
}

function handleGetGraph(productId = "prod-mattercam-outdoor") {
  const activeDb = requireDb();
  const q1 = executeCypher(
    activeDb,
    `MATCH (root:Product {productId: $productId})
     OPTIONAL MATCH depPath = (root)-[:REQUIRES*1..5]->(dep)
       WHERE ALL(rel IN relationships(depPath) WHERE rel.mandatory = true)
     RETURN root, collect(DISTINCT depPath) AS depPaths`,
    { productId }
  );
  const q2 = executeCypher(
    activeDb,
    `MATCH (root:Product {productId: $productId})
     OPTIONAL MATCH (root)-[optRel:OPTIONAL_ADDON]->(optTarget)
     RETURN root, optRel, optTarget`,
    { productId }
  );
  const q3 = executeCypher(
    activeDb,
    `MATCH (p:Product {productId: $productId})-[daRel:HAS_DEPENDENCY_ASSERTION]->(da:DependencyAssertion)-[aboutRel:ABOUT_TARGET]->(t)
     OPTIONAL MATCH (da)-[srcRel:SUPPORTED_BY]->(s:Source)
     RETURN p, daRel, da, aboutRel, t, srcRel, s`,
    { productId }
  );

  const rendered: WasmRenderedRecording[] = [
    JSON.parse(renderResult([q1.wireJson])) as WasmRenderedRecording,
    JSON.parse(renderResult([q2.wireJson])) as WasmRenderedRecording,
    JSON.parse(renderResult([q3.wireJson])) as WasmRenderedRecording,
  ];
  const graphProjection = decodeRenderedGraph(rendered, [
    q1.envelope,
    q2.envelope,
    q3.envelope,
  ]);
  return {
    productId,
    nodeCount: graphProjection.nodes.length,
    relationshipCount: graphProjection.relationships.length,
    rawRenderSample: rendered[0]?.graph ?? null,
    graphProjection,
  };
}

function handleTransactionExperiments() {
  // Use an isolated in-memory RelateDb so transaction failure tests never pollute the main graph
  const txDb = new RelateDb(false, null);
  try {
    // G1: Statement atomicity - attempt a multi-clause write that fails mid-statement (division by zero or constraint violation)
    txDb.execute(
      `CREATE CONSTRAINT tx_g1_uniq IF NOT EXISTS FOR (n:TxProbe) REQUIRE n.k IS UNIQUE`,
      null
    );
    txDb.execute(`CREATE (n:TxProbe {k: 'existing', v: 1})`, null);

    // Statement attempts to create a new node AND violate uniqueness in the same statement
    const g1Res = parseWireEnvelope(
      txDb.execute(
        `CREATE (a:TxProbe {k: 'g1-new', v: 1})
         CREATE (b:TxProbe {k: 'existing', v: 2})`,
        null
      )
    );
    const g1Check = parseWireEnvelope(
      txDb.execute(`MATCH (n:TxProbe {k: 'g1-new'}) RETURN count(n) AS cnt`, null)
    );

    // G2: Script failure via executeScript
    const g2Script = `
      CREATE (n:TxScriptProbe {step: 1});
      MATCH (n:TxScriptProbe RETURN n;
      CREATE (n:TxScriptProbe {step: 3});
    `;
    const g2Envelopes = txDb.executeScript(g2Script, null).map(parseWireEnvelope);
    const g2After = parseWireEnvelope(
      txDb.execute(
        `MATCH (n:TxScriptProbe) RETURN n.step AS step ORDER BY step ASC`,
        null
      )
    );
    // Verify DB remains usable after failed executeScript
    const g2Usable = parseWireEnvelope(txDb.execute(`RETURN 42 AS alive`, null));

    // G3: Explicit transaction API check
    const protoMethods = Object.getOwnPropertyNames(RelateDb.prototype);
    const hasBegin = protoMethods.includes("begin");
    const hasCommit = protoMethods.includes("commit");
    const hasRollback = protoMethods.includes("rollback");

    return {
      g1StatementAtomicity: {
        error: g1Res.error,
        partialNodePersistedCount: Number(g1Check.rows[0]?.cnt ?? -1),
      },
      g2ScriptFailure: {
        envelopesReturned: g2Envelopes.length,
        envelopes: g2Envelopes,
        persistedSteps: g2After.rows.map((r) => r.step),
        usableAfterFailure: Number(g2Usable.rows[0]?.alive) === 42,
      },
      g3ExplicitTransactions: {
        prototypeMethods: protoMethods,
        hasBegin,
        hasCommit,
        hasRollback,
      },
    };
  } finally {
    txDb.free();
  }
}

async function handleRecoveryExperiment(payload: RecoveryPayload) {
  const storeName = payload.storeName;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(storeName)) {
    throw new Error(`Invalid recovery storeName: ${storeName}`);
  }
  const targetVersion = "w0-recovery-v1";

  // Phase 1: Open store, create constraints, seed partial/full data, and optionally interrupt BEFORE completion marker
  let recDb = await RelateDb.open(`opfs://${storeName}`, false, null);
  try {
    if (payload.interruptBeforeMarker) {
      recDb.execute(`MATCH (n) DETACH DELETE n`, null);
      for (const c of W0_SCHEMA_CONSTRAINTS) {
        recDb.execute(
          `CREATE CONSTRAINT ${c.name} IF NOT EXISTS FOR (n:${c.label}) REQUIRE n.${c.property} IS UNIQUE`,
          null
        );
      }
      // Partial seed: only seed Products, omit dependencies and completion marker
      recDb.execute(
        `MERGE (p:Product {productId: 'prod-mattercam-outdoor'}) SET p.name = 'MatterCam Outdoor'`,
        null
      );
      recDb.free();

      // Phase 2: Reopen store and inspect completion marker
      recDb = await RelateDb.open(`opfs://${storeName}`, false, null);
      const markerCheck = parseWireEnvelope(
        recDb.execute(
          `MATCH (m:_InitMeta {id: 'catalog'}) RETURN m.version AS version, m.status AS status`,
          null
        )
      );
      const wasReadyBeforeRecovery =
        markerCheck.rows.length > 0 &&
        markerCheck.rows[0]?.status === "READY" &&
        markerCheck.rows[0]?.version === targetVersion;

      // Since marker is missing, rebuild/resume idempotently
      if (!wasReadyBeforeRecovery) {
        for (const c of W0_SCHEMA_CONSTRAINTS) {
          recDb.execute(
            `CREATE CONSTRAINT ${c.name} IF NOT EXISTS FOR (n:${c.label}) REQUIRE n.${c.property} IS UNIQUE`,
            null
          );
        }
        await seedW0FixtureGraph({
          execute: (cypher, params) => {
            const r = executeCypher(recDb, cypher, params);
            assertNoWireError(cypher, r.envelope);
          },
        });
        const countCheck = parseWireEnvelope(
          recDb.execute(
            `MATCH (p:Product) RETURN count(p) AS prodCount`,
            null
          )
        );
        const prodCount = Number(countCheck.rows[0]?.prodCount ?? 0);
        if (prodCount !== 5) {
          throw new Error(`Expected 5 Products after recovery, got ${prodCount}`);
        }
        recDb.execute(
          `MERGE (m:_InitMeta {id: 'catalog'}) SET m.version = $v, m.status = 'READY'`,
          JSON.stringify({ v: targetVersion })
        );
      }

      const finalMarker = parseWireEnvelope(
        recDb.execute(
          `MATCH (m:_InitMeta {id: 'catalog'}) RETURN m.version AS version, m.status AS status`,
          null
        )
      );
      const finalCount = parseWireEnvelope(
        recDb.execute(
          `MATCH (p:Product {productId: 'prod-mattercam-outdoor'}) RETURN count(p) AS mcoCount`,
          null
        )
      );
      return {
        storeName,
        wasReadyBeforeRecovery,
        finalMarker: finalMarker.rows[0] ?? null,
        matterCamCount: Number(finalCount.rows[0]?.mcoCount ?? 0),
      };
    } else {
      const marker = parseWireEnvelope(
        recDb.execute(
          `MATCH (m:_InitMeta {id: 'catalog'}) RETURN m.version AS version, m.status AS status`,
          null
        )
      );
      return {
        storeName,
        marker: marker.rows[0] ?? null,
      };
    }
  } finally {
    try {
      recDb.free();
    } catch {
      // ignore
    }
  }
}

self.onmessage = async (event: MessageEvent<DiagnosticRequest>) => {
  const req = event.data;
  const t0 = performance.now();
  const reply = (
    ok: boolean,
    data?: unknown,
    error?: DiagnosticError
  ): void => {
    const resp: DiagnosticResponse = {
      requestId: req.requestId,
      operation: req.operation,
      ok,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      ...(ok ? { data } : { error }),
    };
    self.postMessage(resp);
  };

  try {
    const op: DiagnosticOperation = req.operation;
    switch (op) {
      case "initialize": {
        const res = await handleInitialize(req.payload as InitializePayload);
        reply(true, res);
        break;
      }
      case "executeQuery": {
        const activeDb = requireDb();
        const p = req.payload as ExecuteQueryPayload;
        const { wireJson, envelope } = executeCypher(activeDb, p.cypher, p.params);
        reply(true, { envelope, wireJsonLength: wireJson.length });
        break;
      }
      case "executeFixtures": {
        const res = await handleExecuteFixtures();
        reply(true, res);
        break;
      }
      case "writeSentinel": {
        const activeDb = requireDb();
        const p = req.payload as SentinelPayload;
        const { envelope } = executeCypher(
          activeDb,
          `MERGE (s:_W0Sentinel {sentinelId: $sentinelId})
           SET s.label = $label, s.createdAt = $createdAt
           RETURN s.sentinelId AS sentinelId, s.label AS label, s.createdAt AS createdAt`,
          {
            sentinelId: p.sentinelId,
            label: p.label ?? "opfs-sentinel",
            createdAt: p.createdAt ?? new Date().toISOString(),
          }
        );
        assertNoWireError("writeSentinel", envelope);
        reply(true, envelope.rows[0] ?? null);
        break;
      }
      case "readSentinel":
      case "verifyPersistence": {
        const activeDb = requireDb();
        const p = (req.payload ?? {}) as { sentinelId?: string };
        const cypher = p.sentinelId
          ? `MATCH (s:_W0Sentinel {sentinelId: $sentinelId}) RETURN s.sentinelId AS sentinelId, s.label AS label, s.createdAt AS createdAt`
          : `MATCH (s:_W0Sentinel) RETURN s.sentinelId AS sentinelId, s.label AS label, s.createdAt AS createdAt`;
        const { envelope } = executeCypher(
          activeDb,
          cypher,
          p.sentinelId ? { sentinelId: p.sentinelId } : null
        );
        assertNoWireError("readSentinel", envelope);
        reply(true, { rows: envelope.rows });
        break;
      }
      case "getGraph": {
        const p = (req.payload ?? {}) as { productId?: string };
        const res = handleGetGraph(p.productId ?? "prod-mattercam-outdoor");
        reply(true, res);
        break;
      }
      case "runTransactionExperiments": {
        const res = handleTransactionExperiments();
        reply(true, res);
        break;
      }
      case "runRecoveryExperiment": {
        const res = await handleRecoveryExperiment(req.payload as RecoveryPayload);
        reply(true, res);
        break;
      }
      case "getStatus": {
        reply(true, { ...status });
        break;
      }
      case "dispose": {
        if (db) {
          db.free();
          db = null;
        }
        if (prodHandle) {
          prodHandle.dispose();
          prodHandle = null;
          prodRepo = null;
        }
        status = {
          ...status,
          initialized: false,
          backingMode: null,
        };
        reply(true, { disposed: true });
        break;
      }
      case "initProductionCatalog": {
        const res = await handleInitProductionCatalog(
          (req.payload ?? { mode: "memory" }) as {
            mode: BackingMode;
            storeName?: string;
            allowMemoryFallback?: boolean;
            forceReseed?: boolean;
            failAtStage?: SeedFailureStage;
          }
        );
        reply(true, res);
        break;
      }
      case "runFullRepositoryParity": {
        const res = await handleRunFullRepositoryParity();
        reply(true, res);
        break;
      }
      case "runFinancialSmokeTests": {
        const res = await handleRunFinancialSmokeTests();
        reply(true, res);
        break;
      }
      case "runW1RecoverySuite": {
        const p = (req.payload ?? {}) as { baseName?: string };
        const res = await handleRunW1RecoverySuite(
          p.baseName ?? `byb_w1_rec_${Date.now()}`
        );
        reply(true, res);
        break;
      }
      case "runFullCatalogPerf": {
        const p = (req.payload ?? {}) as { iterations?: number };
        const res = await handleRunFullCatalogPerf(p.iterations ?? 5);
        reply(true, res);
        break;
      }
      default: {
        reply(false, undefined, {
          code: "UNSUPPORTED_OPERATION",
          message: `Unknown diagnostic operation: ${String(op)}`,
          isWasmTrap: false,
        });
      }
    }
  } catch (err) {
    reply(false, undefined, toError("WORKER_EXECUTION_ERROR", err));
  }
};
