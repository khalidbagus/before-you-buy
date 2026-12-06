import { z } from "zod";
import {
  sanitizePageUrl,
  type PageExtractionOutcome,
} from "../capture/extract-product";

export type CaptureSessionStatus =
  | "idle"
  | "capturing"
  | "captured"
  | "no_product"
  | "restricted"
  | "stale_navigation"
  | "extraction_error";

export interface CaptureAttemptRecord {
  captureId: string;
  tabId: number;
  windowId: number | null;
  pageUrl: string;
  startedAt: string;
  valid: boolean;
}

export interface CaptureSessionState {
  status: CaptureSessionStatus;
  captureId: string | null;
  tabId: number | null;
  pageUrl: string | null;
  extraction: PageExtractionOutcome | null;
  errorMessage: string | null;
  updatedAt: string;
}

export const SESSION_STORAGE_KEY = "beforeyoubuy.captureSession.v1";
export const ACTIVE_ATTEMPT_STORAGE_KEY = "beforeyoubuy.activeCaptureAttempt.v1";

export const INITIAL_CAPTURE_SESSION: CaptureSessionState = {
  status: "idle",
  captureId: null,
  tabId: null,
  pageUrl: null,
  extraction: null,
  errorMessage: null,
  updatedAt: new Date(0).toISOString(),
};

const VALID_STATUSES = [
  "idle",
  "capturing",
  "captured",
  "no_product",
  "restricted",
  "stale_navigation",
  "extraction_error",
] as const;

const extractedOfferOptionSchema = z.object({
  amountMinor: z.number().int().nonnegative().nullable(),
  currency: z.string().nullable(),
  rawPriceText: z.string().nullable(),
  availability: z.string().nullable(),
  sellerName: z.string().nullable(),
  offerUrl: z.string().nullable(),
});

const extractedProductOptionSchema = z.object({
  name: z.string().nullable(),
  brand: z.string().nullable(),
  manufacturer: z.string().nullable(),
  model: z.string().nullable(),
  mpn: z.string().nullable(),
  gtin: z.string().nullable(),
  sku: z.string().nullable(),
  variant: z.string().nullable(),
  offers: z.array(extractedOfferOptionSchema),
});

export const pageExtractionOutcomeSchema = z
  .object({
    status: z.enum(["ok", "no_product_found", "unsupported_url"]),
    pageUrl: z.string().min(1).max(2048),
    candidate: z
      .object({
        pageUrl: z.string().min(1).max(2048),
        capturedAt: z.string().min(1).max(128),
        extractionMethod: z.enum(["json_ld", "dom", "manual"]),
        product: z.object({
          name: z.string().nullable(),
          brand: z.string().nullable(),
          manufacturer: z.string().nullable(),
          model: z.string().nullable(),
          mpn: z.string().nullable(),
          gtin: z.string().nullable(),
          sku: z.string().nullable(),
          variant: z.string().nullable(),
        }),
        offer: extractedOfferOptionSchema,
        fieldSources: z.record(
          z.string(),
          z.enum(["json_ld", "dom", "manual"]).optional()
        ),
        userEditedFields: z.array(z.string()),
        warnings: z.array(z.string()),
      })
      .nullable(),
    variantOptions: z.array(extractedProductOptionSchema),
    offerOptions: z.array(extractedOfferOptionSchema),
    warnings: z.array(z.string()),
  })
  .strict();

const captureAttemptRecordSchema = z.object({
  captureId: z.string().min(1).max(128),
  tabId: z.number().int(),
  windowId: z.number().int().nullable(),
  pageUrl: z.string().min(1).max(2048),
  startedAt: z.string().min(1).max(128),
  valid: z.boolean(),
});

const captureSessionStateSchema = z.object({
  status: z.enum(VALID_STATUSES),
  captureId: z.string().nullable().optional(),
  tabId: z.number().int().nullable().optional(),
  pageUrl: z.string().nullable().optional(),
  extraction: pageExtractionOutcomeSchema.nullable().optional(),
  errorMessage: z.string().nullable().optional(),
  updatedAt: z.string(),
});

function sanitizeOptionalOfferUrl(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  return sanitizePageUrl(rawUrl);
}

export function sanitizeExtractionOutcome(
  outcome: PageExtractionOutcome
): PageExtractionOutcome {
  const cleanPageUrl = sanitizePageUrl(outcome.pageUrl) ?? outcome.pageUrl;
  return {
    ...outcome,
    pageUrl: cleanPageUrl,
    candidate: outcome.candidate
      ? {
          ...outcome.candidate,
          pageUrl:
            sanitizePageUrl(outcome.candidate.pageUrl) ?? cleanPageUrl,
          offer: {
            ...outcome.candidate.offer,
            offerUrl: sanitizeOptionalOfferUrl(outcome.candidate.offer.offerUrl),
          },
        }
      : null,
    variantOptions: outcome.variantOptions.map((v) => ({
      ...v,
      offers: v.offers.map((o) => ({
        ...o,
        offerUrl: sanitizeOptionalOfferUrl(o.offerUrl),
      })),
    })),
    offerOptions: outcome.offerOptions.map((o) => ({
      ...o,
      offerUrl: sanitizeOptionalOfferUrl(o.offerUrl),
    })),
  };
}

export function validateCaptureAttemptRecord(
  raw: unknown
): CaptureAttemptRecord | null {
  const parsed = captureAttemptRecordSchema.safeParse(raw);
  if (!parsed.success) return null;
  const cleanUrl = sanitizePageUrl(parsed.data.pageUrl);
  if (!cleanUrl) return null;
  return {
    ...parsed.data,
    pageUrl: cleanUrl,
  };
}

export function validateCaptureSessionState(
  raw: unknown
): CaptureSessionState {
  const parsed = captureSessionStateSchema.safeParse(raw);
  if (!parsed.success) {
    return INITIAL_CAPTURE_SESSION;
  }
  const data = parsed.data;
  const cleanPageUrl =
    typeof data.pageUrl === "string"
      ? (sanitizePageUrl(data.pageUrl) ?? null)
      : null;
  const extraction = data.extraction
    ? sanitizeExtractionOutcome(data.extraction as PageExtractionOutcome)
    : null;

  return {
    status: data.status,
    captureId: data.captureId ?? null,
    tabId: data.tabId ?? null,
    pageUrl: cleanPageUrl,
    extraction,
    errorMessage: data.errorMessage ?? null,
    updatedAt: data.updatedAt,
  };
}
