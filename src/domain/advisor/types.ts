import type { CatalogContext } from "../../graph/types/graph.js";

export type AdvisorIntent =
  | "why_is_this_cheapest"
  | "compare_two_products"
  | "explain_cost_drivers"
  | "explain_hardware_or_subscription_dependency"
  | "explain_feature_limitation"
  | "explain_compatibility_or_readiness"
  | "counterfactual_setup_change"
  | "explain_unknowns_and_evidence"
  | "unsupported_out_of_scope";

export const SUPPORTED_ADVISOR_INTENTS: readonly AdvisorIntent[] = [
  "why_is_this_cheapest",
  "compare_two_products",
  "explain_cost_drivers",
  "explain_hardware_or_subscription_dependency",
  "explain_feature_limitation",
  "explain_compatibility_or_readiness",
  "counterfactual_setup_change",
  "explain_unknowns_and_evidence",
] as const;

interface FactBase {
  factId: string;
  productId: string;
  sourceIds: string[];
  assertionIds: string[];
}

export interface CostTotalFact extends FactBase {
  kind: "cost_total";
  productName: string;
  perspective: "baseline" | "incremental";
  status: string;
  totalMinor: number | null;
  knownSubtotalMinor: number;
  currency: string;
  horizonMonths: number;
}

export interface CostLineFact extends FactBase {
  kind: "cost_line";
  costId: string;
  name: string;
  role: string;
  amountMinor: number | null;
  unitAmountMinor?: number | null;
  quantity: number;
  chargeCount?: number | null;
  billingIntervalMonths: number | null;
  horizonMonths?: number;
  avoidedByOwnedEquipment: boolean;
  currency: string;
}

export interface HardwareDependencyFact extends FactBase {
  kind: "hardware_dependency";
  targetProductId: string;
  targetName: string;
  mandatory: boolean;
  ownedQuantity: number;
  requiredQuantity: number;
  status: string;
  hopDepth: number;
}

export interface SubscriptionDependencyFact extends FactBase {
  kind: "subscription_dependency";
  subscriptionId: string;
  name: string;
  mandatory: boolean;
  conditionCode: string;
  unitAmountMinor: number | null;
  billingIntervalMonths: number | null;
  chargeCount?: number | null;
  totalMinor?: number | null;
  horizonMonths?: number;
  currency: string;
}

export interface FeatureFulfillmentFact extends FactBase {
  kind: "feature_fulfillment";
  productName: string;
  usageProfile: string;
  storagePreference: string;
  status: "supported" | "unsupported" | "unknown";
  selectedStoragePath: string | null;
  summary: string;
}

export interface RequirementFindingFact extends FactBase {
  kind: "requirement_finding";
  requirementId: string;
  subjectProductId: string;
  subjectProductName: string;
  label: string;
  status: string;
  reasonCode: string;
  mandatory: boolean;
}

export interface IntegrationFindingFact extends FactBase {
  kind: "integration_finding";
  targetKind: string;
  targetId: string;
  targetName: string;
  featureScope: string;
  status: string;
  explanationCode: string;
  explanation: string;
}

export interface ComparisonRankFact extends FactBase {
  kind: "comparison_rank";
  productName: string;
  rank: number | null;
  eligible: boolean;
  totalMinor: number | null;
  deltaFromLowestMinor: number | null;
  exclusionReason: string | null;
  currency: string;
  horizonMonths: number;
}

export interface StorageAlternativeFact extends FactBase {
  kind: "storage_alternative";
  pathKind: "local" | "cloud" | "included_local";
  label: string;
  targetId: string | null;
  estimatedIncrementalMinor: number;
  billingIntervalMonths: number | null;
  selected: boolean;
  currency: string;
}

export interface CounterfactualDeltaFact extends FactBase {
  kind: "counterfactual_delta";
  productName: string;
  baselineSetupLabel: string;
  hypotheticalSetupLabel: string;
  currentIncrementalMinor: number | null;
  hypotheticalIncrementalMinor: number | null;
  savingsMinor: number | null;
  currency: string;
  currentReadinessStatus: string | null;
  hypotheticalReadinessStatus: string | null;
}

export interface UnknownOrWarningFact extends FactBase {
  kind: "unknown_or_warning";
  code: string;
  severity: string;
  message: string;
}

export type ExplanationFact =
  | CostTotalFact
  | CostLineFact
  | HardwareDependencyFact
  | SubscriptionDependencyFact
  | FeatureFulfillmentFact
  | RequirementFindingFact
  | IntegrationFindingFact
  | ComparisonRankFact
  | StorageAlternativeFact
  | CounterfactualDeltaFact
  | UnknownOrWarningFact;

export interface AdvisorSection {
  heading: string;
  body: string;
  citedFactIds: string[];
  citedSourceIds: string[];
  deepLink?: {
    label: string;
    to: string;
  };
}

export interface AdvisorFollowUpSuggestion {
  label: string;
  intent: AdvisorIntent;
  question: string;
}

export interface AdvisorGroundingCheck {
  passed: boolean;
  violations: string[];
}

export interface AdvisorResponse {
  intent: AdvisorIntent;
  mode: "deterministic" | "llm_assisted";
  fallbackUsed: boolean;
  status: "answered" | "unsupported";
  catalogContext: CatalogContext;
  headline: string;
  sections: AdvisorSection[];
  citedFactIds: string[];
  citedSourceIds: string[];
  facts: ExplanationFact[];
  followUpSuggestions: AdvisorFollowUpSuggestion[];
  groundingCheck: AdvisorGroundingCheck;
  contextSignature: string;
}
