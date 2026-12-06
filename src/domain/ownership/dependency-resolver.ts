import type {
  CostSharingPolicy,
  DependencyAssertionRecord,
  DependencyTargetKind,
  RawDependencyPath,
  VerificationStatus,
} from "../../graph/types/graph.js";
import { safeMultiply } from "./billing.js";
import { evaluateCondition } from "./condition-evaluator.js";
import { type AnalysisIssue, createIssue } from "./issues.js";
import type {
  AnalysisMode,
  ConditionContext,
  DependencyResolutionResult,
  ResolvedDependencyRequirement,
} from "./types.js";

export interface DependencyResolutionInput {
  rootProductId: string;
  rawPaths: RawDependencyPath[];
  assertions: DependencyAssertionRecord[];
  ownedProducts?: Array<{ productId: string; quantity: number }>;
  conditionContext?: ConditionContext;
  analysisMode?: AnalysisMode;
  maxDepth?: number;
}

interface ActiveOccurrence {
  occurrenceKey: string;
  targetKind: DependencyTargetKind;
  targetId: string;
  targetName: string;
  targetProperties: Record<string, unknown>;
  hopDepth: number;
  effectiveQuantity: number;
  costSharingPolicy: CostSharingPolicy;
  verificationStatus: VerificationStatus;
  dependencyIds: string[];
  assertionIds: string[];
  sourceIds: string[];
}

