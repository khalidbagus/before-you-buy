export type DataClassification = "illustrative" | "verified";

export type CatalogContext = "illustrative" | "commercial";

export type ProductConfiguration =
  | "single_camera"
  | "addon_camera"
  | "starter_kit"
  | "hub"
  | "accessory";

export type ProductType = "camera" | "hub" | "accessory" | "storage_device";

export type SourceType =
  | "manufacturer_documentation"
  | "official_support_page"
  | "retailer_listing"
  | "community_report"
  | "synthetic_demo";

export type DependencyType = "required" | "optional";

export type VerificationStatus =
  | "verified"
  | "illustrative"
  | "disputed"
  | "superseded";

export type CompatibilityStatus = "compatible" | "incompatible";

export type DependencyTargetKind = "Product" | "Subscription" | "CostItem";

export type CostSharingPolicy = "shared" | "per_parent" | "unknown";

export type CatalogCoverage =
  | "complete_illustrative"
  | "complete_verified"
  | "partial"
  | "unverified";

export type CompatibilityTargetKind =
  | "Ecosystem"
  | "Protocol"
  | "Product"
  | "Requirement";

export interface ProductNode {
  productId: string;
  name: string;
  manufacturer: string;
  model: string;
  variant: string | null;
  productType: ProductType;
  category: string;
  region: string;
  dataClassification: DataClassification;
  catalogContext?: CatalogContext;
  productConfiguration?: ProductConfiguration | null;
  mpns?: string[];
  gtins?: string[];
  aliases?: string[];
  catalogCoverage: CatalogCoverage;
  createdAt: string;
  updatedAt: string;
}

/**
 * `reference_msrp` is a transitional modeling convention for curated commercial
 * catalog offers sourced from official manufacturer MSRP listings without live
 * merchant inventory verification.
 */
export type OfferAvailability =
  | "in_stock"
  | "reference_msrp"
  | "out_of_stock"
  | "preorder"
  | "unknown"
  | string;

export interface OfferNode {
  offerId: string;
  sellerSku: string;
  productUrl: string | null;
  region: string;
  availability: OfferAvailability;
  condition: string;
  dataClassification: DataClassification;
}

export interface MerchantNode {
  merchantId: string;
  name: string;
  domain: string | null;
  region: string;
  dataClassification: DataClassification;
}

