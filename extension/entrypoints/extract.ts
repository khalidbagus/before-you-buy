import { extractProductFromDocument } from "../src/capture/extract-product";

export default defineUnlistedScript(async () => {
  const g = globalThis as unknown as {
    __BYB_EXTRACT_PRODUCT__?: () => ReturnType<typeof extractProductFromDocument>;
    __BYB_CAPTURE_ATTEMPT_ID__?: string;
  };

  g.__BYB_EXTRACT_PRODUCT__ = () =>
    extractProductFromDocument(document, window.location.href);

  // Legacy runtime-message path used only when explicitly triggered with a pre-bound attempt token
  const legacyCaptureId =
    typeof g.__BYB_CAPTURE_ATTEMPT_ID__ === "string"
      ? g.__BYB_CAPTURE_ATTEMPT_ID__
      : "";
  delete g.__BYB_CAPTURE_ATTEMPT_ID__;

  if (!legacyCaptureId) {
    return;
  }

  try {
    const outcome = g.__BYB_EXTRACT_PRODUCT__();
    await browser.runtime.sendMessage({
      type: "BYB_EXTRACTION_RESULT",
      captureId: legacyCaptureId,
      payload: outcome,
    });
  } catch (err) {
    await browser.runtime.sendMessage({
      type: "BYB_EXTRACTION_ERROR",
      captureId: legacyCaptureId,
      errorMessage:
        err instanceof Error ? err.message : "Failed to extract page metadata.",
    });
  }
});
