export type ApplicationErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "CONFLICTING_SETUP_INPUT"
  | "PRODUCT_NOT_FOUND"
  | "OFFER_NOT_FOUND"
  | "OFFER_PRODUCT_MISMATCH"
  | "CAPTURE_TOKEN_INVALID"
  | "CAPTURED_OFFER_PRODUCT_MISMATCH"
  | "CAPTURED_OFFER_TAMPERED"
  | "MIXED_CATALOG_CONTEXT"
  | "SETUP_NOT_FOUND"
  | "INTEGRATION_TARGET_NOT_FOUND"
  | "INVALID_CAPTURE_URL"
  | "DATABASE_UNAVAILABLE"
  | "ADVISOR_NO_PRODUCTS"
  | "INTERNAL_ERROR";

export class ApplicationError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: ApplicationErrorCode,
    message: string,
    public readonly details: Array<{ path?: string; message: string }> = []
  ) {
    super(message);
    this.name = "ApplicationError";
  }
}
