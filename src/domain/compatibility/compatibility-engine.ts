import type {
  CatalogCoverage,
  EcosystemNode,
  ProductCompatibilityRecord,
  ProductRequirementAssertionRecord,
  ProtocolNode,
} from "../../graph/types/graph.js";
import type { AnalysisIssue } from "../ownership/issues.js";
import type {
  AnalysisMode,
  ConditionContext,
  ResolvedDependencyRequirement,
} from "../ownership/types.js";
import type { NormalizedUserSetup } from "../setup/types.js";
import { resolveIntegrationAssertions } from "./assertion-resolver.js";
import type { CompatibilityIssue } from "./issues.js";
import { evaluateReadiness } from "./readiness-evaluator.js";
import { evaluateRequirements } from "./requirement-evaluator.js";
import type {
  CompatibilityAssessment,
  CompatibilityStatus,
  IntegrationRequest,
} from "./types.js";

export interface CompatibilityEngineInput {
  productId: string;
  catalogCoverage: CatalogCoverage;
  setup: NormalizedUserSetup;
  integrations: IntegrationRequest[];
  resolvedDependencies: ResolvedDependencyRequirement[];
  resolverIssues: AnalysisIssue[];
  requirementRecords: ProductRequirementAssertionRecord[];
  compatibilityRecords: ProductCompatibilityRecord[];
  advertisedProtocols: ProtocolNode[];
  advertisedEcosystems: EcosystemNode[];
  productNames: Record<string, string>;
  targetNames: Record<string, string>;
  originatingPathsByProduct: Record<
    string,
    Array<{
      nodeIds: string[];
      dependencyIds: string[];
      hopDepth: number;
      assertionIds: string[];
    }>
  >;
  conditionContext?: ConditionContext;
  region?: string;
  asOf: string;
  analysisMode?: AnalysisMode;
  productFirmwareVersion?: string | null;
}

