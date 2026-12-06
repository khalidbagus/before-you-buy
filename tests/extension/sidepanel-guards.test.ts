import { describe, expect, it } from "vitest";
import { ScenarioGuardController } from "../../extension/src/state/scenario-guard";
import {
  INITIAL_CAPTURE_SESSION,
  validateCaptureSessionState,
} from "../../extension/src/state/session";

describe("M8-W6 Side-Panel Scenario Guards & Storage Validation", () => {
  it("1. Invalidates pending capture resolution and advisor when identity is edited", () => {
    const guard = new ScenarioGuardController();
    const capSeq = guard.beginCaptureResolution();
    const advSeq = guard.beginAdvisorRequest();

    expect(guard.isCaptureCurrent(capSeq)).toBe(true);
    expect(guard.isAdvisorCurrent(advSeq)).toBe(true);

    // User edits product name / price while resolution is in flight
    guard.invalidateAll();

    expect(guard.isCaptureCurrent(capSeq)).toBe(false);
    expect(guard.isAdvisorCurrent(advSeq)).toBe(false);
  });

  it("2. Invalidates pending advisor across horizon, setup, and pricing-mode changes without dropping capture", () => {
    const guard = new ScenarioGuardController();
    const capSeq = guard.beginCaptureResolution();
    const adv1 = guard.beginAdvisorRequest();

    // Horizon 36m -> 12m
    guard.invalidateAdvisor();
    expect(guard.isAdvisorCurrent(adv1)).toBe(false);
    expect(guard.isCaptureCurrent(capSeq)).toBe(true);

    // Setup changed
    const adv2 = guard.beginAdvisorRequest();
    guard.invalidateAdvisor();
    expect(guard.isAdvisorCurrent(adv2)).toBe(false);

    // Captured <-> Catalog pricing mode toggled
    const adv3 = guard.beginAdvisorRequest();
    guard.invalidateAdvisor();
    expect(guard.isAdvisorCurrent(adv3)).toBe(false);
  });

  it("3. Invalidates capture and advisor on new capture or runtime generation recovery", () => {
    const guard = new ScenarioGuardController();
    expect(guard.syncRuntimeGeneration(1)).toBe(false);

    const capSeq = guard.beginCaptureResolution();
    const advSeq = guard.beginAdvisorRequest();

    // Runtime restarts (generation 1 -> 2)
    expect(guard.syncRuntimeGeneration(2)).toBe(true);
    expect(guard.isCaptureCurrent(capSeq)).toBe(false);
    expect(guard.isAdvisorCurrent(advSeq)).toBe(false);
  });

  it("4. Validates nested extraction/variant/offer structures and sanitizes nested offerUrls", () => {
    const validated = validateCaptureSessionState({
      status: "captured",
      captureId: "cap-12345678",
      tabId: 5,
      pageUrl: "https://shop.example.com/cam?token=abc&utm_source=test&sku=1",
      updatedAt: "2026-12-06T12:00:00.000Z",
      errorMessage: null,
      extraction: {
        status: "ok",
        pageUrl: "https://shop.example.com/cam?session=xyz",
        candidate: {
          pageUrl: "https://shop.example.com/cam?api_key=secret",
          capturedAt: "2026-12-06T12:00:00.000Z",
          extractionMethod: "json_ld",
          product: {
            name: "CloudCam Lite",
            brand: "CloudCam",
            manufacturer: "CloudCam",
            model: "CC-LITE",
            mpn: "CC-LITE",
            gtin: null,
            sku: "CC-LITE",
            variant: null,
          },
          offer: {
            amountMinor: 7500,
            currency: "USD",
            rawPriceText: "$75",
            availability: "InStock",
            sellerName: "Shop",
            offerUrl: "https://shop.example.com/buy?auth=12345&ref=aff",
          },
          fieldSources: { name: "json_ld" },
          userEditedFields: [],
          warnings: [],
        },
        variantOptions: [
          {
            name: "CloudCam Lite Black",
            brand: "CloudCam",
            manufacturer: null,
            model: "CC-LITE-B",
            mpn: null,
            gtin: null,
            sku: null,
            variant: "Black",
            offers: [
              {
                amountMinor: 7500,
                currency: "USD",
                rawPriceText: "$75",
                availability: "InStock",
                sellerName: "Shop",
                offerUrl: "https://shop.example.com/black?code=oauth",
              },
            ],
          },
        ],
        offerOptions: [
          {
            amountMinor: 7900,
            currency: "USD",
            rawPriceText: "$79",
            availability: "InStock",
            sellerName: "AltShop",
            offerUrl: "https://shop.example.com/alt?password=bad",
          },
        ],
        warnings: [],
      },
    });

    expect(validated.status).toBe("captured");
    expect(validated.pageUrl).toBe("https://shop.example.com/cam?sku=1");
    expect(validated.extraction?.pageUrl).toBe("https://shop.example.com/cam");
    expect(validated.extraction?.candidate?.offer.offerUrl).toBe(
      "https://shop.example.com/buy"
    );
    expect(validated.extraction?.variantOptions[0]?.offers[0]?.offerUrl).toBe(
      "https://shop.example.com/black"
    );
    expect(validated.extraction?.offerOptions[0]?.offerUrl).toBe(
      "https://shop.example.com/alt"
    );

    // Malformed payload falls back safely to INITIAL_CAPTURE_SESSION
    const malformed = validateCaptureSessionState({
      status: "captured",
      updatedAt: "2026-12-06T12:00:00.000Z",
      extraction: { status: "ok", unexpected: true },
    });
    expect(malformed).toEqual(INITIAL_CAPTURE_SESSION);
  });
});
