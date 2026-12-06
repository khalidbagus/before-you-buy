import { z } from "zod";
import { generateSecureToken } from "../../../src/shared/crypto";
import {
  pageExtractionOutcomeSchema,
  sanitizeExtractionOutcome,
  type CaptureAttemptRecord,
  type CaptureSessionState,
} from "../state/session";
import {
  sanitizePageUrl,
  type PageExtractionOutcome,
} from "./extract-product";

export const MAX_CAPTURE_ATTEMPT_AGE_MS = 60_000;

const extractionResultMessageSchema = z.object({
  type: z.literal("BYB_EXTRACTION_RESULT"),
  captureId: z.string().trim().min(8).max(128),
  payload: pageExtractionOutcomeSchema,
});

const extractionErrorMessageSchema = z.object({
  type: z.literal("BYB_EXTRACTION_ERROR"),
  captureId: z.string().trim().min(8).max(128),
  errorMessage: z.string().trim().min(1).max(500),
});

export interface ExtractionSenderContext {
  tabId: number | null;
  windowId?: number | null;
  frameId?: number | null;
  documentId?: string | null;
  url?: string | null;
}

export function beginCaptureAttempt(params: {
  tabId: number;
  windowId: number | null;
  pageUrl: string;
  now?: string;
}): CaptureAttemptRecord {
  const cleanUrl = sanitizePageUrl(params.pageUrl) ?? params.pageUrl;
  return {
    captureId: generateSecureToken(16),
    tabId: params.tabId,
    windowId: params.windowId,
    pageUrl: cleanUrl,
    startedAt: params.now ?? new Date().toISOString(),
    valid: true,
  };
}

export function buildCapturingSession(
  attempt: CaptureAttemptRecord,
  now?: string
): CaptureSessionState {
  return {
    status: "capturing",
    captureId: attempt.captureId,
    tabId: attempt.tabId,
    pageUrl: attempt.pageUrl,
    extraction: null,
    errorMessage: null,
    updatedAt: now ?? attempt.startedAt,
  };
}

function normalizedOriginAndPath(rawUrl: string): string | null {
  const clean = sanitizePageUrl(rawUrl);
  if (!clean) return null;
  try {
    const u = new URL(clean);
    return `${u.origin}${u.pathname}`;
  } catch {
    return null;
  }
}

function isAttemptExpired(
  attempt: CaptureAttemptRecord,
  nowIso: string
): boolean {
  const startedMs = Date.parse(attempt.startedAt);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(startedMs) || !Number.isFinite(nowMs)) {
    return true;
  }
  return nowMs - startedMs > MAX_CAPTURE_ATTEMPT_AGE_MS;
}

function validateSenderAgainstAttempt(
  sender: ExtractionSenderContext,
  activeAttempt: CaptureAttemptRecord
): string | null {
  if (sender.tabId === null || sender.tabId !== activeAttempt.tabId) {
    return "SENDER_TAB_MISMATCH";
  }

  if (
    activeAttempt.windowId !== null &&
    sender.windowId !== undefined &&
    sender.windowId !== null &&
    sender.windowId !== activeAttempt.windowId
  ) {
    return "SENDER_WINDOW_MISMATCH";
  }

  if (
    sender.frameId !== undefined &&
    sender.frameId !== null &&
    sender.frameId !== 0
  ) {
    return "SENDER_FRAME_MISMATCH";
  }

  if (sender.url !== undefined && sender.url !== null) {
    const expectedDoc = normalizedOriginAndPath(activeAttempt.pageUrl);
    const senderDoc = normalizedOriginAndPath(sender.url);
    if (!expectedDoc || !senderDoc || expectedDoc !== senderDoc) {
      return "SENDER_URL_MISMATCH";
    }
  }

  return null;
}

