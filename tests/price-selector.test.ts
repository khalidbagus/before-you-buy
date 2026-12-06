import { describe, expect, it } from "vitest";
import {
  selectEntityPrice,
  selectProductOfferPrice,
} from "../src/domain/ownership/price-selector.js";
import type {
  OfferWithDetails,
  PriceObservationWithSource,
} from "../src/graph/types/graph.js";

function makeOffer(params: {
  offerId: string;
  availability?: string;
  region?: string;
  observations: Array<{
    observationId: string;
    amountMinor: number;
    observedAt: string;
    validUntil?: string | null;
    currency?: string;
    region?: string;
    dataClassification?: "illustrative" | "verified";
  }>;
}): OfferWithDetails {
  return {
    offer: {
      offerId: params.offerId,
      sellerSku: `SKU-${params.offerId}`,
      productUrl: null,
      region: params.region ?? "US",
      availability: params.availability ?? "in_stock",
      condition: "new",
      dataClassification: "illustrative",
    },
    merchant: {
      merchantId: `m-${params.offerId}`,
      name: `Merchant ${params.offerId}`,
      domain: null,
      region: params.region ?? "US",
      dataClassification: "illustrative",
    },
    priceObservations: params.observations.map((o) => ({
      observation: {
        observationId: o.observationId,
        amountMinor: o.amountMinor,
        currency: o.currency ?? "USD",
        priceType: "one_time",
        billingIntervalMonths: null,
        observedAt: o.observedAt,
        validUntil: o.validUntil ?? null,
        region: o.region ?? params.region ?? "US",
        taxIncluded: false,
        dataClassification: o.dataClassification ?? "illustrative",
      },
      source: {
        sourceId: "src-1",
        url: null,
        publisher: "Demo",
        sourceType: "synthetic_demo",
        title: "Demo",
        publishedAt: null,
        retrievedAt: o.observedAt,
        contentHash: null,
        dataClassification: o.dataClassification ?? "illustrative",
      },
    })),
  };
}