export interface PriceObservationNode {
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

export interface SubscriptionNode {
  subscriptionId: string;
  name: string;
  provider: string;
  planType: string;
  freeTrialMonths: number;
  region: string;
  dataClassification: DataClassification;
}

export interface CostItemNode {
  costItemId: string;
  name: string;
  itemType: string;
  unit: string;
  firstReplacementMonth: number | null;
  replacementIntervalMonths: number | null;
  region: string;
  dataClassification: DataClassification;
}

export interface RequirementNode {
  requirementId: string;
  kind: string;
  key: string;
  operator: string;
  value: string;
  unit: string | null;
  region: string;
  dataClassification: DataClassification;
}

export interface EcosystemNode {
  ecosystemId: string;
  name: string;
  vendor: string;
  version: string | null;
  dataClassification: DataClassification;
}

export interface ProtocolNode {
  protocolId: string;
  name: string;
  version: string | null;
  frequencyBand: string | null;
  dataClassification: DataClassification;
}

export interface UserSetupNode {
  setupId: string;
  name: string;
  region: string;
  currency: string;
  inventoryComplete: boolean;
  explicitlyAbsentProductIds: string[];
  configuredProductIds?: string[];
  createdAt: string;
  updatedAt: string;
  catalogContext?: CatalogContext;
}

export interface SourceNode {
  sourceId: string;
  url: string | null;
  publisher: string;
  sourceType: SourceType;
  title: string;
  publishedAt: string | null;
  retrievedAt: string;
  contentHash: string | null;
  dataClassification: DataClassification;
}

export interface DependencyAssertionNode {
  assertionId: string;
  dependencyId: string;
  dependencyType: DependencyType;
  verificationStatus: VerificationStatus;
  mandatory: boolean;
  conditionCode: string;
  quantity: number;
  costSharingPolicy: CostSharingPolicy;
  scope: string;
  region: string;
  validFrom: string | null;
  validUntil: string | null;
  recordedAt: string;
  notes: string | null;
}

export interface CompatibilityAssertionNode {
  assertionId: string;
  status: CompatibilityStatus;
  verificationStatus: VerificationStatus;
  scope: string;
  region: string;
  firmwareRange: string | null;
  validFrom: string | null;
  validUntil: string | null;
  recordedAt: string;
  dataClassification: DataClassification;
  notes: string | null;
}

export interface RequirementAssertionNode {
  assertionId: string;
  verificationStatus: VerificationStatus;
  mandatory: boolean;
  conditionCode: string;
  scope: string;
  region: string;
  validFrom: string | null;
  validUntil: string | null;
  recordedAt: string;
  dataClassification: DataClassification;
  notes: string | null;
  lifecycleScope?: "initial_setup" | "ongoing_operation" | "both";
}

export type FeatureSupportStatus = "supported" | "unsupported" | "unknown";
export type FeatureFulfillmentMode =
  | "built_in"
  | "local_storage_option"
  | "subscription_option"
  | "hub_option"
  | "none";

export interface FeatureAssertionNode {
  assertionId: string;
  featureCode: string;
  supportStatus: FeatureSupportStatus;
  fulfillmentMode: FeatureFulfillmentMode;
  verificationStatus: VerificationStatus;
  targetKind: "Subscription" | "CostItem" | "Product" | null;
  targetId: string | null;
  scope: string;
  region: string;
  recordedAt: string;
  dataClassification: DataClassification;
  notes: string | null;
  catalogContext?: CatalogContext;
}

export interface FeatureAssertionSeed {
  productId: string;
  assertion: FeatureAssertionNode;
  sourceId: string;
}

export interface RequirementAssertionSeed {
  productId: string;
  requirementId: string;
  assertion: RequirementAssertionNode;
  sourceId: string;
}

export interface OfferLinkSeed {
  productId: string;
  merchantId: string;
  offer: OfferNode;
  priceObservations: Array<{
    observation: PriceObservationNode;
    sourceId: string;
  }>;
}

export interface SubscriptionPriceSeed {
  subscriptionId: string;
  observation: PriceObservationNode;
  sourceId: string;
}

export interface CostItemPriceSeed {
  costItemId: string;
  observation: PriceObservationNode;
  sourceId: string;
}

export interface DependencySeed {
  sourceProductId: string;
  targetKind: DependencyTargetKind;
  targetId: string;
  assertion: DependencyAssertionNode;
  sourceId: string;
}

export interface ProductRequirementSeed {
  productId: string;
  requirementId: string;
  mandatory: boolean;
  conditionCode: string;
}

export interface ProductSupportSeed {
  productId: string;
  targetKind: "Protocol" | "Ecosystem";
  targetId: string;
}

export interface CompatibilitySeed {
  productId: string;
  targetKind: CompatibilityTargetKind;
  targetId: string;
  assertion: CompatibilityAssertionNode;
  sourceId: string;
}

export interface UserSetupSeed {
  setup: UserSetupNode;
  ownedProducts: Array<{
    productId: string;
    quantity: number;
    verifiedAt: string;
  }>;
  capabilityRequirementIds: string[];
  ecosystemIds: string[];
  protocolIds: string[];
}

export interface CatalogSeedData {
  catalogVersion: string;
  products: ProductNode[];
  merchants: MerchantNode[];
  subscriptions: SubscriptionNode[];
  costItems: CostItemNode[];
  requirements: RequirementNode[];
  ecosystems: EcosystemNode[];
  protocols: ProtocolNode[];
  sources: SourceNode[];
  offers: OfferLinkSeed[];
  subscriptionPrices: SubscriptionPriceSeed[];
  costItemPrices: CostItemPriceSeed[];
  dependencies: DependencySeed[];
  productRequirements: ProductRequirementSeed[];
  requirementAssertions: RequirementAssertionSeed[];
  productSupports: ProductSupportSeed[];
  compatibilityAssertions: CompatibilitySeed[];
  featureAssertions?: FeatureAssertionSeed[];
  userSetups: UserSetupSeed[];
}

export interface PriceObservationWithSource {
  observation: PriceObservationNode;
  source: SourceNode;
}

export interface OfferWithDetails {
  offer: OfferNode;
  merchant: MerchantNode;
  priceObservations: PriceObservationWithSource[];
}

export interface DependencyChainStep {
  dependencyId: string;
  assertionId: string;
  mandatory: boolean;
  conditionCode: string;
  quantity: number;
  costSharingPolicy: CostSharingPolicy;
  verificationStatus: VerificationStatus;
  region: string;
}

export interface RawDependencyNode {
  kind: DependencyTargetKind;
  id: string;
  name: string;
  properties: Record<string, unknown>;
}

export interface RawDependencyEdge {
  dependencyId: string;
  assertionId: string;
  mandatory: boolean;
  conditionCode: string;
  quantity: number;
  costSharingPolicy: CostSharingPolicy;
  verificationStatus: VerificationStatus;
  region: string;
  sourceProductId: string;
  targetKind: DependencyTargetKind;
  targetId: string;
}

export interface RawDependencyPath {
  hopDepth: number;
  nodes: RawDependencyNode[];
  edges: RawDependencyEdge[];
  hasCycle: boolean;
}

export interface DependencyAssertionRecord {
  sourceProductId: string;
  targetKind: DependencyTargetKind;
  targetId: string;
  targetName: string;
  assertion: DependencyAssertionNode;
  sources: SourceNode[];
}

export interface UserSetupDetail {
  setup: UserSetupNode;
  ownedProducts: Array<{
    product: ProductNode;
    quantity: number;
    verifiedAt: string;
  }>;
  capabilities: RequirementNode[];
  ecosystems: EcosystemNode[];
  protocols: ProtocolNode[];
}

export interface MandatoryDependencyItem {
  targetKind: DependencyTargetKind;
  targetId: string;
  targetName: string;
  hopDepth: number;
  chain: DependencyChainStep[];
  targetProperties: Record<string, unknown>;
}

export interface OptionalAddonItem {
  targetKind: DependencyTargetKind;
  targetId: string;
  targetName: string;
  dependencyId: string;
  assertionId: string;
  mandatory: false;
  conditionCode: string;
  quantity: number;
  verificationStatus: VerificationStatus;
  region: string;
  targetProperties: Record<string, unknown>;
}

export interface SubscriptionDependencyItem {
  subscription: SubscriptionNode;
  mandatory: boolean;
  dependencyId: string;
  assertionId: string;
  conditionCode: string;
  verificationStatus: VerificationStatus;
  priceObservations: PriceObservationWithSource[];
}

export interface ProductRequirementItem {
  requirement: RequirementNode;
  mandatory: boolean;
  conditionCode: string;
}

export interface CompatibilityAssertionDetail {
  assertion: CompatibilityAssertionNode;
  targetKind: CompatibilityTargetKind;
  targetId: string;
  targetName: string;
  sources: SourceNode[];
}

export interface DependencyEvidenceItem {
  assertion: DependencyAssertionNode;
  targetKind: DependencyTargetKind;
  targetId: string;
  targetName: string;
  sources: SourceNode[];
}

export interface PriceEvidenceItem {
  subjectKind: "Offer" | "Subscription" | "CostItem";
  subjectId: string;
  subjectLabel: string;
  observation: PriceObservationNode;
  sources: SourceNode[];
}

export interface ProductEvidenceBundle {
  productId: string;
  priceEvidence: PriceEvidenceItem[];
  dependencyEvidence: DependencyEvidenceItem[];
  compatibilityEvidence: CompatibilityAssertionDetail[];
}

export interface SharedDependencyItem {
  targetKind: DependencyTargetKind;
  targetId: string;
  targetName: string;
  leftHopDepth: number;
  rightHopDepth: number;
}

export type GraphViewMode = "all" | "ownership" | "compatibility" | "evidence";

export interface ProductOfferSummary {
  offerId: string;
  amountMinor: number;
  currency: string;
  merchantName: string;
  observationId: string;
  observedAt: string;
  dataClassification: DataClassification;
}

export interface ProductWithOfferSummary {
  product: ProductNode;
  lowestOfferSummary: ProductOfferSummary | null;
}

export interface GraphProjectionNode {
  elementId: string;
  labels: string[];
  properties: Record<string, unknown>;
}

export interface GraphProjectionRelationship {
  elementId: string;
  type: string;
  startElementId: string;
  endElementId: string;
  properties: Record<string, unknown>;
}

export interface GraphProjection {
  nodes: GraphProjectionNode[];
  relationships: GraphProjectionRelationship[];
}

export interface SchemaInitResult {
  schemaVersion: string;
  constraintsExecuted: number;
  activeConstraints: Array<{
    name: string;
    labelsOrTypes: string[];
    properties: string[];
  }>;
}

export interface ProductRequirementAssertionRecord {
  productId: string;
  requirement: RequirementNode;
  mandatory: boolean;
  conditionCode: string;
  assertion: RequirementAssertionNode | null;
  sources: SourceNode[];
}

export interface ProductCompatibilityRecord {
  productId: string;
  assertion: CompatibilityAssertionNode;
  targetKind: CompatibilityTargetKind;
  targetId: string;
  targetName: string;
  sources: SourceNode[];
}

export interface FeatureAssertionRecord {
  productId: string;
  assertion: FeatureAssertionNode;
  sources: SourceNode[];
}

export interface ProductCapabilitiesDetail {
  productId: string;
  protocols: ProtocolNode[];
  ecosystems: EcosystemNode[];
}

export interface SetupOptionsData {
  hubsAndAccessories: ProductNode[];
  ecosystems: EcosystemNode[];
  protocols: ProtocolNode[];
  requirements: RequirementNode[];
  seededSetups: Array<{
    setupId: string;
    name: string;
    region: string;
    currency: string;
    inventoryComplete: boolean;
  }>;
}

export interface CatalogStats {
  totalNodes: number;
  totalRelationships: number;
  nodesByLabel: Record<string, number>;
  relationshipsByType: Record<string, number>;
}
