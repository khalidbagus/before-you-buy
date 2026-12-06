import type { CatalogCoverage } from "../../graph/types/graph.js";
import type { AnalysisIssue } from "../ownership/issues.js";
import type { ResolvedDependencyRequirement } from "../ownership/types.js";
import type { NormalizedUserSetup } from "../setup/types.js";
import type {
  HardwarePrerequisiteFinding,
  IntegrationFinding,
  ReadinessAssessment,
  ReadinessStatus,
  RemediationAction,
  RequirementFinding,
} from "./types.js";

export interface EvaluateReadinessInput {
  setup: NormalizedUserSetup;
  resolvedDependencies: ResolvedDependencyRequirement[];
  resolverIssues: AnalysisIssue[];
  requirementFindings: RequirementFinding[];
  integrationFindings: IntegrationFinding[];
  catalogCoverage: CatalogCoverage;
}

export function evaluateReadiness(input: EvaluateReadinessInput): {
  hardwareDependencies: HardwarePrerequisiteFinding[];
  readiness: ReadinessAssessment;
} {
  const actions: RemediationAction[] = [];
  const disclosures: string[] = [];
  const hardwareDependencies: HardwarePrerequisiteFinding[] = [];

  const ownedByProduct = new Map<string, number>();
  for (const owned of input.setup.ownedProducts) {
    ownedByProduct.set(
      owned.productId,
      (ownedByProduct.get(owned.productId) ?? 0) + owned.quantity
    );
  }
  const absentSet = new Set(input.setup.explicitlyAbsentProductIds);

  let hasDecisiveBlocker = false;
  let hasUncertainty = false;

  // 1. Hardware dependencies (purchasable required products)
  for (const dep of input.resolvedDependencies) {
    if (dep.targetKind === "Subscription") {
      disclosures.push(
        `Mandatory subscription '${dep.targetName}' (${dep.targetId}) is priced in TCO, but service activation has not been assessed.`
      );
      continue;
    }
    if (dep.targetKind !== "Product") {
      continue;
    }

    const ownedQty = ownedByProduct.get(dep.targetId) ?? 0;
    const explicitlyAbsent =
      absentSet.has(dep.targetId) ||
      (input.setup.inventoryComplete && ownedQty < dep.baselineQuantity);
    const costId = `dep:Product:${dep.targetId}`;

    if (ownedQty >= dep.baselineQuantity) {
      hardwareDependencies.push({
        productId: dep.targetId,
        productName: dep.targetName,
        requiredQuantity: dep.baselineQuantity,
        ownedQuantity: ownedQty,
        status: "satisfied",
        explicitlyAbsent: false,
        relatedCostId: costId,
        dependencyAssertionIds: dep.assertionIds,
      });
    } else if (explicitlyAbsent) {
      hasDecisiveBlocker = true;
      hardwareDependencies.push({
        productId: dep.targetId,
        productName: dep.targetName,
        requiredQuantity: dep.baselineQuantity,
        ownedQuantity: ownedQty,
        status: "unsatisfied",
        explicitlyAbsent: true,
        relatedCostId: costId,
        dependencyAssertionIds: dep.assertionIds,
      });
      actions.push({
        kind: "acquire_hardware",
        priority: "blocking",
        title: `Acquire ${dep.targetName}`,
        description: `Required hardware '${dep.targetName}' (quantity ${dep.baselineQuantity}) is not present in your setup. Referenced in existing TCO cost line '${costId}'.`,
        targetKind: "Product",
        targetId: dep.targetId,
        relatedCostId: costId,
      });
    } else {
      hasUncertainty = true;
      hardwareDependencies.push({
        productId: dep.targetId,
        productName: dep.targetName,
        requiredQuantity: dep.baselineQuantity,
        ownedQuantity: ownedQty,
        status: "unknown",
        explicitlyAbsent: false,
        relatedCostId: costId,
        dependencyAssertionIds: dep.assertionIds,
      });
      actions.push({
        kind: "supply_setup_info",
        priority: "recommended",
        title: `Confirm whether you own ${dep.targetName}`,
        description: `Hardware ownership for '${dep.targetName}' is unconfirmed (incomplete setup inventory). If unowned, acquire via cost line '${costId}'.`,
        targetKind: "Product",
        targetId: dep.targetId,
        relatedCostId: costId,
      });
    }
  }

  // 2. Mandatory technical requirements (direct & inherited multi-hop)
  for (const req of input.requirementFindings) {
    if (!req.mandatory) {
      continue;
    }
    if (req.status === "unsatisfied") {
      hasDecisiveBlocker = true;
      actions.push({
        kind: "confirm_capability",
        priority: "blocking",
        title: `Satisfy ${req.label} for ${req.subjectProductName}`,
        description: `Mandatory technical requirement '${req.label}' on '${req.subjectProductName}' is unsatisfied (${req.reasonCode}).`,
        targetKind: "Requirement",
        targetId: req.requirementId,
      });
    } else if (req.status === "unknown") {
      hasUncertainty = true;
      actions.push({
        kind: "confirm_capability",
        priority: "recommended",
        title: `Confirm ${req.label}`,
        description: `Setup information for '${req.label}' required by '${req.subjectProductName}' is unknown (${req.reasonCode}).`,
        targetKind: "Requirement",
        targetId: req.requirementId,
      });
    }
  }

  // 3. Mandatory requested integrations
  for (const integration of input.integrationFindings) {
    if (!integration.mandatory) {
      continue;
    }
    if (integration.status === "incompatible") {
      hasDecisiveBlocker = true;
      actions.push({
        kind: "verify_integration",
        priority: "blocking",
        title: `Incompatible integration: ${integration.targetName} (${integration.featureScope})`,
        description: integration.explanation,
        targetKind: integration.targetKind,
        targetId: integration.targetId,
      });
    } else if (integration.status === "unknown") {
      hasUncertainty = true;
      actions.push({
        kind:
          integration.explanationCode === "COMPATIBILITY_FIRMWARE_UNKNOWN"
            ? "check_firmware"
            : "verify_integration",
        priority: "recommended",
        title: `Verify ${integration.targetName} (${integration.featureScope}) support`,
        description: integration.explanation,
        targetKind: integration.targetKind,
        targetId: integration.targetId,
      });
    }
  }

  // 4. Traversal & coverage completeness
  const blockingResolverCodes = new Set([
    "MAX_DEPTH_TRUNCATED",
    "CYCLE_DETECTED",
    "UNKNOWN_CONDITION",
    "CONFLICTING_DEPENDENCY_ASSERTIONS",
    "MISSING_DEPENDENCY_ASSERTION",
  ]);
  if (input.resolverIssues.some((i) => blockingResolverCodes.has(i.code))) {
    hasUncertainty = true;
  }
  if (
    input.catalogCoverage !== "complete_illustrative" &&
    input.catalogCoverage !== "complete_verified"
  ) {
    hasUncertainty = true;
    disclosures.push(
      `Catalog requirement coverage is '${input.catalogCoverage}'; unmodeled prerequisites may exist.`
    );
  }
  if (
    input.requirementFindings.length === 0 &&
    input.catalogCoverage !== "complete_illustrative" &&
    input.catalogCoverage !== "complete_verified"
  ) {
    hasUncertainty = true;
  }

  const status: ReadinessStatus = hasDecisiveBlocker
    ? "not_ready"
    : hasUncertainty
      ? "unknown"
      : "ready";

  return {
    hardwareDependencies,
    readiness: {
      status,
      scope: "modeled_hardware_network_and_integration_prerequisites_assuming_root_purchase",
      actions,
      disclosures,
    },
  };
}