describe("Price Selector (§19 F)", () => {
  const baseContext = {
    currency: "USD",
    region: "US",
    asOf: "2026-12-05T12:00:00Z",
    analysisMode: "illustrative" as const,
    maxAgeDays: 30,
  };

  it("picks lowest eligible offer, uses offerId tie-breaker, and preserves provenance", () => {
    const offers = [
      makeOffer({
        offerId: "offer-b",
        observations: [{ observationId: "ob-b", amountMinor: 7900, observedAt: "2026-12-01T00:00:00Z" }],
      }),
      makeOffer({
        offerId: "offer-a",
        observations: [{ observationId: "ob-a", amountMinor: 7900, observedAt: "2026-12-01T00:00:00Z" }],
      }),
      makeOffer({
        offerId: "offer-c",
        observations: [{ observationId: "ob-c", amountMinor: 8400, observedAt: "2026-12-01T00:00:00Z" }],
      }),
    ];

    const res = selectProductOfferPrice({
      productId: "prod-1",
      offers,
      context: baseContext,
    });
    expect(res.status).toBe("selected");
    expect(res.selectedOfferId).toBe("offer-a");
    expect(res.unitAmountMinor).toBe(7900);
    expect(res.provenance?.sourceIds).toEqual(["src-1"]);
    expect(res.provenance?.sourceUrls).toEqual([null]);
  });

  it("ignores historical cheaper observation and excludes future-dated observations", () => {
    const offers = [
      makeOffer({
        offerId: "offer-1",
        observations: [
          { observationId: "obs-old-cheap", amountMinor: 5000, observedAt: "2026-11-01T00:00:00Z" },
          { observationId: "obs-current", amountMinor: 7900, observedAt: "2026-12-05T00:00:00Z" },
          { observationId: "obs-future", amountMinor: 4000, observedAt: "2026-12-10T00:00:00Z" },
        ],
      }),
    ];

    const res = selectProductOfferPrice({
      productId: "prod-1",
      offers,
      context: baseContext,
    });
    expect(res.status).toBe("selected");
    expect(res.unitAmountMinor).toBe(7900);
    expect(res.provenance?.observationId).toBe("obs-current");
  });

  it("does not silently resurrect older price when latest observation is expired", () => {
    const offers = [
      makeOffer({
        offerId: "offer-1",
        observations: [
          { observationId: "obs-old", amountMinor: 7000, observedAt: "2026-11-01T00:00:00Z" },
          {
            observationId: "obs-latest-expired",
            amountMinor: 7900,
            observedAt: "2026-12-01T00:00:00Z",
            validUntil: "2026-12-04T00:00:00Z",
          },
        ],
      }),
    ];

    const res = selectProductOfferPrice({
      productId: "prod-1",
      offers,
      context: baseContext,
    });
    expect(res.status).toBe("unresolved");
    expect(res.issues[0].code).toBe("EXPIRED_PRICE");
  });

  it("handles explicit offer selection, invalid offer association, unavailable, region, and currency mismatch", () => {
    const offers = [
      makeOffer({
        offerId: "offer-1",
        availability: "out_of_stock",
        observations: [{ observationId: "o1", amountMinor: 7900, observedAt: "2026-12-01T00:00:00Z" }],
      }),
      makeOffer({
        offerId: "offer-2",
        region: "EU",
        observations: [{ observationId: "o2", amountMinor: 7900, observedAt: "2026-12-01T00:00:00Z", currency: "EUR" }],
      }),
    ];

    const mismatch = selectProductOfferPrice({
      productId: "prod-1",
      offers,
      requestedOfferId: "offer-other",
      context: baseContext,
    });
    expect(mismatch.errorCode).toBe("OFFER_PRODUCT_MISMATCH");

    const unavail = selectProductOfferPrice({
      productId: "prod-1",
      offers,
      requestedOfferId: "offer-1",
      context: baseContext,
    });
    expect(unavail.issues[0].code).toBe("UNAVAILABLE_OFFER");

    const regionWrong = selectProductOfferPrice({
      productId: "prod-1",
      offers,
      requestedOfferId: "offer-2",
      context: baseContext,
    });
    expect(regionWrong.issues[0].code).toBe("REGION_MISMATCH");

    const currencyWrong = selectProductOfferPrice({
      productId: "prod-1",
      offers: [
        makeOffer({
          offerId: "offer-eur",
          region: "US",
          observations: [{ observationId: "o-eur", amountMinor: 7900, observedAt: "2026-12-01T00:00:00Z", currency: "EUR" }],
        }),
      ],
      context: baseContext,
    });
    expect(currencyWrong.issues[0].code).toBe("CURRENCY_MISMATCH");
  });

  it("accepts explicit zero price, rejects negative price, and enforces verified freshness maxAgeDays", () => {
    const zeroRes = selectEntityPrice({
      targetKind: "CostItem",
      targetId: "cost-free",
      observations: [
        {
          observation: {
            observationId: "o-zero",
            amountMinor: 0,
            currency: "USD",
            priceType: "one_time",
            billingIntervalMonths: null,
            observedAt: "2026-12-01T00:00:00Z",
            validUntil: null,
            region: "US",
            taxIncluded: false,
            dataClassification: "illustrative",
          },
          source: {
            sourceId: "src-1",
            url: null,
            publisher: "Demo",
            sourceType: "synthetic_demo",
            title: "Demo",
            publishedAt: null,
            retrievedAt: "2026-12-01T00:00:00Z",
            contentHash: null,
            dataClassification: "illustrative",
          },
        },
      ],
      context: baseContext,
    });
    expect(zeroRes.status).toBe("selected");
    expect(zeroRes.unitAmountMinor).toBe(0);

    const negObs: PriceObservationWithSource[] = [
      {
        observation: {
          observationId: "o-neg",
          amountMinor: -100,
          currency: "USD",
          priceType: "one_time",
          billingIntervalMonths: null,
          observedAt: "2026-12-01T00:00:00Z",
          validUntil: null,
          region: "US",
          taxIncluded: false,
          dataClassification: "illustrative",
        },
        source: {
          sourceId: "src-1",
          url: null,
          publisher: "Demo",
          sourceType: "synthetic_demo",
          title: "Demo",
          publishedAt: null,
          retrievedAt: "2026-12-01T00:00:00Z",
          contentHash: null,
          dataClassification: "illustrative",
        },
      },
    ];
    const negRes = selectEntityPrice({
      targetKind: "CostItem",
      targetId: "cost-neg",
      observations: negObs,
      context: baseContext,
    });
    expect(negRes.status).toBe("unresolved");
    expect(negRes.issues[0].code).toBe("INVALID_PRICE_AMOUNT");

    const staleVerified = selectEntityPrice({
      targetKind: "CostItem",
      targetId: "cost-stale",
      observations: [
        {
          observation: {
            observationId: "o-stale",
            amountMinor: 1500,
            currency: "USD",
            priceType: "one_time",
            billingIntervalMonths: null,
            observedAt: "2026-09-01T00:00:00Z",
            validUntil: null,
            region: "US",
            taxIncluded: false,
            dataClassification: "verified",
          },
          source: {
            sourceId: "src-v",
            url: null,
            publisher: "Verified",
            sourceType: "retailer_listing",
            title: "Verified",
            publishedAt: null,
            retrievedAt: "2026-09-01T00:00:00Z",
            contentHash: null,
            dataClassification: "verified",
          },
        },
      ],
      context: { ...baseContext, analysisMode: "verified", maxAgeDays: 30 },
    });
    expect(staleVerified.status).toBe("unresolved");
    expect(staleVerified.issues[0].code).toBe("EXPIRED_PRICE");
  });
});
