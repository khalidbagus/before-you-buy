export type DataClassification = "illustrative" | "verified";
export type CatalogContext = "illustrative" | "commercial";
export type UsageProfile = "basic_monitoring" | "recorded_event_history";
export type StoragePreference = "any" | "local" | "cloud";
export type ProductType = "camera" | "hub" | "accessory" | "storage_device";
export type EstimateStatus = "complete" | "incomplete" | "currency_mismatch";
export type CompatibilityStatus = "compatible" | "incompatible" | "unknown";
export type RequirementStatus = "satisfied" | "unsatisfied" | "unknown";
export type ReadinessStatus = "ready" | "not_ready" | "unknown";
export type GraphViewMode = "all" | "ownership" | "compatibility" | "evidence";

export interface HealthResponse {
  status: "ok" | "unavailable";
  database: "ready" | "unavailable";
}

export interface ProductOfferSummary {
  offerId: string;
  amountMinor: number;
  currency: string;
  merchantName: string;
  observationId: string;
  observedAt: string;
  dataClassification: DataClassification;
}

export interface ProductListItem {
  productId: string;
  name: string;
  manufacturer: string;
  model: string;
  variant: string | null;
  productType: ProductType;
  productConfiguration?: string | null;
  category: string;
  region: string;
  catalogContext?: CatalogContext;
  dataClassification: DataClassification;
  catalogCoverage: string;
  lowestOfferSummary: ProductOfferSummary | null;
}

export interface ProductListResponse {
  count: number;
  catalogContext?: CatalogContext;
  filters: {
    productType: ProductType | null;
    category: string | null;
    catalogContext?: CatalogContext;
  };
  products: ProductListItem[];
}

export interface ProductNodeDto {
  productId: string;
  name: string;
  manufacturer: string;
  model: string;
  variant: string | null;
  productType: ProductType;
  productConfiguration?: string | null;
  category: string;
  region: string;
  catalogContext?: CatalogContext;
  dataClassification: DataClassification;
  catalogCoverage: string;
  createdAt: string;
  updatedAt: string;
}

export interface SourceDto {
  sourceId: string;
  url: string | null;
  publisher: string;
  sourceType: string;
  title: string;
  publishedAt: string | null;
  retrievedAt: string;
  contentHash: string | null;
  dataClassification: DataClassification;
}

export interface PriceObservationDto {
  observationId: string;
  amountMinor: number;
  currency: string;
  priceType: "one_time" | "recurring";
  billingIntervalMonths: number | null;
  observedAt: string;
  validUntil: string | null;
  region: string;
  taxIncluded: boolean;
  dataClassification: DataClassification;
}

export interface OfferWithDetailsDto {
  offer: {
    offerId: string;
    sellerSku: string;
    productUrl: string | null;
    region: string;
    availability: string;
    condition: string;
    dataClassification: DataClassification;
  };
  merchant: {
    merchantId: string;
    name: string;
    domain: string | null;
    region: string;
    dataClassification: DataClassification;
  };
  priceObservations: Array<{
    observation: PriceObservationDto;
    source: SourceDto;
  }>;
}

export interface AnalysisIssueDto {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  targetKind?: string;
  targetId?: string;
  dependencyId?: string;
  assertionId?: string;
  offerId?: string;
  observationId?: string;
  appliesToBaseline?: boolean;
  appliesToIncremental?: boolean;
}

