import type { ExplanationFact } from "../../domain/advisor/types.js";
import type { OwnershipAnalysisResponse } from "../ownership-analysis-service.js";
import type { ProductComparisonResponse } from "../product-comparison-service.js";

export function buildFactBundle(params: {
  analyses: OwnershipAnalysisResponse[];
  comparison?: ProductComparisonResponse | null;
  perspective: "baseline" | "incremental";
  counterfactual?: {
    baselineLabel: string;
    hypotheticalLabel: string;
    hypotheticalAnalyses: OwnershipAnalysisResponse[];
  } | null;
}): ExplanationFact[] {
  const facts: ExplanationFact[] = [];
  const { analyses, comparison, perspective, counterfactual } = params;

  if (comparison) {
    const ranking =
      perspective === "incremental"
        ? comparison.featureEligibleIncrementalRanking
        : comparison.featureEligibleBaselineRanking;

    for (const entry of ranking.ranked) {
      const analysis = analyses.find((a) => a.productId === entry.productId);
      const sourceIds = analysis
        ? [
            ...new Set([
              ...(analysis.featureFulfillment?.sourceIds ?? []),
              ...analysis.costBreakdown.flatMap((c) => c.provenance?.sourceIds ?? []),
            ]),
          ]
        : [];
      facts.push({
        kind: "comparison_rank",
        factId: `rank:${perspective}:${entry.productId}`,
        productId: entry.productId,
        productName: entry.productName,
        rank: entry.rank,
        eligible: true,
        totalMinor: entry.totalMinor,
        deltaFromLowestMinor: entry.deltaFromLowestMinor,
        exclusionReason: null,
        currency: comparison.currency,
        horizonMonths: comparison.horizonMonths,
        sourceIds,
        assertionIds: [],
      });
    }

    for (const ex of ranking.excluded) {
      const analysis = analyses.find((a) => a.productId === ex.productId);
      const sourceIds = [
        ...(analysis?.featureFulfillment?.sourceIds ?? []),
        ...(analysis
          ? analysis.costBreakdown.flatMap((c) => c.provenance?.sourceIds ?? [])
          : []),
      ];
      facts.push({
        kind: "comparison_rank",
        factId: `rank:${perspective}:${ex.productId}`,
        productId: ex.productId,
        productName: ex.productName,
        rank: null,
        eligible: false,
        totalMinor: null,
        deltaFromLowestMinor: null,
        exclusionReason: ex.reasons[0] ?? ex.status,
        currency: comparison.currency,
        horizonMonths: comparison.horizonMonths,
        sourceIds: [...new Set(sourceIds)],
        assertionIds: analysis?.featureFulfillment?.featureAssertionIds ?? [],
      });
    }
  }

  for (const analysis of analyses) {
    const productSources = [
      ...new Set(
        analysis.costBreakdown.flatMap((c) => c.provenance?.sourceIds ?? [])
      ),
    ];

    for (const persp of ["baseline", "incremental"] as const) {
      const est = persp === "baseline" ? analysis.baseline : analysis.incremental;
      facts.push({
        kind: "cost_total",
        factId: `total:${persp}:${analysis.productId}`,
        productId: analysis.productId,
        productName: analysis.product.name,
        perspective: persp,
        status: est.status,
        totalMinor: est.totalMinor,
        knownSubtotalMinor: est.knownSubtotalMinor,
        currency: analysis.currency,
        horizonMonths: analysis.horizonMonths,
        sourceIds: productSources,
        assertionIds: [],
      });
    }

    for (const line of analysis.costBreakdown) {
      const amount =
        perspective === "incremental"
          ? line.incrementalAmountMinor
          : line.baselineAmountMinor;
      const qty =
        perspective === "incremental"
          ? line.incrementalQuantity
          : line.baselineQuantity;
      // chargeCount represents billing periods from the deterministic TCO schedule (independent of quantity).
      const chargeCount =
        line.targetKind === "Subscription"
          ? (line.numberOfCharges ?? qty)
          : qty;
      facts.push({
        kind: "cost_line",
        factId: `line:${analysis.productId}:${line.costId}`,
        productId: analysis.productId,
        costId: line.costId,
        name: line.name,
        role: line.kind,
        amountMinor: amount,
        unitAmountMinor: line.unitAmountMinor,
        quantity: qty,
        chargeCount,
        billingIntervalMonths: line.billingIntervalMonths,
        horizonMonths: analysis.horizonMonths,
        avoidedByOwnedEquipment:
          line.kind === "mandatory_hardware" &&
          line.alreadyOwnedQuantity > 0 &&
          line.incrementalQuantity === 0,
        currency: analysis.currency,
        sourceIds: line.provenance?.sourceIds ?? [],
        assertionIds: line.provenance?.dependencyAssertionId
          ? [line.provenance.dependencyAssertionId]
          : [],
      });

      if (line.targetKind === "Subscription") {
        facts.push({
          kind: "subscription_dependency",
          factId: `sub:${analysis.productId}:${line.targetId}`,
          productId: analysis.productId,
          subscriptionId: line.targetId,
          name: line.name,
          mandatory: line.baselineQuantity > 0,
          conditionCode: "evaluated",
          unitAmountMinor: line.unitAmountMinor,
          billingIntervalMonths: line.billingIntervalMonths,
          chargeCount,
          totalMinor: amount,
          horizonMonths: analysis.horizonMonths,
          currency: analysis.currency,
          sourceIds: line.provenance?.sourceIds ?? [],
          assertionIds: line.provenance?.dependencyAssertionId
            ? [line.provenance.dependencyAssertionId]
            : [],
        });
      }
    }

    if (analysis.featureFulfillment) {
      facts.push({
        kind: "feature_fulfillment",
        factId: `feature:${analysis.productId}:${analysis.featureFulfillment.usageProfile}`,
        productId: analysis.productId,
        productName: analysis.product.name,
        usageProfile: analysis.featureFulfillment.usageProfile,
        storagePreference: analysis.featureFulfillment.storagePreference,
        status: analysis.featureFulfillment.status,
        selectedStoragePath: analysis.featureFulfillment.selectedStoragePath,
        summary: analysis.featureFulfillment.summary,
        sourceIds: analysis.featureFulfillment.sourceIds ?? productSources,
        assertionIds: analysis.featureFulfillment.featureAssertionIds ?? [],
      });

      for (const alt of analysis.featureFulfillment.storageAlternatives ?? []) {
        facts.push({
          kind: "storage_alternative",
          factId: `alt:${analysis.productId}:${alt.pathKind}:${alt.targetId ?? "none"}`,
          productId: analysis.productId,
          pathKind: alt.pathKind,
          label: alt.label,
          targetId: alt.targetId,
          estimatedIncrementalMinor: alt.estimatedIncrementalMinor,
          billingIntervalMonths: alt.billingIntervalMonths,
          selected: alt.selected,
          currency: analysis.currency,
          sourceIds: analysis.featureFulfillment.sourceIds ?? productSources,
          assertionIds: analysis.featureFulfillment.featureAssertionIds ?? [],
        });
      }
    }

    if (analysis.compatibility) {
      const minHopByTargetId = new Map<string, number>();
      for (const p of analysis.applicableDependencyPaths ?? []) {
        const targetId = p.nodeIds[p.nodeIds.length - 1];
        if (!targetId) continue;
        const prev = minHopByTargetId.get(targetId);
        if (prev === undefined || p.hopDepth < prev) {
          minHopByTargetId.set(targetId, p.hopDepth);
        }
      }

      for (const hw of analysis.compatibility.hardwareDependencies) {
        const assertionSet = new Set(hw.dependencyAssertionIds);
        const claimDepSources = (analysis.evidence?.dependencyEvidence ?? [])
          .filter((de) => assertionSet.has(de.assertion.assertionId))
          .flatMap((de) => de.sources.map((s) => s.sourceId));
        const claimPriceSources = analysis.costBreakdown
          .filter((c) => c.targetId === hw.productId)
          .flatMap((c) => c.provenance?.sourceIds ?? []);
        const hwSources = [...new Set([...claimDepSources, ...claimPriceSources])];

        facts.push({
          kind: "hardware_dependency",
          factId: `hw:${analysis.productId}:${hw.productId}`,
          productId: analysis.productId,
          targetProductId: hw.productId,
          targetName: hw.productName,
          mandatory: true,
          ownedQuantity: hw.ownedQuantity,
          requiredQuantity: hw.requiredQuantity,
          status: hw.status,
          hopDepth: minHopByTargetId.get(hw.productId) ?? 1,
          sourceIds: hwSources,
          assertionIds: hw.dependencyAssertionIds,
        });
      }

      for (const req of analysis.compatibility.requirements) {
        facts.push({
          kind: "requirement_finding",
          factId: `req:${analysis.productId}:${req.subjectProductId}:${req.requirementId}`,
          productId: analysis.productId,
          requirementId: req.requirementId,
          subjectProductId: req.subjectProductId,
          subjectProductName: req.subjectProductName,
          label: req.label,
          status: req.status,
          reasonCode: req.reasonCode,
          mandatory: req.mandatory,
          sourceIds: req.sourceIds,
          assertionIds: req.requirementAssertionIds,
        });
      }

      for (const integ of analysis.compatibility.integrations) {
        facts.push({
          kind: "integration_finding",
          factId: `integ:${analysis.productId}:${integ.targetId}:${integ.featureScope}`,
          productId: analysis.productId,
          targetKind: integ.targetKind,
          targetId: integ.targetId,
          targetName: integ.targetName,
          featureScope: integ.featureScope,
          status: integ.status,
          explanationCode: integ.explanationCode,
          explanation: integ.explanation,
          sourceIds: integ.sourceIds,
          assertionIds: [
            ...integ.supportingAssertionIds,
            ...integ.conflictingAssertionIds,
          ],
        });
      }
    }

    for (const warn of analysis.warnings) {
      const targetSources = warn.targetId
        ? [
            ...new Set([
              ...analysis.costBreakdown
                .filter((c) => c.targetId === warn.targetId)
                .flatMap((c) => c.provenance?.sourceIds ?? []),
              ...(analysis.evidence?.dependencyEvidence ?? [])
                .filter((de) => de.targetId === warn.targetId)
                .flatMap((de) => de.sources.map((s) => s.sourceId)),
            ]),
          ]
        : productSources;
      facts.push({
        kind: "unknown_or_warning",
        factId: `warn:${analysis.productId}:${warn.code}:${warn.targetId ?? "root"}`,
        productId: analysis.productId,
        code: warn.code,
        severity: warn.severity,
        message: warn.message,
        sourceIds: targetSources,
        assertionIds: [],
      });
    }
  }

  if (counterfactual) {
    for (const baseAnalysis of analyses) {
      const hyp = counterfactual.hypotheticalAnalyses.find(
        (a) => a.productId === baseAnalysis.productId
      );
      if (!hyp) continue;
      const curTotal = baseAnalysis.incremental.totalMinor;
      const hypTotal = hyp.incremental.totalMinor;
      const savingsMinor =
        curTotal !== null && hypTotal !== null ? curTotal - hypTotal : null;
      const sources = [
        ...new Set([
          ...baseAnalysis.costBreakdown.flatMap(
            (c) => c.provenance?.sourceIds ?? []
          ),
          ...hyp.costBreakdown.flatMap((c) => c.provenance?.sourceIds ?? []),
        ]),
      ];
      facts.push({
        kind: "counterfactual_delta",
        factId: `cf:${baseAnalysis.productId}`,
        productId: baseAnalysis.productId,
        productName: baseAnalysis.product.name,
        baselineSetupLabel: counterfactual.baselineLabel,
        hypotheticalSetupLabel: counterfactual.hypotheticalLabel,
        currentIncrementalMinor: curTotal,
        hypotheticalIncrementalMinor: hypTotal,
        savingsMinor,
        currency: baseAnalysis.currency,
        currentReadinessStatus:
          baseAnalysis.compatibility?.readiness.status ?? null,
        hypotheticalReadinessStatus:
          hyp.compatibility?.readiness.status ?? null,
        sourceIds: sources,
        assertionIds: [],
      });
    }
  }

  return facts;
}
