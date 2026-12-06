import type {
  DependencyTargetKind,
  OfferWithDetails,
  PriceObservationNode,
  PriceObservationWithSource,
  SourceNode,
} from "../../graph/types/graph.js";
import { type AnalysisIssue, createIssue } from "./issues.js";
import type { AnalysisMode, CostProvenance } from "./types.js";

export interface PriceSelectionContext {
  currency: string;
  region?: string;
  asOf: string;
  analysisMode?: AnalysisMode;
  maxAgeDays?: number;
  billingPreference?: "monthly" | "annual" | "lowest";
  horizonMonths?: number;
}

export interface ProductOfferSelectionResult {
  status: "selected" | "unresolved";
  errorCode?: "OFFER_NOT_FOUND" | "OFFER_PRODUCT_MISMATCH";
  selectedOfferId: string | null;
  unitAmountMinor: number | null;
  provenance: CostProvenance | null;
  issues: AnalysisIssue[];
}

export interface EntityPriceSelectionResult {
  status: "selected" | "unresolved";
  unitAmountMinor: number | null;
  billingIntervalMonths: number | null;
  provenance: CostProvenance | null;
  issues: AnalysisIssue[];
}

const MS_PER_DAY = 86_400_000;

function pickLatestApplicableObservation(
  observations: PriceObservationWithSource[],
  asOfMs: number
): PriceObservationWithSource | null {
  const applicable = observations.filter((item) => {
    const obsMs = Date.parse(item.observation.observedAt);
    return Number.isFinite(obsMs) && obsMs <= asOfMs;
  });

  if (applicable.length === 0) {
    return null;
  }

  applicable.sort((a, b) => {
    const diff = Date.parse(b.observation.observedAt) - Date.parse(a.observation.observedAt);
    if (diff !== 0) return diff;
    return a.observation.observationId.localeCompare(b.observation.observationId);
  });

  return applicable[0];
}

function validateObservation(params: {
  targetKind: DependencyTargetKind;
  targetId: string;
  offerId: string | null;
  obs: PriceObservationNode;
  source: SourceNode;
  context: PriceSelectionContext;
  asOfMs: number;
}): AnalysisIssue | null {
  const { targetKind, targetId, offerId, obs, context, asOfMs } = params;
  const maxAgeDays = context.maxAgeDays ?? 30;
  const analysisMode = context.analysisMode ?? "illustrative";

  if (!Number.isSafeInteger(obs.amountMinor) || obs.amountMinor < 0) {
    return createIssue({
      code: "INVALID_PRICE_AMOUNT",
      severity: "error",
      message: `PriceObservation '${obs.observationId}' has invalid amountMinor=${String(
        obs.amountMinor
      )}.`,
      targetKind,
      targetId,
      offerId: offerId ?? undefined,
      observationId: obs.observationId,
    });
  }

  if (obs.currency !== context.currency) {
    return createIssue({
      code: "CURRENCY_MISMATCH",
      severity: "error",
      message: `PriceObservation '${obs.observationId}' currency '${obs.currency}' does not match requested '${context.currency}'.`,
      targetKind,
      targetId,
      offerId: offerId ?? undefined,
      observationId: obs.observationId,
    });
  }

  if (context.region && obs.region !== context.region) {
    return createIssue({
      code: "REGION_MISMATCH",
      severity: "error",
      message: `PriceObservation '${obs.observationId}' region '${obs.region}' does not match requested '${context.region}'.`,
      targetKind,
      targetId,
      offerId: offerId ?? undefined,
      observationId: obs.observationId,
    });
  }

  if (obs.validUntil !== null) {
    const validUntilMs = Date.parse(obs.validUntil);
    if (!Number.isFinite(validUntilMs) || asOfMs > validUntilMs) {
      return createIssue({
        code: "EXPIRED_PRICE",
        severity: "error",
        message: `PriceObservation '${obs.observationId}' expired at '${obs.validUntil}'.`,
        targetKind,
        targetId,
        offerId: offerId ?? undefined,
        observationId: obs.observationId,
      });
    }
  } else if (obs.dataClassification === "verified") {
    const obsMs = Date.parse(obs.observedAt);
    if (asOfMs - obsMs > maxAgeDays * MS_PER_DAY) {
      return createIssue({
        code: "EXPIRED_PRICE",
        severity: "error",
        message: `Verified PriceObservation '${obs.observationId}' exceeds max age of ${maxAgeDays} days.`,
        targetKind,
        targetId,
        offerId: offerId ?? undefined,
        observationId: obs.observationId,
      });
    }
  }

  if (analysisMode === "verified" && obs.dataClassification === "illustrative") {
    return createIssue({
      code: "MISSING_PRICE",
      severity: "error",
      message: `Only illustrative PriceObservation '${obs.observationId}' exists for '${targetId}' in verified analysis mode.`,
      targetKind,
      targetId,
      offerId: offerId ?? undefined,
      observationId: obs.observationId,
    });
  }

  return null;
}