export interface CostProvenanceDto {
  targetKind: string;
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

export interface CostBreakdownLineDto {
  costId: string;
  kind: "purchase" | "mandatory_hardware" | "subscription" | "consumable" | "replacement";
  targetKind: string;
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
  provenance: CostProvenanceDto | null;
  issue: AnalysisIssueDto | null;
}

export interface OwnershipEstimateDto {
  status: EstimateStatus;
  totalMinor: number | null;
  knownSubtotalMinor: number;
  issues: AnalysisIssueDto[];
}

export interface RequirementFindingDto {
  requirementId: string;
  subjectProductId: string;
  subjectProductName: string;
  key: string;
  operator: string;
  label: string;
  expectedValue: string;
  unit: string | null;
  actualValue: string | string[] | number | boolean | null;
  status: RequirementStatus;
  reasonCode: string;
  mandatory: boolean;
  originatingPaths: Array<{
    nodeIds: string[];
    dependencyIds: string[];
    hopDepth: number;
  }>;
  dependencyAssertionIds: string[];
  requirementAssertionIds: string[];
  sourceIds: string[];
  dataClassification: DataClassification;
}

export interface IntegrationFindingDto {
  targetId: string;
  targetKind: "Ecosystem" | "Protocol" | "Product";
  targetName: string;
  featureScope: string;
  mandatory: boolean;
  status: CompatibilityStatus;
  explanationCode: string;
  explanation: string;
  supportingAssertionIds: string[];
  conflictingAssertionIds: string[];
  sourceIds: string[];
  sourceUrls: Array<string | null>;
  excludedAssertions: Array<{ assertionId: string; reason: string }>;
  asOf: string;
  dataClassification: DataClassification;
}

export interface HardwarePrerequisiteDto {
  productId: string;
  productName: string;
  requiredQuantity: number;
  ownedQuantity: number;
  status: RequirementStatus;
  explicitlyAbsent: boolean;
  relatedCostId: string;
  dependencyAssertionIds: string[];
}

export interface RemediationActionDto {
  kind: string;
  priority: "blocking" | "recommended";
  title: string;
  description: string;
  targetKind?: string;
  targetId?: string;
  relatedCostId?: string;
}

export interface CompatibilityAssessmentDto {
  compatibility: {
    status: CompatibilityStatus;
    scope: string;
  };
  readiness: {
    status: ReadinessStatus;
    scope: string;
    actions: RemediationActionDto[];
    disclosures: string[];
  };
  requirements: RequirementFindingDto[];
  hardwareDependencies: HardwarePrerequisiteDto[];
  integrations: IntegrationFindingDto[];
  advertisedSupports: {
    protocols: Array<{ protocolId: string; name: string; version: string | null; frequencyBand: string | null }>;
    ecosystems: Array<{ ecosystemId: string; name: string; vendor: string }>;
    note: string;
  };
  issues: Array<{
    code: string;
    severity: "error" | "warning" | "info";
    message: string;
    subjectProductId?: string;
    targetKind?: string;
    targetId?: string;
    featureScope?: string;
    assertionIds?: string[];
    sourceIds?: string[];
  }>;
  evidence: Array<{
    assertionId: string;
    assertionKind: string;
    sourceIds: string[];
    sourceUrls: Array<string | null>;
    dataClassification: DataClassification;
  }>;
  coverage: {
    catalogCoverage: string;
    evaluatedRequirementCount: number;
    evaluatedIntegrationCount: number;
    excludedAspects: string[];
  };
  assumptions: string[];
}

export interface ProductEvidenceBundleDto {
  productId: string;
  priceEvidence: Array<{
    subjectKind: string;
    subjectId: string;
    subjectLabel: string;
    observation: PriceObservationDto;
    sources: SourceDto[];
  }>;
  dependencyEvidence: Array<{
    assertion: {
      assertionId: string;
      dependencyId: string;
      dependencyType: string;
      verificationStatus: string;
      mandatory: boolean;
      conditionCode: string;
      quantity: number;
      scope: string;
      recordedAt: string;
      notes: string | null;
    };
    targetKind: string;
    targetId: string;
    targetName: string;
    sources: SourceDto[];
  }>;
  compatibilityEvidence: Array<{
    assertion: {
      assertionId: string;
      status: string;
      verificationStatus: string;
      scope: string;
      region: string;
      firmwareRange: string | null;
      recordedAt: string;
      dataClassification: DataClassification;
      notes: string | null;
    };
    targetKind: string;
    targetId: string;
    targetName: string;
    sources: SourceDto[];
  }>;
}

export interface OptionalAddonDto {
  targetKind: string;
  targetId: string;
  targetName: string;
  dependencyId: string;
  assertionId: string;
  mandatory: false;
  conditionCode: string;
  quantity: number;
  verificationStatus: string;
  region: string;
  targetProperties: Record<string, unknown>;
}

export interface ProductDetailResponse {
  product: ProductNodeDto;
  offers: OfferWithDetailsDto[];
  requirements: Array<{
    requirement: {
      requirementId: string;
      kind: string;
      key: string;
      operator: string;
      value: string;
      unit: string | null;
    };
    mandatory: boolean;
    conditionCode: string;
  }>;
  directAndTransitiveMandatoryDependencies: Array<{
    targetKind: string;
    targetId: string;
    targetName: string;
    hopDepth: number;
  }>;
  optionalAddons: OptionalAddonDto[];
  subscriptions: Array<{
    subscription: { subscriptionId: string; name: string; provider: string; planType: string };
    mandatory: boolean;
    priceObservations: Array<{ observation: PriceObservationDto; source: SourceDto }>;
  }>;
  evidence: ProductEvidenceBundleDto;
}

export interface IntegrationRequestDto {
  targetId: string;
  targetKind: "Ecosystem" | "Protocol" | "Product";
  featureScope: string;
  mandatory: boolean;
}

export interface CustomUserSetupDto {
  name?: string;
  region?: string;
  currency?: string;
  inventoryComplete?: boolean;
  ownedProducts?: Array<{
    productId: string;
    quantity: number;
    firmwareVersion?: string | null;
  }>;
  explicitlyAbsentProductIds?: string[];
  capabilities?: {
    wifiBands?: string[];
    ethernetAvailable?: boolean;
    ethernetPorts?: number;
    iosVersion?: string;
    androidVersion?: string;
    microsdCapacityGb?: number;
    explicitlyUnsupported?: string[];
  };
  ecosystemIds?: string[];
  protocolIds?: string[];
}

export interface StorageAlternativeOptionDto {
  pathKind: "local" | "cloud" | "included_local";
  label: string;
  targetKind: "CostItem" | "Subscription" | "Product" | null;
  targetId: string | null;
  estimatedIncrementalMinor: number;
  billingIntervalMonths: number | null;
  selected: boolean;
  notes: string | null;
}

export interface FeatureFulfillmentDto {
  usageProfile: UsageProfile;
  storagePreference: StoragePreference;
  status: "supported" | "unsupported" | "unknown";
  selectedStoragePath: "local" | "cloud" | "included_local" | "none" | null;
  summary: string;
  reasons: string[];
  featureAssertionIds?: string[];
  sourceIds?: string[];
  storageAlternatives?: StorageAlternativeOptionDto[];
}

export interface UsageScenarioDto {
  installationEnvironment?: "indoor" | "outdoor";
  cloudBackupEnabled?: boolean;
  expandedLocalStorage?: boolean;
  usageProfile?: UsageProfile;
  storagePreference?: StoragePreference;
  billingPreference?: "monthly" | "annual" | "lowest";
}

export interface AnalyzeProductRequestDto {
  productId: string;
  offerId?: string;
  setupId?: string;
  customSetup?: CustomUserSetupDto;
  integrations?: IntegrationRequestDto[];
  includeCompatibility?: boolean;
  horizonMonths: number;
  currency: string;
  region?: string;
  asOf?: string;
  analysisMode?: "illustrative" | "verified";
  usageScenario?: UsageScenarioDto;
}

export interface OwnershipAnalysisResponseDto {
  productId: string;
  product: ProductNodeDto;
  selectedOfferId: string | null;
  setupId: string | null;
  setupSource: "seeded" | "custom" | "none";
  horizonMonths: number;
  currency: string;
  region: string | null;
  asOf: string;
  catalogContext?: CatalogContext;
  dataClassification: DataClassification;
  estimateEligibility?: "eligible" | "unsupported_feature" | "unknown_feature";
  acquisitionOnlyNote?: string | null;
  featureFulfillment?: FeatureFulfillmentDto;
  baseline: OwnershipEstimateDto;
  incremental: OwnershipEstimateDto;
  costBreakdown: CostBreakdownLineDto[];
  applicableDependencyPaths: Array<{
    hopDepth: number;
    nodeIds: string[];
    dependencyIds: string[];
    conditionCodes: string[];
  }>;
  optionalAddons: OptionalAddonDto[];
  evidence: ProductEvidenceBundleDto;
  unknownCosts: CostBreakdownLineDto[];
  warnings: AnalysisIssueDto[];
  assumptions: string[];
  coverage: {
    catalogCoverage: string;
    includedCategories: string[];
    excludedCategories: string[];
  };
  compatibility?: CompatibilityAssessmentDto;
}

export interface CompareProductsRequestDto {
  products: Array<string | { productId: string; offerId?: string }>;
  setupId?: string;
  customSetup?: CustomUserSetupDto;
  integrations?: IntegrationRequestDto[];
  includeCompatibility?: boolean;
  horizonMonths: number;
  currency: string;
  region?: string;
  asOf?: string;
  usageScenario?: UsageScenarioDto;
}

export interface ComparisonRankingSectionDto {
  ranked: Array<{
    rank: number;
    productId: string;
    productName: string;
    totalMinor: number;
    deltaFromLowestMinor: number;
    tiedWithProductIds: string[];
  }>;
  excluded: Array<{
    productId: string;
    productName: string;
    status: string;
    reasons: string[];
  }>;
  hasUnresolvedAlternatives: boolean;
  unconditionalLowestProductId: string | null;
  summaryMessage: string;
}

export interface ProductComparisonResponseDto {
  horizonMonths: number;
  currency: string;
  region: string | null;
  setupId: string | null;
  setupSource: "seeded" | "custom" | "none";
  asOf: string;
  catalogContext?: CatalogContext;
  dataClassification: DataClassification;
  analyses: OwnershipAnalysisResponseDto[];
  baselineRanking: ComparisonRankingSectionDto;
  incrementalRanking: ComparisonRankingSectionDto;
  compatibilitySummary: {
    compatibleProductIds: string[];
    incompatibleProductIds: string[];
    unknownCompatibilityProductIds: string[];
    readyProductIds: string[];
    notReadyProductIds: string[];
    unknownReadinessProductIds: string[];
  } | null;
  compatibleOnlyBaselineRanking: ComparisonRankingSectionDto | null;
  compatibleOnlyIncrementalRanking: ComparisonRankingSectionDto | null;
  featureEligibleBaselineRanking?: ComparisonRankingSectionDto;
  featureEligibleIncrementalRanking?: ComparisonRankingSectionDto;
  featureAndCompatibilityBaselineRanking?: ComparisonRankingSectionDto | null;
  featureAndCompatibilityIncrementalRanking?: ComparisonRankingSectionDto | null;
}

export interface CompatibilityRequestDto {
  productId: string;
  setupId?: string;
  customSetup?: CustomUserSetupDto;
  integrations: IntegrationRequestDto[];
  region?: string;
  asOf?: string;
}

export interface CompatibilityAnalysisResponseDto extends CompatibilityAssessmentDto {
  productId: string;
  setupId: string | null;
  setupSource: "seeded" | "custom" | "none";
  region: string | null;
  asOf: string;
  dataClassification: DataClassification;
}

export interface SetupOptionsResponseDto {
  hubsAndAccessories: Array<{
    productId: string;
    name: string;
    manufacturer: string;
    productType: ProductType;
    dataClassification: DataClassification;
  }>;
  ecosystems: Array<{
    ecosystemId: string;
    name: string;
    vendor: string;
    dataClassification: DataClassification;
  }>;
  protocols: Array<{
    protocolId: string;
    name: string;
    version: string | null;
    frequencyBand: string | null;
    dataClassification: DataClassification;
  }>;
  requirements: Array<{
    requirementId: string;
    kind: string;
    key: string;
    operator: string;
    value: string;
    unit: string | null;
  }>;
  capabilityInputs: Array<{
    key: string;
    label: string;
    valueType: string;
    allowedValues?: string[];
    min?: number;
    max?: number;
    unit?: string;
    example?: string;
  }>;
  supportedIntegrationFeatureScopes: string[];
  seededSetups: Array<{
    setupId: string;
    name: string;
    region: string;
    currency: string;
    inventoryComplete: boolean;
  }>;
}

export interface UserSetupDetailResponseDto {
  setup: {
    setupId: string;
    name: string;
    region: string;
    currency: string;
    inventoryComplete: boolean;
    explicitlyAbsentProductIds: string[];
  };
  ownedProducts: Array<{
    product: ProductNodeDto;
    quantity: number;
    verifiedAt: string;
  }>;
  capabilities: Array<{
    requirementId: string;
    key: string;
    operator: string;
    value: string;
    unit: string | null;
  }>;
  ecosystems: Array<{ ecosystemId: string; name: string; vendor: string }>;
  protocols: Array<{ protocolId: string; name: string }>;
}

export interface ProductGraphResponseDto {
  productId: string;
  maxDepth: number;
  view: GraphViewMode;
  dataClassification: DataClassification;
  nodes: Array<{
    elementId: string;
    labels: string[];
    properties: Record<string, unknown>;
  }>;
  relationships: Array<{
    elementId: string;
    type: string;
    startElementId: string;
    endElementId: string;
    properties: Record<string, unknown>;
  }>;
}

export interface EvidenceInspectionPayload {
  title: string;
  subtitle?: string;
  assertionId?: string | null;
  observationId?: string | null;
  verificationStatus?: string | null;
  scope?: string | null;
  observedAt?: string | null;
  currency?: string | null;
  amountMinor?: number | null;
  dataClassification?: DataClassification | null;
  sources: SourceDto[];
  fallbackSourceIds?: string[];
  notes?: string | null;
}

export type AdvisorIntentDto =
  | "why_is_this_cheapest"
  | "compare_two_products"
  | "explain_cost_drivers"
  | "explain_hardware_or_subscription_dependency"
  | "explain_feature_limitation"
  | "explain_compatibility_or_readiness"
  | "counterfactual_setup_change"
  | "explain_unknowns_and_evidence"
  | "unsupported_out_of_scope";

export interface AdvisorCapabilitiesDto {
  mode: "disabled" | "llm_assisted";
  providerName: string;
  llmAssistedAvailable: boolean;
  supportedIntents: AdvisorIntentDto[];
  readOnly: boolean;
}

export interface AdvisorSectionDto {
  heading: string;
  body: string;
  citedFactIds: string[];
  citedSourceIds: string[];
  deepLink?: {
    label: string;
    to: string;
  };
}

export interface AdvisorResponseDto {
  intent: AdvisorIntentDto;
  mode: "deterministic" | "llm_assisted";
  fallbackUsed: boolean;
  status: "answered" | "unsupported";
  catalogContext: CatalogContext;
  headline: string;
  sections: AdvisorSectionDto[];
  citedFactIds: string[];
  citedSourceIds: string[];
  facts: Array<{
    factId: string;
    kind: string;
    productId: string;
    sourceIds: string[];
    [key: string]: unknown;
  }>;
  followUpSuggestions: Array<{
    label: string;
    intent: AdvisorIntentDto;
    question: string;
  }>;
  groundingCheck: {
    passed: boolean;
    violations: string[];
  };
  contextSignature: string;
}

export interface AdvisorRequestBaseDto {
  productIds: string[];
  primaryProductId?: string;
  secondaryProductId?: string;
  setupId?: string;
  customSetup?: CustomUserSetupDto;
  hypotheticalSetupId?: string;
  integrations?: IntegrationRequestDto[];
  horizonMonths: number;
  currency: string;
  perspective: "baseline" | "incremental";
  usageScenario?: UsageScenarioDto;
}