export function handleExtractionMessage(params: {
  rawMessage: unknown;
  sender: ExtractionSenderContext;
  activeAttempt: CaptureAttemptRecord | null;
  now?: string;
}): {
  accepted: boolean;
  reason?: string;
  nextAttempt: CaptureAttemptRecord | null;
  nextSession?: CaptureSessionState;
} {
  const { rawMessage, sender, activeAttempt } = params;
  const now = params.now ?? new Date().toISOString();

  if (!activeAttempt || !activeAttempt.valid) {
    return {
      accepted: false,
      reason: "NO_ACTIVE_CAPTURE_ATTEMPT",
      nextAttempt: activeAttempt,
    };
  }

  if (isAttemptExpired(activeAttempt, now)) {
    return {
      accepted: false,
      reason: "CAPTURE_ATTEMPT_EXPIRED",
      nextAttempt: activeAttempt,
    };
  }

  const senderErr = validateSenderAgainstAttempt(sender, activeAttempt);
  if (senderErr) {
    return {
      accepted: false,
      reason: senderErr,
      nextAttempt: activeAttempt,
    };
  }

  const parsedResult = extractionResultMessageSchema.safeParse(rawMessage);
  if (parsedResult.success) {
    const { captureId, payload } = parsedResult.data;
    if (captureId !== activeAttempt.captureId) {
      return {
        accepted: false,
        reason: "SUPERSEDED_CAPTURE_ATTEMPT",
        nextAttempt: activeAttempt,
      };
    }

    const expectedDoc = normalizedOriginAndPath(activeAttempt.pageUrl);
    const actualDoc = normalizedOriginAndPath(payload.pageUrl);
    if (!expectedDoc || !actualDoc || expectedDoc !== actualDoc) {
      return {
        accepted: false,
        reason: "DOCUMENT_IDENTITY_MISMATCH",
        nextAttempt: activeAttempt,
      };
    }

    const sanitizedOutcome = sanitizeExtractionOutcome(
      payload as unknown as PageExtractionOutcome
    );

    const nextStatus: CaptureSessionState["status"] =
      sanitizedOutcome.status === "ok"
        ? "captured"
        : sanitizedOutcome.status === "no_product_found"
          ? "no_product"
          : "restricted";

    return {
      accepted: true,
      nextAttempt: { ...activeAttempt, valid: false },
      nextSession: {
        status: nextStatus,
        captureId,
        tabId: activeAttempt.tabId,
        pageUrl: sanitizedOutcome.pageUrl,
        extraction: sanitizedOutcome,
        errorMessage:
          nextStatus === "no_product"
            ? "No structured product metadata or product pricing was detected on this page."
            : nextStatus === "restricted"
              ? "Restricted or unsupported URL."
              : null,
        updatedAt: now,
      },
    };
  }

  const parsedErr = extractionErrorMessageSchema.safeParse(rawMessage);
  if (parsedErr.success) {
    const { captureId, errorMessage } = parsedErr.data;
    if (captureId !== activeAttempt.captureId) {
      return {
        accepted: false,
        reason: "SUPERSEDED_CAPTURE_ERROR",
        nextAttempt: activeAttempt,
      };
    }

    return {
      accepted: true,
      nextAttempt: { ...activeAttempt, valid: false },
      nextSession: {
        status: "extraction_error",
        captureId,
        tabId: activeAttempt.tabId,
        pageUrl: activeAttempt.pageUrl,
        extraction: null,
        errorMessage,
        updatedAt: now,
      },
    };
  }

  return {
    accepted: false,
    reason: "MALFORMED_EXTRACTION_MESSAGE",
    nextAttempt: activeAttempt,
  };
}

export function invalidateOnNavigation(params: {
  tabId: number;
  newUrl?: string;
  activeAttempt: CaptureAttemptRecord | null;
  currentSession: CaptureSessionState;
  now?: string;
}): {
  nextAttempt: CaptureAttemptRecord | null;
  nextSession: CaptureSessionState | null;
} {
  const now = params.now ?? new Date().toISOString();
  const nextAttempt =
    params.activeAttempt && params.activeAttempt.tabId === params.tabId
      ? { ...params.activeAttempt, valid: false }
      : params.activeAttempt;

  if (
    params.currentSession.tabId === params.tabId &&
    params.currentSession.status !== "idle"
  ) {
    return {
      nextAttempt,
      nextSession: {
        ...params.currentSession,
        status: "stale_navigation",
        captureId: null,
        extraction: null,
        errorMessage:
          "The page navigated or reloaded after capture. Click the BeforeYouBuy toolbar icon again to capture this page.",
        updatedAt: now,
      },
    };
  }
  return { nextAttempt, nextSession: null };
}

export function invalidateOnTabSwitch(params: {
  activeTabId: number;
  activeAttempt: CaptureAttemptRecord | null;
  currentSession: CaptureSessionState;
  now?: string;
}): {
  nextAttempt: CaptureAttemptRecord | null;
  nextSession: CaptureSessionState | null;
} {
  const now = params.now ?? new Date().toISOString();
  const nextAttempt =
    params.activeAttempt && params.activeAttempt.tabId !== params.activeTabId
      ? { ...params.activeAttempt, valid: false }
      : params.activeAttempt;

  if (
    params.currentSession.tabId !== null &&
    params.currentSession.tabId !== params.activeTabId &&
    params.currentSession.status !== "idle"
  ) {
    return {
      nextAttempt,
      nextSession: {
        ...params.currentSession,
        status: "stale_navigation",
        captureId: null,
        extraction: null,
        errorMessage:
          "You switched tabs. Click the BeforeYouBuy toolbar icon on the current tab to grant access and capture its product.",
        updatedAt: now,
      },
    };
  }
  return { nextAttempt, nextSession: null };
}

export function invalidateOnTabClosed(params: {
  closedTabId: number;
  activeAttempt: CaptureAttemptRecord | null;
  currentSession: CaptureSessionState;
  now?: string;
}): {
  nextAttempt: CaptureAttemptRecord | null;
  nextSession: CaptureSessionState | null;
} {
  const now = params.now ?? new Date().toISOString();
  const nextAttempt =
    params.activeAttempt && params.activeAttempt.tabId === params.closedTabId
      ? { ...params.activeAttempt, valid: false }
      : params.activeAttempt;

  if (
    params.currentSession.tabId === params.closedTabId &&
    params.currentSession.status !== "idle"
  ) {
    return {
      nextAttempt,
      nextSession: {
        ...params.currentSession,
        status: "stale_navigation",
        captureId: null,
        extraction: null,
        errorMessage:
          "The captured tab was closed. Open a product page and click the BeforeYouBuy toolbar icon to capture again.",
        updatedAt: now,
      },
    };
  }
  return { nextAttempt, nextSession: null };
}
