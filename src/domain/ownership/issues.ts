export type AnalysisIssueCode =
  | "CYCLE_DETECTED"
  | "MAX_DEPTH_TRUNCATED"
  | "UNKNOWN_CONDITION"
  | "MISSING_DEPENDENCY_ASSERTION"
  | "CONFLICTING_DEPENDENCY_ASSERTIONS"
  | "DISPUTED_DEPENDENCY_ASSERTION"
  | "UNVERIFIED_DEPENDENCY_IN_VERIFIED_MODE"
  | "UNKNOWN_SHARING_POLICY"
  | "MISSING_PRICE"
  | "EXPIRED_PRICE"
  | "UNAVAILABLE_OFFER"
  | "REFERENCE_PRICE_UNVERIFIED_AVAILABILITY"
  | "REGION_MISMATCH"
  | "CURRENCY_MISMATCH"
  | "INVALID_PRICE_AMOUNT"
  | "INTEGER_OVERFLOW"
  | "INVALID_BILLING_INTERVAL"
  | "MISSING_REPLACEMENT_SCHEDULE"
  | "INCOMPLETE_CATALOG_COVERAGE"
  | "ILLUSTRATIVE_DATA_NOTICE"
  | "FEATURE_UNSUPPORTED"
  | "FEATURE_UNKNOWN";

export type IssueSeverity = "error" | "warning" | "info";

export interface AnalysisIssue {
  code: AnalysisIssueCode;
  severity: IssueSeverity;
  message: string;
  targetKind?: string;
  targetId?: string;
  dependencyId?: string;
  assertionId?: string;
  offerId?: string;
  observationId?: string;
  appliesToBaseline: boolean;
  appliesToIncremental: boolean;
}

export function createIssue(
  params: Omit<AnalysisIssue, "appliesToBaseline" | "appliesToIncremental"> & {
    appliesToBaseline?: boolean;
    appliesToIncremental?: boolean;
  }
): AnalysisIssue {
  return {
    ...params,
    appliesToBaseline: params.appliesToBaseline ?? true,
    appliesToIncremental: params.appliesToIncremental ?? true,
  };
}