export function selectProductOfferPrice(params: {
  productId: string;
  offers: OfferWithDetails[];
  requestedOfferId?: string;
  dependencyAssertionId?: string | null;
  context: PriceSelectionContext;
}): ProductOfferSelectionResult {
  const {
    productId,
    offers,
    requestedOfferId,
    dependencyAssertionId = null,
    context,
  } = params;

  const asOfMs = Date.parse(context.asOf);
  if (!Number.isFinite(asOfMs)) {
    throw new RangeError(`Invalid asOf timestamp: ${context.asOf}`);
  }

  if (requestedOfferId) {
    const exact = offers.find((o) => o.offer.offerId === requestedOfferId);
    if (!exact) {
      return {
        status: "unresolved",
        errorCode: "OFFER_PRODUCT_MISMATCH",
        selectedOfferId: requestedOfferId,
        unitAmountMinor: null,
        provenance: null,
        issues: [
          createIssue({
            code: "MISSING_PRICE",
            severity: "error",
            message: `Offer '${requestedOfferId}' does not belong to product '${productId}'.`,
            targetKind: "Product",
            targetId: productId,
            offerId: requestedOfferId,
          }),
        ],
      };
    }

    if (
      exact.offer.availability !== "in_stock" &&
      exact.offer.availability !== "reference_msrp"
    ) {
      return {
        status: "unresolved",
        selectedOfferId: exact.offer.offerId,
        unitAmountMinor: null,
        provenance: null,
        issues: [
          createIssue({
            code: "UNAVAILABLE_OFFER",
            severity: "error",
            message: `Selected offer '${exact.offer.offerId}' is unavailable (${exact.offer.availability}).`,
            targetKind: "Product",
            targetId: productId,
            offerId: exact.offer.offerId,
          }),
        ],
      };
    }

    if (context.region && exact.offer.region !== context.region) {
      return {
        status: "unresolved",
        selectedOfferId: exact.offer.offerId,
        unitAmountMinor: null,
        provenance: null,
        issues: [
          createIssue({
            code: "REGION_MISMATCH",
            severity: "error",
            message: `Selected offer '${exact.offer.offerId}' region '${exact.offer.region}' does not match '${context.region}'.`,
            targetKind: "Product",
            targetId: productId,
            offerId: exact.offer.offerId,
          }),
        ],
      };
    }

    const latest = pickLatestApplicableObservation(exact.priceObservations, asOfMs);
    if (!latest) {
      return {
        status: "unresolved",
        selectedOfferId: exact.offer.offerId,
        unitAmountMinor: null,
        provenance: null,
        issues: [
          createIssue({
            code: "MISSING_PRICE",
            severity: "error",
            message: `Selected offer '${exact.offer.offerId}' has no price observation on or before '${context.asOf}'.`,
            targetKind: "Product",
            targetId: productId,
            offerId: exact.offer.offerId,
          }),
        ],
      };
    }

    const validationIssue = validateObservation({
      targetKind: "Product",
      targetId: productId,
      offerId: exact.offer.offerId,
      obs: latest.observation,
      source: latest.source,
      context,
      asOfMs,
    });
    if (validationIssue) {
      return {
        status: "unresolved",
        selectedOfferId: exact.offer.offerId,
        unitAmountMinor: null,
        provenance: null,
        issues: [validationIssue],
      };
    }

    const exactIssues: AnalysisIssue[] = [];
    if (exact.offer.availability === "reference_msrp") {
      exactIssues.push(
        createIssue({
          code: "REFERENCE_PRICE_UNVERIFIED_AVAILABILITY",
          severity: "warning",
          message: `Offer '${exact.offer.offerId}' uses official reference MSRP (${latest.observation.amountMinor} ${latest.observation.currency}) without live merchant stock verification.`,
          targetKind: "Product",
          targetId: productId,
          offerId: exact.offer.offerId,
          observationId: latest.observation.observationId,
        })
      );
    }

    return {
      status: "selected",
      selectedOfferId: exact.offer.offerId,
      unitAmountMinor: latest.observation.amountMinor,
      provenance: {
        targetKind: "Product",
        targetId: productId,
        dependencyAssertionId,
        offerId: exact.offer.offerId,
        observationId: latest.observation.observationId,
        sourceIds: [latest.source.sourceId],
        sourceUrls: [latest.source.url],
        observedAt: latest.observation.observedAt,
        currency: latest.observation.currency,
        dataClassification: latest.observation.dataClassification,
      },
      issues: exactIssues,
    };
  }

  // Evaluate all offers for the product and choose lowest eligible price with offerId tie-breaker.
  const eligible: Array<{
    offerId: string;
    availability: string;
    obs: PriceObservationNode;
    source: SourceNode;
  }> = [];
  const rejectionIssues: AnalysisIssue[] = [];

  for (const candidate of offers) {
    if (
      candidate.offer.availability !== "in_stock" &&
      candidate.offer.availability !== "reference_msrp"
    ) {
      rejectionIssues.push(
        createIssue({
          code: "UNAVAILABLE_OFFER",
          severity: "warning",
          message: `Offer '${candidate.offer.offerId}' skipped (${candidate.offer.availability}).`,
          targetKind: "Product",
          targetId: productId,
          offerId: candidate.offer.offerId,
        })
      );
      continue;
    }

    if (context.region && candidate.offer.region !== context.region) {
      rejectionIssues.push(
        createIssue({
          code: "REGION_MISMATCH",
          severity: "warning",
          message: `Offer '${candidate.offer.offerId}' region '${candidate.offer.region}' does not match '${context.region}'.`,
          targetKind: "Product",
          targetId: productId,
          offerId: candidate.offer.offerId,
        })
      );
      continue;
    }

    const latest = pickLatestApplicableObservation(candidate.priceObservations, asOfMs);
    if (!latest) {
      rejectionIssues.push(
        createIssue({
          code: "MISSING_PRICE",
          severity: "warning",
          message: `Offer '${candidate.offer.offerId}' has no price observation on or before '${context.asOf}'.`,
          targetKind: "Product",
          targetId: productId,
          offerId: candidate.offer.offerId,
        })
      );
      continue;
    }

    const validationIssue = validateObservation({
      targetKind: "Product",
      targetId: productId,
      offerId: candidate.offer.offerId,
      obs: latest.observation,
      source: latest.source,
      context,
      asOfMs,
    });
    if (validationIssue) {
      rejectionIssues.push(validationIssue);
      continue;
    }

    eligible.push({
      offerId: candidate.offer.offerId,
      availability: candidate.offer.availability,
      obs: latest.observation,
      source: latest.source,
    });
  }

  if (eligible.length === 0) {
    if (offers.length === 0) {
      return {
        status: "unresolved",
        selectedOfferId: null,
        unitAmountMinor: null,
        provenance: null,
        issues: [
          createIssue({
            code: "MISSING_PRICE",
            severity: "error",
            message: `Product '${productId}' has no offers.`,
            targetKind: "Product",
            targetId: productId,
          }),
        ],
      };
    }

    // Preserve most informative error (e.g., CURRENCY_MISMATCH or EXPIRED_PRICE) as error severity.
    const primary = rejectionIssues[0] ?? createIssue({
      code: "MISSING_PRICE",
      severity: "error",
      message: `No eligible offer price found for product '${productId}'.`,
      targetKind: "Product",
      targetId: productId,
    });

    return {
      status: "unresolved",
      selectedOfferId: null,
      unitAmountMinor: null,
      provenance: null,
      issues: [{ ...primary, severity: "error" }],
    };
  }

  eligible.sort((a, b) => {
    const priceDiff = a.obs.amountMinor - b.obs.amountMinor;
    if (priceDiff !== 0) return priceDiff;
    return a.offerId.localeCompare(b.offerId);
  });

  const winner = eligible[0];
  const winnerIssues: AnalysisIssue[] = [];
  if (winner.availability === "reference_msrp") {
    winnerIssues.push(
      createIssue({
        code: "REFERENCE_PRICE_UNVERIFIED_AVAILABILITY",
        severity: "warning",
        message: `Offer '${winner.offerId}' uses official reference MSRP (${winner.obs.amountMinor} ${winner.obs.currency}) without live merchant stock verification.`,
        targetKind: "Product",
        targetId: productId,
        offerId: winner.offerId,
        observationId: winner.obs.observationId,
      })
    );
  }
  return {
    status: "selected",
    selectedOfferId: winner.offerId,
    unitAmountMinor: winner.obs.amountMinor,
    provenance: {
      targetKind: "Product",
      targetId: productId,
      dependencyAssertionId,
      offerId: winner.offerId,
      observationId: winner.obs.observationId,
      sourceIds: [winner.source.sourceId],
      sourceUrls: [winner.source.url],
      observedAt: winner.obs.observedAt,
      currency: winner.obs.currency,
      dataClassification: winner.obs.dataClassification,
    },
    issues: winnerIssues,
  };
}

