import { describe, expect, it } from "vitest";
import {
  beginCaptureAttempt,
  handleExtractionMessage,
  invalidateOnNavigation,
  invalidateOnTabClosed,
  invalidateOnTabSwitch,
} from "../../extension/src/capture/capture-router";
import { sanitizePageUrl } from "../../extension/src/capture/extract-product";
import { INITIAL_CAPTURE_SESSION } from "../../extension/src/state/session";

function makeOutcome(pageUrl: string, name: string, amountMinor = 7900) {
  return {
    status: "ok" as const,
    pageUrl,
    candidate: {
      pageUrl,
      capturedAt: "2026-12-06T00:00:00Z",
      extractionMethod: "json_ld" as const,
      product: {
        name,
        brand: "FictionalSense",
        manufacturer: "FictionalSense",
        model: "CCL-100",
        mpn: null,
        gtin: null,
        sku: null,
        variant: null,
      },
      offer: {
        amountMinor,
        currency: "USD",
        rawPriceText: `$${amountMinor / 100}`,
        availability: "in_stock",
        sellerName: "Shop",
        offerUrl: pageUrl,
      },
      fieldSources: { name: "json_ld" as const },
      userEditedFields: [],
      warnings: [],
    },
    variantOptions: [],
    offerOptions: [],
    warnings: [],
  };
}

describe("M8-W5 Capture-Attempt Integrity & Privacy (Phase B & E)", () => {
  it("B5: Capture A starts -> Capture B starts -> B succeeds -> late A is rejected and B remains current", () => {
    const attemptA = beginCaptureAttempt({
      tabId: 10,
      windowId: 1,
      pageUrl: "https://shop.test/cam-a",
    });
    const attemptB = beginCaptureAttempt({
      tabId: 10,
      windowId: 1,
      pageUrl: "https://shop.test/cam-b",
    });
    expect(attemptA.captureId).not.toBe(attemptB.captureId);

    const resB = handleExtractionMessage({
      rawMessage: {
        type: "BYB_EXTRACTION_RESULT",
        captureId: attemptB.captureId,
        payload: makeOutcome("https://shop.test/cam-b", "Cam B", 7500),
      },
      sender: { tabId: 10, windowId: 1 },
      activeAttempt: attemptB,
    });
    expect(resB.accepted).toBe(true);
    expect(resB.nextSession?.extraction?.candidate?.product.name).toBe("Cam B");

    // Late A arrives after B succeeded -> rejected cleanly
    const resLateA = handleExtractionMessage({
      rawMessage: {
        type: "BYB_EXTRACTION_RESULT",
        captureId: attemptA.captureId,
        payload: makeOutcome("https://shop.test/cam-a", "Cam A", 9900),
      },
      sender: { tabId: 10, windowId: 1 },
      activeAttempt: resB.nextAttempt,
    });
    expect(resLateA.accepted).toBe(false);
  });

  it("B5: rejects wrong tab, malformed payload, malformed error, and document mismatch", () => {
    const attempt = beginCaptureAttempt({
      tabId: 20,
      windowId: 2,
      pageUrl: "https://shop.test/cloudcam",
    });

    // Wrong tab
    const wrongTab = handleExtractionMessage({
      rawMessage: {
        type: "BYB_EXTRACTION_RESULT",
        captureId: attempt.captureId,
        payload: makeOutcome("https://shop.test/cloudcam", "CloudCam"),
      },
      sender: { tabId: 99, windowId: 2 },
      activeAttempt: attempt,
    });
    expect(wrongTab.accepted).toBe(false);
    expect(wrongTab.reason).toBe("SENDER_TAB_MISMATCH");

    // Malformed payload
    const malformed = handleExtractionMessage({
      rawMessage: {
        type: "BYB_EXTRACTION_RESULT",
        captureId: attempt.captureId,
        payload: { status: "ok" },
      },
      sender: { tabId: 20, windowId: 2 },
      activeAttempt: attempt,
    });
    expect(malformed.accepted).toBe(false);
    expect(malformed.reason).toBe("MALFORMED_EXTRACTION_MESSAGE");

    // Malformed error cannot overwrite
    const badError = handleExtractionMessage({
      rawMessage: {
        type: "BYB_EXTRACTION_ERROR",
        captureId: attempt.captureId,
        errorMessage: "",
      },
      sender: { tabId: 20, windowId: 2 },
      activeAttempt: attempt,
    });
    expect(badError.accepted).toBe(false);

    // Document mismatch
    const wrongDoc = handleExtractionMessage({
      rawMessage: {
        type: "BYB_EXTRACTION_RESULT",
        captureId: attempt.captureId,
        payload: makeOutcome("https://shop.test/other-product", "Other"),
      },
      sender: { tabId: 20, windowId: 2 },
      activeAttempt: attempt,
    });
    expect(wrongDoc.accepted).toBe(false);
    expect(wrongDoc.reason).toBe("DOCUMENT_IDENTITY_MISMATCH");
  });

  it("B5: navigation, tab switch, and tab closure invalidate active attempts and mark stale_navigation", () => {
    const attempt = beginCaptureAttempt({
      tabId: 30,
      windowId: 1,
      pageUrl: "https://shop.test/cam",
    });
    const accepted = handleExtractionMessage({
      rawMessage: {
        type: "BYB_EXTRACTION_RESULT",
        captureId: attempt.captureId,
        payload: makeOutcome("https://shop.test/cam", "CloudCam"),
      },
      sender: { tabId: 30, windowId: 1 },
      activeAttempt: attempt,
    });
    expect(accepted.nextSession?.status).toBe("captured");

    const nav = invalidateOnNavigation({
      tabId: 30,
      newUrl: "https://shop.test/next",
      activeAttempt: attempt,
      currentSession: accepted.nextSession ?? INITIAL_CAPTURE_SESSION,
    });
    expect(nav.nextAttempt?.valid).toBe(false);
    expect(nav.nextSession?.status).toBe("stale_navigation");
    expect(nav.nextSession?.extraction).toBeNull();

    const switched = invalidateOnTabSwitch({
      activeTabId: 31,
      activeAttempt: attempt,
      currentSession: accepted.nextSession ?? INITIAL_CAPTURE_SESSION,
    });
    expect(switched.nextAttempt?.valid).toBe(false);
    expect(switched.nextSession?.status).toBe("stale_navigation");

    const closed = invalidateOnTabClosed({
      closedTabId: 30,
      activeAttempt: attempt,
      currentSession: accepted.nextSession ?? INITIAL_CAPTURE_SESSION,
    });
    expect(closed.nextAttempt?.valid).toBe(false);
    expect(closed.nextSession?.status).toBe("stale_navigation");
  });

  it("Phase E: sanitizePageUrl strips credentials, hash, tracking params, and sensitive query params", () => {
    const cleaned = sanitizePageUrl(
      "https://user:pass@shop.test/product?id=123&token=secret&utm_source=ads&email=a@b.com&fbclid=xyz#frag"
    );
    expect(cleaned).toBe("https://shop.test/product?id=123");
  });
});
