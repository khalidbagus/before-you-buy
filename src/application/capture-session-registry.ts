import { generateSecureToken } from "../shared/crypto.js";

export interface CaptureBindingRecord {
  token: string;
  matchedProductId: string | null;
  allowedProductIds: string[];
  amountMinor: number | null;
  currency: string | null;
  sellerName: string | null;
  pageUrl: string;
  extractionMethod: "json_ld" | "dom" | "manual";
  capturedAt: string;
  userEdited: boolean;
  createdAtMs: number;
  expiresAtMs: number;
}

const DEFAULT_TTL_MS = 15 * 60 * 1000;
const MAX_RECORDS = 500;

/**
 * In-memory short-lived binding registry tying a POST /api/capture preview
 * response to its resolved product IDs and captured offer amount/currency.
 * Prevents tampering or re-binding Product A's captured price onto Product B.
 */
export class CaptureSessionRegistry {
  private readonly records = new Map<string, CaptureBindingRecord>();
  private readonly ttlMs: number;

  constructor(ttlMs = DEFAULT_TTL_MS) {
    this.ttlMs = ttlMs;
  }

  issue(input: Omit<CaptureBindingRecord, "token" | "createdAtMs" | "expiresAtMs">): string {
    this.pruneExpired();
    if (this.records.size >= MAX_RECORDS) {
      const oldestKey = this.records.keys().next().value;
      if (oldestKey) {
        this.records.delete(oldestKey);
      }
    }

    const token = generateSecureToken(24);
    const now = Date.now();
    this.records.set(token, {
      ...input,
      allowedProductIds: [...input.allowedProductIds],
      token,
      createdAtMs: now,
      expiresAtMs: now + this.ttlMs,
    });
    return token;
  }

  verify(token: string, nowMs = Date.now()): CaptureBindingRecord | null {
    const rec = this.records.get(token);
    if (!rec) return null;
    if (nowMs > rec.expiresAtMs) {
      this.records.delete(token);
      return null;
    }
    return {
      ...rec,
      allowedProductIds: [...rec.allowedProductIds],
    };
  }

  private pruneExpired(nowMs = Date.now()): void {
    for (const [key, rec] of this.records.entries()) {
      if (nowMs > rec.expiresAtMs) {
        this.records.delete(key);
      }
    }
  }
}
