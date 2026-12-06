import type { CatalogProductIdentityRecord } from "../domain/identity/resolve-identity.js";
import type {
  CatalogContext,
  CatalogSeedData,
  CatalogStats,
  CompatibilityAssertionDetail,
  DependencyAssertionRecord,
  FeatureAssertionRecord,
  GraphProjection,
  GraphViewMode,
  MandatoryDependencyItem,
  OfferWithDetails,
  OptionalAddonItem,
  PriceObservationWithSource,
  ProductCapabilitiesDetail,
  ProductCompatibilityRecord,
  ProductEvidenceBundle,
  ProductNode,
  ProductRequirementAssertionRecord,
  ProductRequirementItem,
  ProductType,
  ProductWithOfferSummary,
  RawDependencyPath,
  SchemaInitResult,
  SetupOptionsData,
  SharedDependencyItem,
  SubscriptionDependencyItem,
  UserSetupDetail,
} from "./types/graph.js";

export interface SeedResult {
  catalogVersion: string;
  bookmark: string | null;
  stats: CatalogStats;
}

/**
 * Technology-independent graph repository contract used by future M3/M4/M5 services.
 */
export interface GraphRepository {
  checkHealth(): Promise<boolean>;
  initializeSchema(): Promise<SchemaInitResult>;
  seedCatalog(catalog: CatalogSeedData): Promise<SeedResult>;
  listProducts(filter?: {
    productType?: ProductType;
    category?: string;
    catalogContext?: CatalogContext;
  }): Promise<ProductNode[]>;
  listProductsWithOfferSummaries(filter?: {
    productType?: ProductType;
    category?: string;
    catalogContext?: CatalogContext;
  }): Promise<ProductWithOfferSummary[]>;
  listProductIdentityRecords(): Promise<CatalogProductIdentityRecord[]>;
  getProduct(productId: string): Promise<ProductNode | null>;
  getOfferProductId(offerId: string): Promise<string | null>;
  getOffers(productId: string): Promise<OfferWithDetails[]>;
  getMandatoryDependencies(
    productId: string,
    maxDepth?: number
  ): Promise<MandatoryDependencyItem[]>;
  getDependencyPaths(
    productId: string,
    maxDepth?: number
  ): Promise<RawDependencyPath[]>;
  getDependencyAssertionsForProducts(
    productIds: string[]
  ): Promise<DependencyAssertionRecord[]>;
  getOptionalAddons(productId: string): Promise<OptionalAddonItem[]>;
  getSubscriptions(productId: string): Promise<SubscriptionDependencyItem[]>;
  getSubscriptionPrices(
    subscriptionId: string
  ): Promise<PriceObservationWithSource[]>;
  getCostItemPrices(costItemId: string): Promise<PriceObservationWithSource[]>;
  getRequirements(productId: string): Promise<ProductRequirementItem[]>;
  getRequirementsForProducts(
    productIds: string[]
  ): Promise<ProductRequirementAssertionRecord[]>;
  getRequirementAssertionsForProducts(
    productIds: string[]
  ): Promise<ProductRequirementAssertionRecord[]>;
  getCompatibilityAssertions(
    productId: string
  ): Promise<CompatibilityAssertionDetail[]>;
  getCompatibilityAssertionsForProducts(
    productIds: string[]
  ): Promise<ProductCompatibilityRecord[]>;
  getProductCapabilities(productId: string): Promise<ProductCapabilitiesDetail>;
  integrationTargetExists(
    targetKind: "Ecosystem" | "Protocol" | "Product",
    targetId: string
  ): Promise<{ exists: boolean; name: string | null }>;
  getEvidenceForProduct(productId: string): Promise<ProductEvidenceBundle>;
  getFeatureAssertions(productId: string): Promise<FeatureAssertionRecord[]>;
  getSharedDependencies(
    leftProductId: string,
    rightProductId: string,
    maxDepth?: number
  ): Promise<SharedDependencyItem[]>;
  getUserSetup(setupId: string): Promise<UserSetupDetail | null>;
  getSetupOptions(filter?: { catalogContext?: CatalogContext }): Promise<SetupOptionsData>;
  getProductGraph(
    productId: string,
    maxDepth?: number,
    view?: GraphViewMode
  ): Promise<GraphProjection>;
  getCatalogStats(catalogContext?: CatalogContext): Promise<CatalogStats>;
}
