import {
  calculateRecurringCharges,
  calculateReplacementEvents,
  IntegerOverflowError,
  safeAdd,
  safeMultiply,
} from "./billing.js";
import { type AnalysisIssue, createIssue } from "./issues.js";
import type {
  CostBreakdownLine,
  EstimateStatus,
  OwnershipEstimate,
  TcoCalculationInput,
  TcoCalculationResult,
} from "./types.js";

function determineStatus(
  issues: AnalysisIssue[],
  forBaseline: boolean
): EstimateStatus {
  const relevant = issues.filter((i) =>
    forBaseline ? i.appliesToBaseline : i.appliesToIncremental
  );
  if (relevant.some((i) => i.code === "CURRENCY_MISMATCH")) {
    return "currency_mismatch";
  }
  if (relevant.some((i) => i.severity === "error")) {
    return "incomplete";
  }
  return "complete";
}

export function calculateTco(input: TcoCalculationInput): TcoCalculationResult {
  const { horizonMonths, currency, dataClassification, catalogCoverage } = input;
  if (!Number.isSafeInteger(horizonMonths) || horizonMonths < 1 || horizonMonths > 60) {
    throw new RangeError(
      `horizonMonths must be an integer between 1 and 60; received ${String(horizonMonths)}`
    );
  }

  const allIssues: AnalysisIssue[] = [...input.resolverIssues, ...input.selectorIssues];
  const warnings: AnalysisIssue[] = [];
  const costBreakdown: CostBreakdownLine[] = [];
  const unknownCosts: CostBreakdownLine[] = [];

  if (dataClassification === "illustrative") {
    warnings.push(
      createIssue({
        code: "ILLUSTRATIVE_DATA_NOTICE",
        severity: "info",
        message:
          "Prices and dependency assertions in this estimate come from the illustrative synthetic demonstration catalog.",
      })
    );
  }

  if (
    catalogCoverage !== "complete_illustrative" &&
    catalogCoverage !== "complete_verified"
  ) {
    const coverageIssue = createIssue({
      code: "INCOMPLETE_CATALOG_COVERAGE",
      severity: "error",
      message: `Product catalog coverage is '${catalogCoverage}'; unassessed mandatory expenses may exist.`,
    });
    allIssues.push(coverageIssue);
  }

  let baselineSubtotal = 0;
  let incrementalSubtotal = 0;

  for (const item of input.costItems) {
    if (item.kind === "unresolved") {
      const adjustedIssue: AnalysisIssue = {
        ...item.issue,
        appliesToBaseline: item.baselineRequired,
        appliesToIncremental: item.incrementalRequired,
      };
      allIssues.push(adjustedIssue);

      const line: CostBreakdownLine = {
        costId: item.costId,
        kind: item.role,
        targetKind: item.targetKind,
        targetId: item.targetId,
        name: item.name,
        status: "unresolved",
        unitAmountMinor: null,
        billingIntervalMonths: null,
        freeTrialMonths: null,
        numberOfCharges: null,
        replacementMonths: null,
        baselineQuantity: item.baselineRequired ? 1 : 0,
        incrementalQuantity: item.incrementalRequired ? 1 : 0,
        alreadyOwned: item.alreadyOwnedQuantity > 0 && !item.incrementalRequired,
        alreadyOwnedQuantity: item.alreadyOwnedQuantity,
        baselineAmountMinor: item.baselineRequired ? null : 0,
        incrementalAmountMinor: item.incrementalRequired ? null : 0,
        provenance: null,
        issue: adjustedIssue,
      };
      costBreakdown.push(line);
      unknownCosts.push(line);
      continue;
    }

    if (item.provenance.currency !== currency) {
      const baseQty =
        item.kind === "replacement"
          ? item.baselineQuantityPerEvent
          : item.baselineQuantity;
      const incQty =
        item.kind === "replacement"
          ? item.incrementalQuantityPerEvent
          : item.incrementalQuantity;

      const mismatch = createIssue({
        code: "CURRENCY_MISMATCH",
        severity: "error",
        message: `Cost item '${item.name}' currency '${item.provenance.currency}' does not match requested '${currency}'.`,
        targetKind: item.targetKind,
        targetId: item.targetId,
        observationId: item.provenance.observationId,
        appliesToBaseline: baseQty > 0,
        appliesToIncremental: incQty > 0,
      });
      allIssues.push(mismatch);

      const line: CostBreakdownLine = {
        costId: item.costId,
        kind: item.role,
        targetKind: item.targetKind,
        targetId: item.targetId,
        name: item.name,
        status: "unresolved",
        unitAmountMinor: item.unitAmountMinor,
        billingIntervalMonths:
          item.kind === "recurring" ? item.billingIntervalMonths : null,
        freeTrialMonths: item.kind === "recurring" ? item.freeTrialMonths : null,
        numberOfCharges: null,
        replacementMonths: null,
        baselineQuantity: baseQty,
        incrementalQuantity: incQty,
        alreadyOwned: item.alreadyOwnedQuantity > 0 && incQty === 0,
        alreadyOwnedQuantity: item.alreadyOwnedQuantity,
        baselineAmountMinor: null,
        incrementalAmountMinor: null,
        provenance: item.provenance,
        issue: mismatch,
      };
      costBreakdown.push(line);
      unknownCosts.push(line);
      continue;
    }

    try {
      if (item.kind === "one_time") {
        const baselineAmount = safeMultiply(
          item.unitAmountMinor,
          item.baselineQuantity,
          `${item.name} baseline`
        );
        const incrementalAmount = safeMultiply(
          item.unitAmountMinor,
          item.incrementalQuantity,
          `${item.name} incremental`
        );
        baselineSubtotal = safeAdd(
          baselineSubtotal,
          baselineAmount,
          "baselineSubtotal"
        );
        incrementalSubtotal = safeAdd(
          incrementalSubtotal,
          incrementalAmount,
          "incrementalSubtotal"
        );

        costBreakdown.push({
          costId: item.costId,
          kind: item.role,
          targetKind: item.targetKind,
          targetId: item.targetId,
          name: item.name,
          status: "resolved",
          unitAmountMinor: item.unitAmountMinor,
          billingIntervalMonths: null,
          freeTrialMonths: null,
          numberOfCharges: null,
          replacementMonths: null,
          baselineQuantity: item.baselineQuantity,
          incrementalQuantity: item.incrementalQuantity,
          alreadyOwned: item.alreadyOwnedQuantity > 0 && item.incrementalQuantity === 0,
          alreadyOwnedQuantity: item.alreadyOwnedQuantity,
          baselineAmountMinor: baselineAmount,
          incrementalAmountMinor: incrementalAmount,
          provenance: item.provenance,
          issue: null,
        });
      } else if (item.kind === "recurring") {
        if (
          item.billingIntervalMonths === null ||
          !Number.isSafeInteger(item.billingIntervalMonths) ||
          item.billingIntervalMonths < 1
        ) {
          const intervalIssue = createIssue({
            code: "INVALID_BILLING_INTERVAL",
            severity: "error",
            message: `Recurring subscription '${item.name}' has invalid billingIntervalMonths=${String(
              item.billingIntervalMonths
            )}.`,
            targetKind: item.targetKind,
            targetId: item.targetId,
            observationId: item.provenance.observationId,
          });
          allIssues.push(intervalIssue);
          const line: CostBreakdownLine = {
            costId: item.costId,
            kind: "subscription",
            targetKind: item.targetKind,
            targetId: item.targetId,
            name: item.name,
            status: "unresolved",
            unitAmountMinor: item.unitAmountMinor,
            billingIntervalMonths: item.billingIntervalMonths,
            freeTrialMonths: item.freeTrialMonths,
            numberOfCharges: null,
            replacementMonths: null,
            baselineQuantity: item.baselineQuantity,
            incrementalQuantity: item.incrementalQuantity,
            alreadyOwned: false,
            alreadyOwnedQuantity: 0,
            baselineAmountMinor: null,
            incrementalAmountMinor: null,
            provenance: item.provenance,
            issue: intervalIssue,
          };
          costBreakdown.push(line);
          unknownCosts.push(line);
          continue;
        }

        const charges = calculateRecurringCharges(
          horizonMonths,
          item.billingIntervalMonths,
          item.freeTrialMonths
        );
        const perUnitTotal = safeMultiply(
          item.unitAmountMinor,
          charges,
          `${item.name} charges`
        );
        const baselineAmount = safeMultiply(
          perUnitTotal,
          item.baselineQuantity,
          `${item.name} baseline`
        );
        const incrementalAmount = safeMultiply(
          perUnitTotal,
          item.incrementalQuantity,
          `${item.name} incremental`
        );
        baselineSubtotal = safeAdd(
          baselineSubtotal,
          baselineAmount,
          "baselineSubtotal"
        );
        incrementalSubtotal = safeAdd(
          incrementalSubtotal,
          incrementalAmount,
          "incrementalSubtotal"
        );

        costBreakdown.push({
          costId: item.costId,
          kind: "subscription",
          targetKind: item.targetKind,
          targetId: item.targetId,
          name: item.name,
          status: "resolved",
          unitAmountMinor: item.unitAmountMinor,
          billingIntervalMonths: item.billingIntervalMonths,
          freeTrialMonths: item.freeTrialMonths,
          numberOfCharges: charges,
          replacementMonths: null,
          baselineQuantity: item.baselineQuantity,
          incrementalQuantity: item.incrementalQuantity,
          alreadyOwned: false,
          alreadyOwnedQuantity: item.alreadyOwnedQuantity,
          baselineAmountMinor: baselineAmount,
          incrementalAmountMinor: incrementalAmount,
          provenance: item.provenance,
          issue: null,
        });
      } else {
        // ReplacementCost
        const schedule = calculateReplacementEvents(
          horizonMonths,
          item.firstReplacementMonth,
          item.replacementIntervalMonths
        );
        if (!schedule) {
          const schedIssue = createIssue({
            code: "MISSING_REPLACEMENT_SCHEDULE",
            severity: "error",
            message: `Replacement item '${item.name}' is missing a valid firstReplacementMonth or replacementIntervalMonths.`,
            targetKind: item.targetKind,
            targetId: item.targetId,
            observationId: item.provenance.observationId,
          });
          allIssues.push(schedIssue);
          const line: CostBreakdownLine = {
            costId: item.costId,
            kind: "replacement",
            targetKind: item.targetKind,
            targetId: item.targetId,
            name: item.name,
            status: "unresolved",
            unitAmountMinor: item.unitAmountMinor,
            billingIntervalMonths: null,
            freeTrialMonths: null,
            numberOfCharges: null,
            replacementMonths: null,
            baselineQuantity: item.baselineQuantityPerEvent,
            incrementalQuantity: item.incrementalQuantityPerEvent,
            alreadyOwned: false,
            alreadyOwnedQuantity: item.alreadyOwnedQuantity,
            baselineAmountMinor: null,
            incrementalAmountMinor: null,
            provenance: item.provenance,
            issue: schedIssue,
          };
          costBreakdown.push(line);
          unknownCosts.push(line);
          continue;
        }

        const perEventBaseline = safeMultiply(
          item.unitAmountMinor,
          item.baselineQuantityPerEvent,
          `${item.name} baseline per event`
        );
        const perEventIncremental = safeMultiply(
          item.unitAmountMinor,
          item.incrementalQuantityPerEvent,
          `${item.name} incremental per event`
        );
        const baselineAmount = safeMultiply(
          perEventBaseline,
          schedule.eventCount,
          `${item.name} baseline events`
        );
        const incrementalAmount = safeMultiply(
          perEventIncremental,
          schedule.eventCount,
          `${item.name} incremental events`
        );
        baselineSubtotal = safeAdd(
          baselineSubtotal,
          baselineAmount,
          "baselineSubtotal"
        );
        incrementalSubtotal = safeAdd(
          incrementalSubtotal,
          incrementalAmount,
          "incrementalSubtotal"
        );

        costBreakdown.push({
          costId: item.costId,
          kind: "replacement",
          targetKind: item.targetKind,
          targetId: item.targetId,
          name: item.name,
          status: "resolved",
          unitAmountMinor: item.unitAmountMinor,
          billingIntervalMonths: null,
          freeTrialMonths: null,
          numberOfCharges: schedule.eventCount,
          replacementMonths: schedule.eventMonths,
          baselineQuantity: item.baselineQuantityPerEvent,
          incrementalQuantity: item.incrementalQuantityPerEvent,
          alreadyOwned: false,
          alreadyOwnedQuantity: item.alreadyOwnedQuantity,
          baselineAmountMinor: baselineAmount,
          incrementalAmountMinor: incrementalAmount,
          provenance: item.provenance,
          issue: null,
        });
      }
    } catch (err) {
      if (err instanceof IntegerOverflowError) {
        const overflowIssue = createIssue({
          code: "INTEGER_OVERFLOW",
          severity: "error",
          message: err.message,
          targetKind: item.targetKind,
          targetId: item.targetId,
        });
        allIssues.push(overflowIssue);
        const line: CostBreakdownLine = {
          costId: item.costId,
          kind: item.role,
          targetKind: item.targetKind,
          targetId: item.targetId,
          name: item.name,
          status: "unresolved",
          unitAmountMinor: item.unitAmountMinor,
          billingIntervalMonths: null,
          freeTrialMonths: null,
          numberOfCharges: null,
          replacementMonths: null,
          baselineQuantity: 0,
          incrementalQuantity: 0,
          alreadyOwned: false,
          alreadyOwnedQuantity: item.alreadyOwnedQuantity,
          baselineAmountMinor: null,
          incrementalAmountMinor: null,
          provenance: item.provenance,
          issue: overflowIssue,
        };
        costBreakdown.push(line);
        unknownCosts.push(line);
      } else {
        throw err;
      }
    }
  }

  const baselineIssues = allIssues.filter((i) => i.appliesToBaseline);
  const incrementalIssues = allIssues.filter((i) => i.appliesToIncremental);

  const baselineStatus = determineStatus(allIssues, true);
  const incrementalStatus = determineStatus(allIssues, false);

  const baseline: OwnershipEstimate = {
    status: baselineStatus,
    totalMinor: baselineStatus === "complete" ? baselineSubtotal : null,
    knownSubtotalMinor: baselineSubtotal,
    issues: baselineIssues,
  };

  const incremental: OwnershipEstimate = {
    status: incrementalStatus,
    totalMinor: incrementalStatus === "complete" ? incrementalSubtotal : null,
    knownSubtotalMinor: incrementalSubtotal,
    issues: incrementalIssues,
  };

  const assumptions: string[] = [
    `Ownership interval evaluated over [0, ${horizonMonths}) months (month ${horizonMonths} excluded).`,
    "Subscription and replacement unit prices remain constant throughout the selected horizon.",
    "Analysis evaluates a new purchase of the root product.",
  ];
  if (dataClassification === "illustrative") {
    assumptions.push(
      "Uses illustrative demonstration catalog prices and dependency assertions (not live market quotes)."
    );
  }

  return {
    baseline,
    incremental,
    costBreakdown,
    unknownCosts,
    warnings,
    assumptions,
    coverage: {
      catalogCoverage,
      includedCategories: [
        "root_product_purchase",
        "mandatory_hardware_dependencies",
        "mandatory_subscriptions",
        "mandatory_scheduled_replacements",
      ],
      excludedCategories: [
        "electricity_and_network_bandwidth",
        "sales_tax_and_shipping",
        "optional_addons",
        "unscheduled_repairs",
      ],
    },
  };
}
