import type {
  CatalogCoverage,
  CostSharingPolicy,
  DataClassification,
  DependencyTargetKind,
  VerificationStatus,
} from "../../graph/types/graph.js";
import type { AnalysisIssue } from "./issues.js";

export type AnalysisMode = "illustrative" | "verified";

export type UsageProfile = "basic_monitoring" | "recorded_event_history";
export type StoragePreference = "any" | "local" | "cloud";

export interface StorageAlternativeOption {
  pathKind: "local" | "cloud" | "included_local";
  label: string;
  targetKind: "CostItem" | "Subscription" | "Product" | null;
  targetId: string | null;
  estimatedIncrementalMinor: number;
  billingIntervalMonths: number | null;
  selected: boolean;
  notes: string | null;
}

export interface FeatureFulfillmentReport {
  usageProfile: UsageProfile;
  storagePreference: StoragePreference;
  status: "supported" | "unsupported" | "unknown";
  selectedStoragePath: "local" | "cloud" | "included_local" | "none" | null;
  summary: string;
  reasons: string[];
  featureAssertionIds?: string[];
  sourceIds?: string[];
  storageAlternatives?: StorageAlternativeOption[];
}

export interface ConditionContext {
  installationEnvironment?: "indoor" | "outdoor";
  cloudBackupEnabled?: boolean;
  expandedLocalStorage?: boolean;
  usageProfile?: UsageProfile;
  storagePreference?: StoragePreference;
  customFlags?: Record<string, boolean>;
}

export interface CostProvenance {
  targetKind: DependencyTargetKind;
  targetId: string;
  dependencyAssertionId: string | null;
  offerId: string | null;
  observationId: string;
  sourceIds: string[];
  sourceUrls: Array<string | null>;
  observedAt: string;
  currency: string;
  dataClassification: DataClassification;
}

export type CostRole =
  | "purchase"
  | "mandatory_hardware"
  | "subscription"
  | "consumable"
  | "replacement";

export interface OneTimeCost {
  kind: "one_time";
  costId: string;
  targetKind: "Product" | "CostItem";
  targetId: string;
  name: string;
  role: "purchase" | "mandatory_hardware" | "consumable";
  unitAmountMinor: number;
  baselineQuantity: number;
  incrementalQuantity: number;
  alreadyOwnedQuantity: number;
  provenance: CostProvenance;
}

export interface RecurringCost {
  kind: "recurring";
  costId: string;
  targetKind: "Subscription";
  targetId: string;
  name: string;
  role: "subscription";
  unitAmountMinor: number;
  billingIntervalMonths: number | null;
  freeTrialMonths: number;
  baselineQuantity: number;
  incrementalQuantity: number;
  alreadyOwnedQuantity: number;
  provenance: CostProvenance;
}

export interface ReplacementCost {
  kind: "replacement";
  costId: string;
  targetKind: "CostItem" | "Product";
  targetId: string;
  name: string;
  role: "replacement";
  unitAmountMinor: number;
  firstReplacementMonth: number | null;
  replacementIntervalMonths: number | null;
  baselineQuantityPerEvent: number;
  incrementalQuantityPerEvent: number;
  alreadyOwnedQuantity: number;
  provenance: CostProvenance;
}

export interface UnresolvedCost {
  kind: "unresolved";
  costId: string;
  targetKind: DependencyTargetKind;
  targetId: string;
  name: string;
  role: CostRole;
  baselineRequired: boolean;
  incrementalRequired: boolean;
  alreadyOwnedQuantity: number;
  issue: AnalysisIssue;
}

export type NormalizedCostItem =
  | OneTimeCost
  | RecurringCost
  | ReplacementCost
  | UnresolvedCost;

export type EstimateStatus = "complete" | "incomplete" | "currency_mismatch";

export interface OwnershipEstimate {
  status: EstimateStatus;
  totalMinor: number | null;
  knownSubtotalMinor: number;
  issues: AnalysisIssue[];
}

export interface CostBreakdownLine {
  costId: string;
  kind: "purchase" | "mandatory_hardware" | "subscription" | "consumable" | "replacement";
  targetKind: DependencyTargetKind;
  targetId: string;
  name: string;
  status: "resolved" | "unresolved";
  unitAmountMinor: number | null;
  billingIntervalMonths: number | null;
  freeTrialMonths: number | null;
  numberOfCharges: number | null;
  replacementMonths: number[] | null;
  baselineQuantity: number;
  incrementalQuantity: number;
  alreadyOwned: boolean;
  alreadyOwnedQuantity: number;
  baselineAmountMinor: number | null;
  incrementalAmountMinor: number | null;
  provenance: CostProvenance | null;
  issue: AnalysisIssue | null;
}

export interface ResolvedDependencyRequirement {
  targetKind: DependencyTargetKind;
  targetId: string;
  targetName: string;
  targetProperties: Record<string, unknown>;
  baselineQuantity: number;
  incrementalQuantity: number;
  alreadyOwnedQuantity: number;
  costSharingPolicy: CostSharingPolicy;
  verificationStatus: VerificationStatus;
  assertionIds: string[];
  dependencyIds: string[];
  sourceIds: string[];
  paths: Array<{
    dependencyIds: string[];
    assertionIds: string[];
    hopDepth: number;
    effectiveQuantity: number;
  }>;
}

export interface DependencyResolutionResult {
  resolvedDependencies: ResolvedDependencyRequirement[];
  unresolvedTargets: Array<{
    targetKind: DependencyTargetKind;
    targetId: string;
    targetName: string;
    baselineRequired: boolean;
    incrementalRequired: boolean;
    alreadyOwnedQuantity: number;
    issue: AnalysisIssue;
  }>;
  issues: AnalysisIssue[];
  evaluatedPaths: Array<{
    hopDepth: number;
    nodeIds: string[];
    dependencyIds: string[];
    conditionCodes: string[];
    applicable: boolean;
    truncated: boolean;
    hasCycle: boolean;
  }>;
}

export interface TcoCalculationInput {
  horizonMonths: number;
  currency: string;
  dataClassification: DataClassification;
  catalogCoverage: CatalogCoverage;
  costItems: NormalizedCostItem[];
  resolverIssues: AnalysisIssue[];
  selectorIssues: AnalysisIssue[];
}

export interface CoverageReport {
  catalogCoverage: CatalogCoverage;
  includedCategories: string[];
  excludedCategories: string[];
}

export interface TcoCalculationResult {
  baseline: OwnershipEstimate;
  incremental: OwnershipEstimate;
  costBreakdown: CostBreakdownLine[];
  unknownCosts: CostBreakdownLine[];
  warnings: AnalysisIssue[];
  assumptions: string[];
  coverage: CoverageReport;
}