export function selectEntityPrice(params: {
  targetKind: "Subscription" | "CostItem";
  targetId: string;
  observations: PriceObservationWithSource[];
  dependencyAssertionId?: string | null;
  context: PriceSelectionContext;
}): EntityPriceSelectionResult {
  const {
    targetKind,
    targetId,
    observations,
    dependencyAssertionId = null,
    context,
  } = params;

  const asOfMs = Date.parse(context.asOf);
  if (!Number.isFinite(asOfMs)) {
    throw new RangeError(`Invalid asOf timestamp: ${context.asOf}`);
  }

  let latest: PriceObservationWithSource | null = null;
  if (targetKind === "Subscription") {
    const applicable = observations.filter((item) => {
      const obsMs = Date.parse(item.observation.observedAt);
      return Number.isFinite(obsMs) && obsMs <= asOfMs;
    });
    if (applicable.length > 0) {
      // Group by billingIntervalMonths so monthly and annual plans do not shadow each other
      const byInterval = new Map<number, PriceObservationWithSource[]>();
      for (const item of applicable) {
        const interval = item.observation.billingIntervalMonths ?? 1;
        const list = byInterval.get(interval) ?? [];
        list.push(item);
        byInterval.set(interval, list);
      }

      const candidates: Array<{
        interval: number;
        item: PriceObservationWithSource;
        estimatedTotal: number;
      }> = [];

      const horizon = context.horizonMonths ?? 12;
      for (const [interval, list] of byInterval.entries()) {
        const picked = pickLatestApplicableObservation(list, asOfMs);
        if (!picked) continue;
        const issue = validateObservation({
          targetKind,
          targetId,
          offerId: null,
          obs: picked.observation,
          source: picked.source,
          context,
          asOfMs,
        });
        if (issue) continue;
        const charges = horizon === 0 ? 0 : Math.ceil(horizon / Math.max(1, interval));
        candidates.push({
          interval,
          item: picked,
          estimatedTotal: picked.observation.amountMinor * charges,
        });
      }

      if (candidates.length > 0) {
        const pref = context.billingPreference ?? "monthly";
        if (pref === "monthly") {
          const monthly = candidates.find((c) => c.interval === 1);
          if (monthly) latest = monthly.item;
        } else if (pref === "annual") {
          const annual = candidates.find((c) => c.interval === 12);
          if (annual) latest = annual.item;
        }
        if (!latest) {
          candidates.sort((a, b) => {
            const diff = a.estimatedTotal - b.estimatedTotal;
            if (diff !== 0) return diff;
            if (a.interval !== b.interval) return a.interval - b.interval;
            return a.item.observation.observationId.localeCompare(
              b.item.observation.observationId
            );
          });
          latest = candidates[0].item;
        }
      } else {
        latest = pickLatestApplicableObservation(observations, asOfMs);
      }
    }
  } else {
    latest = pickLatestApplicableObservation(observations, asOfMs);
  }
  if (!latest) {
    return {
      status: "unresolved",
      unitAmountMinor: null,
      billingIntervalMonths: null,
      provenance: null,
      issues: [
        createIssue({
          code: "MISSING_PRICE",
          severity: "error",
          message: `${targetKind} '${targetId}' has no price observation on or before '${context.asOf}'.`,
          targetKind,
          targetId,
        }),
      ],
    };
  }

  const validationIssue = validateObservation({
    targetKind,
    targetId,
    offerId: null,
    obs: latest.observation,
    source: latest.source,
    context,
    asOfMs,
  });
  if (validationIssue) {
    return {
      status: "unresolved",
      unitAmountMinor: null,
      billingIntervalMonths: null,
      provenance: null,
      issues: [validationIssue],
    };
  }

  if (targetKind === "Subscription") {
    const interval = latest.observation.billingIntervalMonths;
    if (interval === null || !Number.isSafeInteger(interval) || interval < 1) {
      return {
        status: "unresolved",
        unitAmountMinor: null,
        billingIntervalMonths: null,
        provenance: null,
        issues: [
          createIssue({
            code: "INVALID_BILLING_INTERVAL",
            severity: "error",
            message: `Subscription '${targetId}' observation '${latest.observation.observationId}' is missing a valid positive billingIntervalMonths.`,
            targetKind,
            targetId,
            observationId: latest.observation.observationId,
          }),
        ],
      };
    }
  }

  return {
    status: "selected",
    unitAmountMinor: latest.observation.amountMinor,
    billingIntervalMonths: latest.observation.billingIntervalMonths,
    provenance: {
      targetKind,
      targetId,
      dependencyAssertionId,
      offerId: null,
      observationId: latest.observation.observationId,
      sourceIds: [latest.source.sourceId],
      sourceUrls: [latest.source.url],
      observedAt: latest.observation.observedAt,
      currency: latest.observation.currency,
      dataClassification: latest.observation.dataClassification,
    },
    issues: [],
  };
}
