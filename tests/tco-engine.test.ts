import { describe, expect, it } from "vitest";
import {
  calculateRecurringCharges,
  calculateReplacementEvents,
} from "../src/domain/ownership/billing.js";
import { createIssue } from "../src/domain/ownership/issues.js";
import { calculateTco } from "../src/domain/ownership/tco-engine.js";
import type { CostProvenance } from "../src/domain/ownership/types.js";

function makeProvenance(
  targetKind: "Product" | "Subscription" | "CostItem",
  targetId: string,
  currency = "USD"
): CostProvenance {
  return {
    targetKind,
    targetId,
    dependencyAssertionId: targetKind === "Product" ? null : "da-test",
    offerId: targetKind === "Product" ? "offer-test" : null,
    observationId: `obs-${targetId}`,
    sourceIds: ["src-demo-catalog-v1"],
    sourceUrls: [null],
    observedAt: "2026-12-05T00:00:00Z",
    currency,
    dataClassification: "illustrative",
  };
}

describe("Pure TCO Engine & Billing Rules", () => {
  describe("Recurring billing calculations (§19 C)", () => {
    it("calculates monthly, annual, non-divisible annual, and free-trial recurring charges", () => {
      expect(calculateRecurringCharges(36, 1, 0)).toBe(36);
      expect(calculateRecurringCharges(36, 1, 1)).toBe(35);
      expect(calculateRecurringCharges(36, 12, 0)).toBe(3);
      expect(calculateRecurringCharges(13, 12, 0)).toBe(2);
      expect(calculateRecurringCharges(3, 1, 3)).toBe(0);
      expect(calculateRecurringCharges(2, 1, 3)).toBe(0);
    });

    it("computes exact recurring expenditure examples in calculateTco", () => {
      const trialRes = calculateTco({
        horizonMonths: 36,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "recurring",
            costId: "sub-trial",
            targetKind: "Subscription",
            targetId: "sub-1",
            name: "Monthly With Trial",
            role: "subscription",
            unitAmountMinor: 800,
            billingIntervalMonths: 1,
            freeTrialMonths: 1,
            baselineQuantity: 1,
            incrementalQuantity: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Subscription", "sub-1"),
          },
        ],
      });
      expect(trialRes.baseline.status).toBe("complete");
      expect(trialRes.baseline.totalMinor).toBe(28000);

      const annual36 = calculateTco({
        horizonMonths: 36,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "recurring",
            costId: "sub-annual-36",
            targetKind: "Subscription",
            targetId: "sub-2",
            name: "Annual Plan",
            role: "subscription",
            unitAmountMinor: 6000,
            billingIntervalMonths: 12,
            freeTrialMonths: 0,
            baselineQuantity: 1,
            incrementalQuantity: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Subscription", "sub-2"),
          },
        ],
      });
      expect(annual36.baseline.totalMinor).toBe(18000);

      const annual13 = calculateTco({
        horizonMonths: 13,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "recurring",
            costId: "sub-annual-13",
            targetKind: "Subscription",
            targetId: "sub-3",
            name: "Annual Plan 13m",
            role: "subscription",
            unitAmountMinor: 6000,
            billingIntervalMonths: 12,
            freeTrialMonths: 0,
            baselineQuantity: 1,
            incrementalQuantity: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Subscription", "sub-3"),
          },
        ],
      });
      expect(annual13.baseline.totalMinor).toBe(12000);
    });

    it("handles missing/invalid billing intervals and explicit zero-cost recurring services", () => {
      const missingInterval = calculateTco({
        horizonMonths: 12,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "recurring",
            costId: "sub-missing",
            targetKind: "Subscription",
            targetId: "sub-missing",
            name: "Missing Interval Plan",
            role: "subscription",
            unitAmountMinor: 800,
            billingIntervalMonths: null,
            freeTrialMonths: 0,
            baselineQuantity: 1,
            incrementalQuantity: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Subscription", "sub-missing"),
          },
        ],
      });
      expect(missingInterval.baseline.status).toBe("incomplete");
      expect(missingInterval.baseline.totalMinor).toBeNull();
      expect(missingInterval.baseline.issues.map((i) => i.code)).toContain(
        "INVALID_BILLING_INTERVAL"
      );

      const invalidInterval = calculateTco({
        horizonMonths: 12,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "recurring",
            costId: "sub-zero-interval",
            targetKind: "Subscription",
            targetId: "sub-zero-interval",
            name: "Invalid Interval Plan",
            role: "subscription",
            unitAmountMinor: 800,
            billingIntervalMonths: 0,
            freeTrialMonths: 0,
            baselineQuantity: 1,
            incrementalQuantity: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Subscription", "sub-zero-interval"),
          },
        ],
      });
      expect(invalidInterval.baseline.status).toBe("incomplete");

      const freeService = calculateTco({
        horizonMonths: 36,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "recurring",
            costId: "sub-free",
            targetKind: "Subscription",
            targetId: "sub-free",
            name: "Free Cloud Tier",
            role: "subscription",
            unitAmountMinor: 0,
            billingIntervalMonths: 1,
            freeTrialMonths: 0,
            baselineQuantity: 1,
            incrementalQuantity: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Subscription", "sub-free"),
          },
        ],
      });
      expect(freeService.baseline.status).toBe("complete");
      expect(freeService.baseline.totalMinor).toBe(0);
    });
  });

  describe("Replacement and consumable schedules (§19 D)", () => {
    it("excludes boundary month H and counts multiple replacement events accurately", () => {
      expect(calculateReplacementEvents(36, 12, 12)).toEqual({
        eventMonths: [12, 24],
        eventCount: 2,
      });
      expect(calculateReplacementEvents(36, 36, 12)).toEqual({
        eventMonths: [],
        eventCount: 0,
      });
      expect(calculateReplacementEvents(36, 6, 12)).toEqual({
        eventMonths: [6, 18, 30],
        eventCount: 3,
      });
      expect(calculateReplacementEvents(36, null, 12)).toBeNull();
      expect(calculateReplacementEvents(36, 12, null)).toBeNull();
    });

    it("handles replacement quantity > 1 and missing replacement schedules", () => {
      const multiQty = calculateTco({
        horizonMonths: 36,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "replacement",
            costId: "rep-bat",
            targetKind: "CostItem",
            targetId: "cost-bat",
            name: "Battery Pack",
            role: "replacement",
            unitAmountMinor: 2400,
            firstReplacementMonth: 12,
            replacementIntervalMonths: 12,
            baselineQuantityPerEvent: 2,
            incrementalQuantityPerEvent: 2,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("CostItem", "cost-bat"),
          },
        ],
      });
      expect(multiQty.baseline.status).toBe("complete");
      expect(multiQty.baseline.totalMinor).toBe(2400 * 2 * 2); // 9600
      expect(multiQty.costBreakdown[0].replacementMonths).toEqual([12, 24]);

      const missingSched = calculateTco({
        horizonMonths: 36,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "replacement",
            costId: "rep-missing",
            targetKind: "CostItem",
            targetId: "cost-missing",
            name: "Unscheduled Consumable",
            role: "replacement",
            unitAmountMinor: 1000,
            firstReplacementMonth: null,
            replacementIntervalMonths: null,
            baselineQuantityPerEvent: 1,
            incrementalQuantityPerEvent: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("CostItem", "cost-missing"),
          },
        ],
      });
      expect(missingSched.baseline.status).toBe("incomplete");
      expect(missingSched.baseline.totalMinor).toBeNull();
      expect(missingSched.baseline.issues.map((i) => i.code)).toContain(
        "MISSING_REPLACEMENT_SCHEDULE"
      );
    });
  });

  describe("Completeness, currency mismatch, and overflow (§19 G)", () => {
    it("evaluates baseline incomplete while incremental complete when unknown-priced hub is owned", () => {
      const res = calculateTco({
        horizonMonths: 36,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "one_time",
            costId: "cam",
            targetKind: "Product",
            targetId: "cam-1",
            name: "Camera",
            role: "purchase",
            unitAmountMinor: 7900,
            baselineQuantity: 1,
            incrementalQuantity: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Product", "cam-1"),
          },
          {
            kind: "unresolved",
            costId: "hub-unknown",
            targetKind: "Product",
            targetId: "hub-1",
            name: "Mystery Hub",
            role: "mandatory_hardware",
            baselineRequired: true,
            incrementalRequired: false,
            alreadyOwnedQuantity: 1,
            issue: createIssue({
              code: "MISSING_PRICE",
              severity: "error",
              message: "Hub price is missing.",
              targetKind: "Product",
              targetId: "hub-1",
            }),
          },
        ],
      });

      expect(res.baseline.status).toBe("incomplete");
      expect(res.baseline.totalMinor).toBeNull();
      expect(res.baseline.knownSubtotalMinor).toBe(7900);

      expect(res.incremental.status).toBe("complete");
      expect(res.incremental.totalMinor).toBe(7900);
      expect(res.incremental.knownSubtotalMinor).toBe(7900);
    });

    it("never aggregates mixed currencies and marks incomplete catalog coverage", () => {
      const mixed = calculateTco({
        horizonMonths: 12,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "one_time",
            costId: "cam-usd",
            targetKind: "Product",
            targetId: "cam-usd",
            name: "Camera",
            role: "purchase",
            unitAmountMinor: 10000,
            baselineQuantity: 1,
            incrementalQuantity: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Product", "cam-usd", "USD"),
          },
          {
            kind: "one_time",
            costId: "hub-eur",
            targetKind: "Product",
            targetId: "hub-eur",
            name: "Euro Hub",
            role: "mandatory_hardware",
            unitAmountMinor: 5000,
            baselineQuantity: 1,
            incrementalQuantity: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Product", "hub-eur", "EUR"),
          },
        ],
      });
      expect(mixed.baseline.status).toBe("currency_mismatch");
      expect(mixed.baseline.totalMinor).toBeNull();
      expect(mixed.baseline.knownSubtotalMinor).toBe(10000);

      const partialCov = calculateTco({
        horizonMonths: 12,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "partial",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "one_time",
            costId: "cam",
            targetKind: "Product",
            targetId: "cam",
            name: "Camera",
            role: "purchase",
            unitAmountMinor: 10000,
            baselineQuantity: 1,
            incrementalQuantity: 1,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Product", "cam"),
          },
        ],
      });
      expect(partialCov.baseline.status).toBe("incomplete");
      expect(partialCov.baseline.issues.map((i) => i.code)).toContain(
        "INCOMPLETE_CATALOG_COVERAGE"
      );
    });

    it("detects integer overflow cleanly", () => {
      const overflow = calculateTco({
        horizonMonths: 12,
        currency: "USD",
        dataClassification: "illustrative",
        catalogCoverage: "complete_illustrative",
        resolverIssues: [],
        selectorIssues: [],
        costItems: [
          {
            kind: "one_time",
            costId: "huge",
            targetKind: "Product",
            targetId: "huge",
            name: "Huge Item",
            role: "purchase",
            unitAmountMinor: Number.MAX_SAFE_INTEGER,
            baselineQuantity: 2,
            incrementalQuantity: 2,
            alreadyOwnedQuantity: 0,
            provenance: makeProvenance("Product", "huge"),
          },
        ],
      });
      expect(overflow.baseline.status).toBe("incomplete");
      expect(overflow.baseline.issues.map((i) => i.code)).toContain(
        "INTEGER_OVERFLOW"
      );
    });
  });
});
