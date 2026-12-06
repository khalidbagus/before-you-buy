const TRACKING_QUERY_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_",
  "tag",
  "psc",
  "srsltid",
  "igshid",
]);

export interface SanitizedUrlResult {
  url: string | null;
  rejectedReason: string | null;
}

/**
 * Accepts strictly HTTP(S) URLs, strips URL fragments and common tracking query parameters,
 * and caps length to protect backend logs and graph integrity.
 */
export function sanitizeCapturedHttpUrl(
  rawUrl: string | null | undefined,
  maxLength = 1024
): SanitizedUrlResult {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { url: null, rejectedReason: null };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return { url: null, rejectedReason: null };
  }
  if (trimmed.length > maxLength) {
    return { url: null, rejectedReason: "URL_TOO_LONG" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { url: null, rejectedReason: "INVALID_URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { url: null, rejectedReason: "UNSUPPORTED_URL_SCHEME" };
  }

  // Never allow embedded credentials in captured URLs
  parsed.username = "";
  parsed.password = "";
  parsed.hash = "";

  const keysToDelete: string[] = [];
  parsed.searchParams.forEach((_val, key) => {
    const lower = key.toLowerCase();
    if (
      lower.startsWith("utm_") ||
      lower.startsWith("aff_") ||
      TRACKING_QUERY_PARAMS.has(lower)
    ) {
      keysToDelete.push(key);
    }
  });
  for (const key of keysToDelete) {
    parsed.searchParams.delete(key);
  }

  const sanitized = parsed.toString();
  if (sanitized.length > maxLength) {
    return { url: null, rejectedReason: "URL_TOO_LONG" };
  }

  return { url: sanitized, rejectedReason: null };
}