export function resolveDependencies(
  input: DependencyResolutionInput
): DependencyResolutionResult {
  const maxDepth = input.maxDepth ?? 5;
  const analysisMode: AnalysisMode = input.analysisMode ?? "illustrative";
  const conditionContext = input.conditionContext ?? {};

  const ownedQtyByProduct = new Map<string, number>();
  for (const owned of input.ownedProducts ?? []) {
    const prev = ownedQtyByProduct.get(owned.productId) ?? 0;
    ownedQtyByProduct.set(owned.productId, prev + owned.quantity);
  }

  // Index assertions by (sourceProductId, targetKind, targetId) and assertionId
  const assertionsByPair = new Map<string, DependencyAssertionRecord[]>();
  const assertionById = new Map<string, DependencyAssertionRecord>();
  for (const record of input.assertions) {
    assertionById.set(record.assertion.assertionId, record);
    const pairKey = `${record.sourceProductId}:${record.targetKind}:${record.targetId}`;
    const list = assertionsByPair.get(pairKey) ?? [];
    list.push(record);
    assertionsByPair.set(pairKey, list);
  }

  const issues: AnalysisIssue[] = [];
  const evaluatedPaths: DependencyResolutionResult["evaluatedPaths"] = [];
  const activeOccurrences = new Map<string, ActiveOccurrence>();
  const unresolvedMap = new Map<
    string,
    DependencyResolutionResult["unresolvedTargets"][number]
  >();

  const registerUnresolved = (
    targetKind: DependencyTargetKind,
    targetId: string,
    targetName: string,
    issue: AnalysisIssue
  ) => {
    const ownedQty =
      targetKind === "Product" ? (ownedQtyByProduct.get(targetId) ?? 0) : 0;
    const key = `${targetKind}:${targetId}:${issue.code}`;
    if (!unresolvedMap.has(key)) {
      unresolvedMap.set(key, {
        targetKind,
        targetId,
        targetName,
        baselineRequired: true,
        incrementalRequired: ownedQty < 1,
        alreadyOwnedQuantity: ownedQty,
        issue,
      });
    }
  };

  for (const rawPath of input.rawPaths) {
    const nodeIds = rawPath.nodes.map((n) => n.id);
    const depIds = rawPath.edges.map((e) => e.dependencyId);
    const condCodes = rawPath.edges.map((e) => e.conditionCode);

    if (rawPath.hasCycle) {
      const cycleIssue = createIssue({
        code: "CYCLE_DETECTED",
        severity: "error",
        message: `Dependency cycle detected along path ${nodeIds.join(" -> ")}.`,
        targetKind: rawPath.nodes[rawPath.nodes.length - 1]?.kind,
        targetId: rawPath.nodes[rawPath.nodes.length - 1]?.id,
      });
      issues.push(cycleIssue);
      evaluatedPaths.push({
        hopDepth: rawPath.hopDepth,
        nodeIds,
        dependencyIds: depIds,
        conditionCodes: condCodes,
        applicable: false,
        truncated: false,
        hasCycle: true,
      });
      continue;
    }

    // Evaluate edges sequentially from root to leaf BEFORE deduplication.
    let pathApplicable = true;
    let pathUnresolved = false;
    let effectiveQty = 1;
    const pathSourceIds = new Set<string>();
    const maxEdgeEval = Math.min(rawPath.edges.length, maxDepth);

    for (let i = 0; i < maxEdgeEval; i++) {
      const edge = rawPath.edges[i];
      const dstNode = rawPath.nodes[i + 1];

      if (!edge.mandatory) {
        pathApplicable = false;
        break;
      }

      const verdict = evaluateCondition(edge.conditionCode, conditionContext);
      if (verdict === "not_applicable") {
        pathApplicable = false;
        break;
      }
      if (verdict === "unknown") {
        pathUnresolved = true;
        const issue = createIssue({
          code: "UNKNOWN_CONDITION",
          severity: "error",
          message: `Condition '${edge.conditionCode}' on dependency '${edge.dependencyId}' could not be resolved.`,
          targetKind: dstNode.kind,
          targetId: dstNode.id,
          dependencyId: edge.dependencyId,
          assertionId: edge.assertionId,
        });
        issues.push(issue);
        registerUnresolved(dstNode.kind, dstNode.id, dstNode.name, issue);
        break;
      }

      // Verify assertion provenance & check for conflicts
      const pairKey = `${edge.sourceProductId}:${edge.targetKind}:${edge.targetId}`;
      const pairAssertions = (assertionsByPair.get(pairKey) ?? []).filter(
        (a) => a.assertion.verificationStatus !== "superseded"
      );
      const linkedAssertion = assertionById.get(edge.assertionId);

      if (!linkedAssertion) {
        pathUnresolved = true;
        const issue = createIssue({
          code: "MISSING_DEPENDENCY_ASSERTION",
          severity: "error",
          message: `Missing DependencyAssertion '${edge.assertionId}' for dependency '${edge.dependencyId}'.`,
          targetKind: dstNode.kind,
          targetId: dstNode.id,
          dependencyId: edge.dependencyId,
          assertionId: edge.assertionId,
        });
        issues.push(issue);
        registerUnresolved(dstNode.kind, dstNode.id, dstNode.name, issue);
        break;
      }

      if (linkedAssertion.assertion.verificationStatus === "disputed") {
        pathUnresolved = true;
        const issue = createIssue({
          code: "DISPUTED_DEPENDENCY_ASSERTION",
          severity: "error",
          message: `DependencyAssertion '${edge.assertionId}' for '${dstNode.name}' is disputed.`,
          targetKind: dstNode.kind,
          targetId: dstNode.id,
          dependencyId: edge.dependencyId,
          assertionId: edge.assertionId,
        });
        issues.push(issue);
        registerUnresolved(dstNode.kind, dstNode.id, dstNode.name, issue);
        break;
      }

      const distinctMandatoryFlags = new Set(
        pairAssertions.map((a) => a.assertion.mandatory)
      );
      const distinctTypes = new Set(
        pairAssertions.map((a) => a.assertion.dependencyType)
      );
      if (distinctMandatoryFlags.size > 1 || distinctTypes.size > 1) {
        pathUnresolved = true;
        const issue = createIssue({
          code: "CONFLICTING_DEPENDENCY_ASSERTIONS",
          severity: "error",
          message: `Conflicting active DependencyAssertions exist between '${edge.sourceProductId}' and '${edge.targetId}'.`,
          targetKind: dstNode.kind,
          targetId: dstNode.id,
          dependencyId: edge.dependencyId,
          assertionId: edge.assertionId,
        });
        issues.push(issue);
        registerUnresolved(dstNode.kind, dstNode.id, dstNode.name, issue);
        break;
      }

      if (
        analysisMode === "verified" &&
        linkedAssertion.assertion.verificationStatus === "illustrative"
      ) {
        pathUnresolved = true;
        const issue = createIssue({
          code: "UNVERIFIED_DEPENDENCY_IN_VERIFIED_MODE",
          severity: "error",
          message: `DependencyAssertion '${edge.assertionId}' is illustrative and cannot be treated as verified in verified mode.`,
          targetKind: dstNode.kind,
          targetId: dstNode.id,
          dependencyId: edge.dependencyId,
          assertionId: edge.assertionId,
        });
        issues.push(issue);
        registerUnresolved(dstNode.kind, dstNode.id, dstNode.name, issue);
        break;
      }

      for (const s of linkedAssertion.sources) {
        pathSourceIds.add(s.sourceId);
      }

      effectiveQty = safeMultiply(
        effectiveQty,
        edge.quantity,
        `dependency quantity (${edge.dependencyId})`
      );
    }

    if (!pathApplicable) {
      evaluatedPaths.push({
        hopDepth: rawPath.hopDepth,
        nodeIds,
        dependencyIds: depIds,
        conditionCodes: condCodes,
        applicable: false,
        truncated: false,
        hasCycle: false,
      });
      continue;
    }

    if (rawPath.hopDepth > maxDepth) {
      const targetNode = rawPath.nodes[rawPath.nodes.length - 1];
      const truncIssue = createIssue({
        code: "MAX_DEPTH_TRUNCATED",
        severity: "error",
        message: `Mandatory dependency traversal exceeded max depth ${maxDepth} at '${targetNode.name}' (${targetNode.id}).`,
        targetKind: targetNode.kind,
        targetId: targetNode.id,
        dependencyId: rawPath.edges[rawPath.edges.length - 1]?.dependencyId,
      });
      issues.push(truncIssue);
      registerUnresolved(targetNode.kind, targetNode.id, targetNode.name, truncIssue);
      evaluatedPaths.push({
        hopDepth: rawPath.hopDepth,
        nodeIds,
        dependencyIds: depIds,
        conditionCodes: condCodes,
        applicable: true,
        truncated: true,
        hasCycle: false,
      });
      continue;
    }

    evaluatedPaths.push({
      hopDepth: rawPath.hopDepth,
      nodeIds,
      dependencyIds: depIds,
      conditionCodes: condCodes,
      applicable: !pathUnresolved,
      truncated: false,
      hasCycle: false,
    });

    if (pathUnresolved) {
      continue;
    }

    const leafNode = rawPath.nodes[rawPath.nodes.length - 1];
    const leafEdge = rawPath.edges[rawPath.edges.length - 1];
    const occurrenceKey = `${leafNode.kind}:${leafNode.id}::${depIds.join(">")}`;

    if (leafEdge.costSharingPolicy === "unknown") {
      const shareIssue = createIssue({
        code: "UNKNOWN_SHARING_POLICY",
        severity: "error",
        message: `Cost sharing policy for '${leafNode.name}' (${leafEdge.dependencyId}) is unknown.`,
        targetKind: leafNode.kind,
        targetId: leafNode.id,
        dependencyId: leafEdge.dependencyId,
        assertionId: leafEdge.assertionId,
      });
      issues.push(shareIssue);
      registerUnresolved(leafNode.kind, leafNode.id, leafNode.name, shareIssue);
      continue;
    }

    if (!activeOccurrences.has(occurrenceKey)) {
      activeOccurrences.set(occurrenceKey, {
        occurrenceKey,
        targetKind: leafNode.kind,
        targetId: leafNode.id,
        targetName: leafNode.name,
        targetProperties: leafNode.properties,
        hopDepth: rawPath.hopDepth,
        effectiveQuantity: effectiveQty,
        costSharingPolicy: leafEdge.costSharingPolicy,
        verificationStatus: leafEdge.verificationStatus,
        dependencyIds: depIds,
        assertionIds: rawPath.edges.map((e) => e.assertionId),
        sourceIds: [...pathSourceIds],
      });
    }
  }

  // Group active occurrences by (targetKind, targetId) and apply sharing policy
  const grouped = new Map<string, ActiveOccurrence[]>();
  for (const occ of activeOccurrences.values()) {
    const targetKey = `${occ.targetKind}:${occ.targetId}`;
    const list = grouped.get(targetKey) ?? [];
    list.push(occ);
    grouped.set(targetKey, list);
  }

  const resolvedDependencies: ResolvedDependencyRequirement[] = [];
  for (const [targetKey, occs] of grouped.entries()) {
    // Skip targets that already became unresolved via another active edge (e.g. unknown sharing)
    const first = occs[0];
    const isUnresolved = [...unresolvedMap.values()].some(
      (u) => `${u.targetKind}:${u.targetId}` === targetKey
    );
    if (isUnresolved) {
      continue;
    }

    const policies = new Set(occs.map((o) => o.costSharingPolicy));
    if (policies.size > 1) {
      const conflictPolicyIssue = createIssue({
        code: "UNKNOWN_SHARING_POLICY",
        severity: "error",
        message: `Conflicting cost sharing policies found for '${first.targetName}' (${first.targetId}).`,
        targetKind: first.targetKind,
        targetId: first.targetId,
      });
      issues.push(conflictPolicyIssue);
      registerUnresolved(
        first.targetKind,
        first.targetId,
        first.targetName,
        conflictPolicyIssue
      );
      continue;
    }

    const policy = first.costSharingPolicy;
    const baselineQuantity =
      policy === "shared"
        ? Math.max(...occs.map((o) => o.effectiveQuantity))
        : occs.reduce((sum, o) => sum + o.effectiveQuantity, 0);

    // Only explicitly owned Products reduce acquisition quantity; subscriptions & cost items stay payable.
    const ownedQty =
      first.targetKind === "Product"
        ? (ownedQtyByProduct.get(first.targetId) ?? 0)
        : 0;
    const alreadyOwnedQuantity = Math.min(baselineQuantity, ownedQty);
    const incrementalQuantity = Math.max(0, baselineQuantity - alreadyOwnedQuantity);

    resolvedDependencies.push({
      targetKind: first.targetKind,
      targetId: first.targetId,
      targetName: first.targetName,
      targetProperties: first.targetProperties,
      baselineQuantity,
      incrementalQuantity,
      alreadyOwnedQuantity,
      costSharingPolicy: policy,
      verificationStatus: first.verificationStatus,
      assertionIds: [...new Set(occs.flatMap((o) => o.assertionIds))],
      dependencyIds: [...new Set(occs.flatMap((o) => o.dependencyIds))],
      sourceIds: [...new Set(occs.flatMap((o) => o.sourceIds))],
      paths: occs.map((o) => ({
        dependencyIds: o.dependencyIds,
        assertionIds: o.assertionIds,
        hopDepth: o.hopDepth,
        effectiveQuantity: o.effectiveQuantity,
      })),
    });
  }

  return {
    resolvedDependencies: resolvedDependencies.sort((a, b) =>
      a.targetId.localeCompare(b.targetId)
    ),
    unresolvedTargets: [...unresolvedMap.values()],
    issues,
    evaluatedPaths,
  };
}
