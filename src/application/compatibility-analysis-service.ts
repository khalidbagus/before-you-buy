import type { CompatibilityRequest } from "../contracts/schemas.js";
import { evaluateCompatibility } from "../domain/compatibility/compatibility-engine.js";
import type {
  CompatibilityAssessment,
  IntegrationRequest,
} from "../domain/compatibility/types.js";
import type { GraphRepository } from "../graph/repository.js";
import {
  buildSharedAnalysisContext,
  type SharedAnalysisContext,
} from "./analysis-context.js";
import { ApplicationError } from "./errors.js";

export interface CompatibilityAnalysisResponse extends CompatibilityAssessment {
  productId: string;
  setupId: string | null;
  setupSource: "seeded" | "custom" | "none";
  region: string | null;
  asOf: string;
  dataClassification: "illustrative" | "verified";
}

export class CompatibilityAnalysisService {
  constructor(private readonly repo: GraphRepository) {}

  async analyze(
    request: CompatibilityRequest
  ): Promise<CompatibilityAnalysisResponse> {
    const context = await buildSharedAnalysisContext(this.repo, {
      productId: request.productId,
      setupId: request.setupId,
      customSetup: request.customSetup,
      asOf: request.asOf,
      region: request.region,
      analysisMode: request.analysisMode,
      usageScenario: request.usageScenario,
    });

    return this.analyzeWithContext(context, {
      integrations: (request.integrations ?? []).map((i) => ({
        ...i,
        mandatory: i.mandatory ?? true,
      })),
      productFirmwareVersion: request.productFirmwareVersion,
    });
  }

  async analyzeWithContext(
    context: SharedAnalysisContext,
    options: {
      integrations?: IntegrationRequest[];
      productFirmwareVersion?: string | null;
    } = {}
  ): Promise<CompatibilityAnalysisResponse> {
    const integrations = options.integrations ?? [];
    const targetNames: Record<string, string> = {};

    for (const req of integrations) {
      const target = await this.repo.integrationTargetExists(
        req.targetKind,
        req.targetId
      );
      if (!target.exists) {
        throw new ApplicationError(
          404,
          "INTEGRATION_TARGET_NOT_FOUND",
          `${req.targetKind} integration target '${req.targetId}' does not exist.`
        );
      }
      targetNames[req.targetId] = target.name ?? req.targetId;
    }

    const mandatoryProductIds = context.dependencyResolution.resolvedDependencies
      .filter((d) => d.targetKind === "Product")
      .map((d) => d.targetId);

    const relevantProductIds = [
      ...new Set([context.product.productId, ...mandatoryProductIds]),
    ];

    const productNames: Record<string, string> = {
      [context.product.productId]: context.product.name,
    };
    for (const dep of context.dependencyResolution.resolvedDependencies) {
      if (dep.targetKind === "Product") {
        productNames[dep.targetId] = dep.targetName;
      }
    }

    const originatingPathsByProduct: Record<
      string,
      Array<{
        nodeIds: string[];
        dependencyIds: string[];
        hopDepth: number;
        assertionIds: string[];
      }>
    > = {
      [context.product.productId]: [
        {
          nodeIds: [context.product.productId],
          dependencyIds: [],
          hopDepth: 0,
          assertionIds: [],
        },
      ],
    };

    for (const dep of context.dependencyResolution.resolvedDependencies) {
      if (dep.targetKind === "Product") {
        originatingPathsByProduct[dep.targetId] = dep.paths.map((p) => ({
          nodeIds: [context.product.productId, dep.targetId],
          dependencyIds: p.dependencyIds,
          hopDepth: p.hopDepth,
          assertionIds: p.assertionIds,
        }));
      }
    }

    // Refine nodeIds on originating paths from evaluatedPaths when exact match exists
    for (const ep of context.dependencyResolution.evaluatedPaths) {
      if (!ep.applicable || ep.truncated || ep.hasCycle) continue;
      const leafId = ep.nodeIds[ep.nodeIds.length - 1];
      if (!leafId || !originatingPathsByProduct[leafId]) continue;
      const matched = originatingPathsByProduct[leafId].find(
        (item) =>
          item.hopDepth === ep.hopDepth &&
          item.dependencyIds.join(">") === ep.dependencyIds.join(">")
      );
      if (matched) {
        matched.nodeIds = ep.nodeIds;
      }
    }

    const [requirementRecords, compatibilityRecords, capabilities] =
      await Promise.all([
        this.repo.getRequirementsForProducts(relevantProductIds),
        this.repo.getCompatibilityAssertionsForProducts(relevantProductIds),
        this.repo.getProductCapabilities(context.product.productId),
      ]);

    const assessment = evaluateCompatibility({
      productId: context.product.productId,
      catalogCoverage: context.product.catalogCoverage,
      setup: context.setup,
      integrations,
      resolvedDependencies: context.dependencyResolution.resolvedDependencies,
      resolverIssues: context.dependencyResolution.issues,
      requirementRecords,
      compatibilityRecords,
      advertisedProtocols: capabilities.protocols,
      advertisedEcosystems: capabilities.ecosystems,
      productNames,
      targetNames,
      originatingPathsByProduct,
      conditionContext: context.usageScenario,
      region: context.region ?? undefined,
      asOf: context.effectiveAsOf,
      analysisMode: context.analysisMode,
      productFirmwareVersion: options.productFirmwareVersion,
    });

    return {
      productId: context.product.productId,
      setupId: context.setup.setupId,
      setupSource: context.setup.sourceKind,
      region: context.region,
      asOf: context.effectiveAsOf,
      dataClassification: context.product.dataClassification,
      ...assessment,
    };
  }
}
