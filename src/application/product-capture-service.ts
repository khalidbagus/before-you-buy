import type { ProductCaptureCandidateRequest } from "../contracts/schemas.js";
import { sanitizeCapturedHttpUrl } from "../domain/capture/sanitize-url.js";
import {
  type IdentityMatchCandidate,
  resolveProductIdentity,
} from "../domain/identity/resolve-identity.js";
import type { GraphRepository } from "../graph/repository.js";
import type { CatalogContext, DataClassification } from "../graph/types/graph.js";
import type { CaptureSessionRegistry } from "./capture-session-registry.js";
import { ApplicationError } from "./errors.js";

export interface CapturePreviewResponse {
  captureToken: string;
  matchStatus: "exact_match" | "possible_match" | "unmatched";
  matchedProductId: string | null;
  matchReasons: string[];
  candidates: IdentityMatchCandidate[];
  catalogContext: CatalogContext | "unverified_capture";
  dataClassification: DataClassification | "unverified_capture";
  capturedOffer: {
    amountMinor: number | null;
    currency: string | null;
    rawPriceText: string | null;
    availability: string | null;
    sellerName: string | null;
    offerUrl: string | null;
    provenance: "captured_listing";
    verified: false;
  };
  captureMetadata: {
    pageUrl: string;
    capturedAt: string;
    receivedAt: string;
    extractionMethod: "json_ld" | "dom" | "manual";
    userEditedFields: string[];
  };
  analysisAvailable: boolean;
  warnings: string[];
  explanation: string;
}

export class ProductCaptureService {
  constructor(
    private readonly repo: GraphRepository,
    private readonly captureRegistry?: CaptureSessionRegistry
  ) {}

  async previewCapture(
    input: ProductCaptureCandidateRequest
  ): Promise<CapturePreviewResponse> {
    const pageUrlResult = sanitizeCapturedHttpUrl(input.pageUrl);
    if (!pageUrlResult.url) {
      throw new ApplicationError(
        400,
        "INVALID_CAPTURE_URL",
        `Captured pageUrl must be a valid HTTP(S) URL (${pageUrlResult.rejectedReason ?? "INVALID_URL"}).`
      );
    }

    const offerUrlResult = sanitizeCapturedHttpUrl(input.offer.offerUrl);
    const warnings = [...(input.warnings ?? [])];
    if (offerUrlResult.rejectedReason) {
      warnings.push(`OFFER_URL_STRIPPED:${offerUrlResult.rejectedReason}`);
    }

    const catalogRecords = await this.repo.listProductIdentityRecords();
    const resolution = resolveProductIdentity(
      {
        name: input.product.name ?? null,
        brand: input.product.brand ?? null,
        manufacturer: input.product.manufacturer ?? null,
        model: input.product.model ?? null,
        mpn: input.product.mpn ?? null,
        gtin: input.product.gtin ?? null,
        sku: input.product.sku ?? null,
        variant: input.product.variant ?? null,
        sellerName: input.offer.sellerName ?? null,
      },
      catalogRecords
    );

    const allWarnings = [...new Set([...warnings, ...resolution.warnings])];

    const matchedCandidate = resolution.matchedProductId
      ? resolution.candidates.find(
          (c) => c.productId === resolution.matchedProductId
        ) ?? null
      : null;

    if (
      (input.offer.amountMinor === null || input.offer.amountMinor === undefined) &&
      !allWarnings.includes("MISSING_CAPTURED_PRICE")
    ) {
      allWarnings.push("MISSING_CAPTURED_PRICE");
    }

    const receivedAt = new Date().toISOString();
    const allowedProductIds = [
      ...new Set(
        [
          resolution.matchedProductId,
          ...resolution.candidates.map((c) => c.productId),
        ].filter((id): id is string => typeof id === "string" && id.length > 0)
      ),
    ];

    const captureToken = this.captureRegistry
      ? this.captureRegistry.issue({
          matchedProductId: resolution.matchedProductId,
          allowedProductIds,
          amountMinor: input.offer.amountMinor ?? null,
          currency: input.offer.currency ?? null,
          sellerName: input.offer.sellerName ?? null,
          pageUrl: pageUrlResult.url,
          extractionMethod: input.extractionMethod,
          capturedAt: input.capturedAt,
          userEdited: (input.userEditedFields?.length ?? 0) > 0,
        })
      : "stateless-preview";

    return {
      captureToken,
      matchStatus: resolution.matchStatus,
      matchedProductId: resolution.matchedProductId,
      matchReasons: resolution.matchReasons,
      candidates: resolution.candidates,
      catalogContext: matchedCandidate?.catalogContext ?? "unverified_capture",
      dataClassification:
        matchedCandidate?.dataClassification ?? "unverified_capture",
      capturedOffer: {
        amountMinor: input.offer.amountMinor ?? null,
        currency: input.offer.currency ?? null,
        rawPriceText: input.offer.rawPriceText ?? null,
        availability: input.offer.availability ?? null,
        sellerName: input.offer.sellerName ?? null,
        offerUrl: offerUrlResult.url,
        provenance: "captured_listing",
        verified: false,
      },
      captureMetadata: {
        pageUrl: pageUrlResult.url,
        capturedAt: input.capturedAt,
        receivedAt,
        extractionMethod: input.extractionMethod,
        userEditedFields: input.userEditedFields ?? [],
      },
      analysisAvailable: resolution.matchStatus === "exact_match",
      warnings: allWarnings,
      explanation: resolution.explanation,
    };
  }
}
