import { resolveDependencies } from "../domain/ownership/dependency-resolver.js";
import type {
  AnalysisMode,
  ConditionContext,
  DependencyResolutionResult,
} from "../domain/ownership/types.js";
import {
  createEmptySetup,
  normalizeCustomSetup,
  normalizeSeededSetup,
} from "../domain/setup/setup-normalizer.js";
import type {
  CustomUserSetupInput,
  NormalizedUserSetup,
} from "../domain/setup/types.js";
import type { GraphRepository } from "../graph/repository.js";
import type { ProductNode } from "../graph/types/graph.js";
import { ApplicationError } from "./errors.js";

export interface SharedAnalysisContextInput {
  productId: string;
  setupId?: string;
  customSetup?: CustomUserSetupInput;
  asOf?: string;
  region?: string;
  analysisMode?: AnalysisMode;
  usageScenario?: ConditionContext;
}

export interface SharedAnalysisContext {
  product: ProductNode;
  effectiveAsOf: string;
  region: string | null;
  analysisMode: AnalysisMode;
  usageScenario: ConditionContext;
  setup: NormalizedUserSetup;
  dependencyResolution: DependencyResolutionResult;
}

export async function buildSharedAnalysisContext(
  repo: GraphRepository,
  input: SharedAnalysisContextInput
): Promise<SharedAnalysisContext> {
  if (input.setupId && input.customSetup) {
    throw new ApplicationError(
      400,
      "CONFLICTING_SETUP_INPUT",
      "Provide either 'setupId' or 'customSetup', not both."
    );
  }

  const effectiveAsOf = input.asOf ?? new Date().toISOString();

  const product = await repo.getProduct(input.productId);
  if (!product) {
    throw new ApplicationError(
      404,
      "PRODUCT_NOT_FOUND",
      `Product '${input.productId}' does not exist.`
    );
  }

  const isCommercial = product.catalogContext === "commercial";
  // Commercial catalog ALWAYS enforces verified freshness/assertion checks; never falls back to synthetic illustrative rules.
  const analysisMode: AnalysisMode = isCommercial
    ? "verified"
    : (input.analysisMode ?? "illustrative");

  const usageScenario: ConditionContext = isCommercial
    ? {
        ...(input.usageScenario ?? {}),
        usageProfile: input.usageScenario?.usageProfile ?? "recorded_event_history",
        storagePreference: input.usageScenario?.storagePreference ?? "any",
      }
    : (input.usageScenario ?? {});

  let setup: NormalizedUserSetup;
  if (input.setupId) {
    const setupDetail = await repo.getUserSetup(input.setupId);
    if (!setupDetail) {
      throw new ApplicationError(
        404,
        "SETUP_NOT_FOUND",
        `UserSetup '${input.setupId}' does not exist.`
      );
    }
    setup = normalizeSeededSetup(setupDetail);
  } else if (input.customSetup) {
    const seen = new Set<string>();
    for (const owned of input.customSetup.ownedProducts ?? []) {
      if (seen.has(owned.productId)) {
        throw new ApplicationError(
          400,
          "VALIDATION_ERROR",
          `Duplicate owned productId '${owned.productId}' in customSetup.`
        );
      }
      seen.add(owned.productId);
      const ownedProduct = await repo.getProduct(owned.productId);
      if (!ownedProduct) {
        throw new ApplicationError(
          404,
          "PRODUCT_NOT_FOUND",
          `Owned product '${owned.productId}' in customSetup does not exist.`
        );
      }
    }
    for (const absentId of input.customSetup.explicitlyAbsentProductIds ?? []) {
      const absentProd = await repo.getProduct(absentId);
      if (!absentProd) {
        throw new ApplicationError(
          404,
          "PRODUCT_NOT_FOUND",
          `Absent product '${absentId}' in customSetup does not exist.`
        );
      }
    }
    for (const ecoId of input.customSetup.ecosystemIds ?? []) {
      const target = await repo.integrationTargetExists("Ecosystem", ecoId);
      if (!target.exists) {
        throw new ApplicationError(
          404,
          "INTEGRATION_TARGET_NOT_FOUND",
          `Ecosystem '${ecoId}' in customSetup does not exist.`
        );
      }
    }
    for (const protoId of input.customSetup.protocolIds ?? []) {
      const target = await repo.integrationTargetExists("Protocol", protoId);
      if (!target.exists) {
        throw new ApplicationError(
          404,
          "INTEGRATION_TARGET_NOT_FOUND",
          `Protocol '${protoId}' in customSetup does not exist.`
        );
      }
    }
    setup = normalizeCustomSetup(input.customSetup);
  } else {
    setup = createEmptySetup();
  }

  const rawPaths = await repo.getDependencyPaths(input.productId, 5);
  const sourceProductIds = new Set<string>([input.productId]);
  for (const p of rawPaths) {
    for (const edge of p.edges) {
      sourceProductIds.add(edge.sourceProductId);
    }
  }

  const assertions = await repo.getDependencyAssertionsForProducts([
    ...sourceProductIds,
  ]);

  const dependencyResolution = resolveDependencies({
    rootProductId: input.productId,
    rawPaths,
    assertions,
    ownedProducts: setup.ownedProducts.map((o) => ({
      productId: o.productId,
      quantity: o.quantity,
    })),
    conditionContext: usageScenario,
    analysisMode,
    maxDepth: 5,
  });

  return {
    product,
    effectiveAsOf,
    region: input.region ?? null,
    analysisMode,
    usageScenario,
    setup,
    dependencyResolution,
  };
}