export function evaluateCompatibility(
  input: CompatibilityEngineInput
): CompatibilityAssessment {
  const analysisMode = input.analysisMode ?? "illustrative";

  const requirements = evaluateRequirements({
    records: input.requirementRecords,
    setup: input.setup,
    productNames: input.productNames,
    originatingPathsByProduct: input.originatingPathsByProduct,
    conditionContext: input.conditionContext,
    region: input.region,
    asOf: input.asOf,
    analysisMode,
  });

  const integrations = resolveIntegrationAssertions({
    productId: input.productId,
    integrations: input.integrations,
    assertions: input.compatibilityRecords,
    targetNames: input.targetNames,
    region: input.region,
    asOf: input.asOf,
    analysisMode,
    productFirmwareVersion: input.productFirmwareVersion,
  });

  const { hardwareDependencies, readiness } = evaluateReadiness({
    setup: input.setup,
    resolvedDependencies: input.resolvedDependencies,
    resolverIssues: input.resolverIssues,
    requirementFindings: requirements,
    integrationFindings: integrations,
    catalogCoverage: input.catalogCoverage,
  });

  const issues: CompatibilityIssue[] = [];

  for (const req of requirements) {
    if (req.status !== "satisfied") {
      issues.push({
        code: req.reasonCode,
        severity: req.status === "unsatisfied" ? "error" : "warning",
        message: `Requirement '${req.label}' on '${req.subjectProductName}' is ${req.status} (${req.reasonCode}).`,
        subjectProductId: req.subjectProductId,
        targetKind: "Requirement",
        targetId: req.requirementId,
        assertionIds: req.requirementAssertionIds,
        sourceIds: req.sourceIds,
      });
    }
  }

  for (const integ of integrations) {
    if (integ.status !== "compatible") {
      issues.push({
        code: integ.explanationCode,
        severity: integ.status === "incompatible" ? "error" : "warning",
        message: integ.explanation,
        subjectProductId: input.productId,
        targetKind: integ.targetKind,
        targetId: integ.targetId,
        featureScope: integ.featureScope,
        assertionIds:
          integ.conflictingAssertionIds.length > 0
            ? integ.conflictingAssertionIds
            : integ.supportingAssertionIds,
        sourceIds: integ.sourceIds,
      });
    }
  }

  for (const hw of hardwareDependencies) {
    if (hw.status === "unsatisfied") {
      issues.push({
        code: "HARDWARE_MISSING",
        severity: "warning",
        message: `Required hardware '${hw.productName}' is missing from setup (affects operational readiness, not device compatibility).`,
        targetKind: "Product",
        targetId: hw.productId,
        assertionIds: hw.dependencyAssertionIds,
      });
    } else if (hw.status === "unknown") {
      issues.push({
        code: "HARDWARE_OWNERSHIP_UNKNOWN",
        severity: "info",
        message: `Ownership of required hardware '${hw.productName}' is unconfirmed.`,
        targetKind: "Product",
        targetId: hw.productId,
        assertionIds: hw.dependencyAssertionIds,
      });
    }
  }

  if (readiness.disclosures.length > 0) {
    for (const d of readiness.disclosures) {
      if (d.includes("activation")) {
        issues.push({
          code: "SUBSCRIPTION_ACTIVATION_UNASSESSED",
          severity: "info",
          message: d,
        });
      }
    }
  }

  // Flag protocol-only support when a requested integration lacked compatibility evidence
  const advertisedProtoIds = new Set(input.advertisedProtocols.map((p) => p.protocolId));
  for (const integ of integrations) {
    if (
      integ.status === "unknown" &&
      integ.explanationCode === "COMPATIBILITY_EVIDENCE_MISSING" &&
      advertisedProtoIds.size > 0
    ) {
      issues.push({
        code: "PROTOCOL_WITHOUT_COMPATIBILITY_EVIDENCE",
        severity: "info",
        message: `Product advertises protocol(s) [${[...advertisedProtoIds].join(", ")}], which does not establish compatibility with '${integ.targetName}'.`,
        subjectProductId: input.productId,
        targetKind: integ.targetKind,
        targetId: integ.targetId,
      });
    }
  }

  // Overall compatibility aggregation (§13) — missing purchasable hardware alone does NOT cause incompatible!
  const mandatoryReqFailed = requirements.some(
    (r) => r.mandatory && r.status === "unsatisfied"
  );
  const mandatoryIntegFailed = integrations.some(
    (i) => i.mandatory && i.status === "incompatible"
  );
  const mandatoryReqUnknown = requirements.some(
    (r) => r.mandatory && r.status === "unknown"
  );
  const mandatoryIntegUnknown = integrations.some(
    (i) => i.mandatory && i.status === "unknown"
  );

  const traversalIncomplete = input.resolverIssues.some((i) =>
    [
      "MAX_DEPTH_TRUNCATED",
      "CYCLE_DETECTED",
      "UNKNOWN_CONDITION",
      "CONFLICTING_DEPENDENCY_ASSERTIONS",
      "MISSING_DEPENDENCY_ASSERTION",
    ].includes(i.code)
  );

  let overallStatus: CompatibilityStatus;
  if (mandatoryIntegFailed || mandatoryReqFailed) {
    overallStatus = "incompatible";
  } else if (
    mandatoryIntegUnknown ||
    mandatoryReqUnknown ||
    traversalIncomplete ||
    input.catalogCoverage !== "complete_illustrative" ||
    (integrations.length === 0 && requirements.length === 0)
  ) {
    overallStatus = "unknown";
  } else {
    overallStatus = "compatible";
  }

  const scope =
    integrations.length > 0
      ? "requested_integrations_and_modeled_technical_constraints"
      : "modeled_technical_constraints_only_no_integrations_requested";

  // Build deduplicated evidence list
  const evidenceMap = new Map<
    string,
    CompatibilityAssessment["evidence"][number]
  >();
  for (const req of requirements) {
    for (const id of req.requirementAssertionIds) {
      if (!evidenceMap.has(`req:${id}`)) {
        evidenceMap.set(`req:${id}`, {
          assertionId: id,
          assertionKind: "RequirementAssertion",
          sourceIds: req.sourceIds,
          sourceUrls: [],
          dataClassification: req.dataClassification,
        });
      }
    }
  }
  for (const integ of integrations) {
    for (const id of [
      ...integ.supportingAssertionIds,
      ...integ.conflictingAssertionIds,
    ]) {
      if (!evidenceMap.has(`compat:${id}`)) {
        evidenceMap.set(`compat:${id}`, {
          assertionId: id,
          assertionKind: "CompatibilityAssertion",
          sourceIds: integ.sourceIds,
          sourceUrls: integ.sourceUrls,
          dataClassification: integ.dataClassification,
        });
      }
    }
  }

  const assumptions: string[] = [
    "Modeled prerequisite readiness assumes purchase of the evaluated root product.",
    "Protocol or ecosystem SUPPORTS edges are informational only and never establish compatibility without an active CompatibilityAssertion.",
    "Open-world capability semantics apply: omitted setup capabilities remain 'unknown' rather than 'unsatisfied'.",
  ];
  if (integrations.length === 0) {
    assumptions.push(
      "No ecosystem/protocol integrations were requested; overall compatibility reflects modeled technical constraints only."
    );
  }

  return {
    compatibility: {
      status: overallStatus,
      scope,
    },
    readiness,
    requirements,
    hardwareDependencies,
    integrations,
    advertisedSupports: {
      protocols: input.advertisedProtocols,
      ecosystems: input.advertisedEcosystems,
      note: "Advertised support is informational only and does not imply verified compatibility.",
    },
    issues,
    evidence: [...evidenceMap.values()],
    coverage: {
      catalogCoverage: input.catalogCoverage,
      evaluatedRequirementCount: requirements.length,
      evaluatedIntegrationCount: integrations.length,
      excludedAspects: [
        "physical_installation_and_signal_strength",
        "unmodeled_router_firewall_rules",
        "account_and_subscription_activation",
      ],
    },
    assumptions,
  };
}
