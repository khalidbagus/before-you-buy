import type { CatalogProductIdentityRecord } from "../domain/identity/resolve-identity.js";
import type { GraphQueryExecutor } from "./executor.js";
import {
  getCompatibilityAssertions,
  getCompatibilityAssertionsForProducts,
  getProductCapabilities,
  integrationTargetExists,
} from "./queries/compatibility.js";
import {
  getCostItemPrices,
  getDependencyPaths,
  getMandatoryDependencies,
  getOptionalAddons,
  getProductGraph,
  getSharedDependencies,
  getSubscriptionPrices,
  getSubscriptions,
} from "./queries/dependencies.js";
import {
  getOfferProductId,
  getOffers,
  getProduct,
  getRequirements,
  listProductIdentityRecords,
  listProducts,
  listProductsWithOfferSummaries,
} from "./queries/products.js";
import {
  getDependencyAssertionsForProducts,
  getEvidenceForProduct,
  getFeatureAssertions,
} from "./queries/provenance.js";
import {
  getRequirementAssertionsForProducts,
  getRequirementsForProducts,
} from "./queries/requirements.js";
import { getSetupOptions, getUserSetup } from "./queries/setups.js";
import type { GraphRepository, SeedResult } from "./repository.js";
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

/**
 * Runtime-neutral GraphRepository base class delegating all 28 read/health/stats
 * operations to a `GraphQueryExecutor`. Subclasses provide runtime-specific
 * schema initialization and catalog seeding.
 */
export abstract class BaseGraphRepository implements GraphRepository {
  protected constructor(protected readonly executor: GraphQueryExecutor) {}

  getQueryExecutor(): GraphQueryExecutor {
    return this.executor;
  }

  abstract initializeSchema(): Promise<SchemaInitResult>;
  abstract seedCatalog(catalog: CatalogSeedData): Promise<SeedResult>;

  async checkHealth(): Promise<boolean> {
    try {
      const res = await this.executor.queryAsync("RETURN 1 AS ok");
      return res.rows.length === 1 && Number(res.rows[0].ok) === 1;
    } catch {
      return false;
    }
  }

  listProducts(filter?: {
    productType?: ProductType;
    category?: string;
    catalogContext?: CatalogContext;
  }): Promise<ProductNode[]> {
    return listProducts(this.executor, filter);
  }

  listProductsWithOfferSummaries(filter?: {
    productType?: ProductType;
    category?: string;
    catalogContext?: CatalogContext;
  }): Promise<ProductWithOfferSummary[]> {
    return listProductsWithOfferSummaries(this.executor, filter);
  }

  listProductIdentityRecords(): Promise<CatalogProductIdentityRecord[]> {
    return listProductIdentityRecords(this.executor);
  }

  getProduct(productId: string): Promise<ProductNode | null> {
    return getProduct(this.executor, productId);
  }

  getOfferProductId(offerId: string): Promise<string | null> {
    return getOfferProductId(this.executor, offerId);
  }

  getOffers(productId: string): Promise<OfferWithDetails[]> {
    return getOffers(this.executor, productId);
  }

  getMandatoryDependencies(
    productId: string,
    maxDepth?: number
  ): Promise<MandatoryDependencyItem[]> {
    return getMandatoryDependencies(this.executor, productId, maxDepth);
  }

  getDependencyPaths(
    productId: string,
    maxDepth?: number
  ): Promise<RawDependencyPath[]> {
    return getDependencyPaths(this.executor, productId, maxDepth);
  }

  getDependencyAssertionsForProducts(
    productIds: string[]
  ): Promise<DependencyAssertionRecord[]> {
    return getDependencyAssertionsForProducts(this.executor, productIds);
  }

  getOptionalAddons(productId: string): Promise<OptionalAddonItem[]> {
    return getOptionalAddons(this.executor, productId);
  }

  getSubscriptions(productId: string): Promise<SubscriptionDependencyItem[]> {
    return getSubscriptions(this.executor, productId);
  }

  getSubscriptionPrices(
    subscriptionId: string
  ): Promise<PriceObservationWithSource[]> {
    return getSubscriptionPrices(this.executor, subscriptionId);
  }

  getCostItemPrices(costItemId: string): Promise<PriceObservationWithSource[]> {
    return getCostItemPrices(this.executor, costItemId);
  }

  getRequirements(productId: string): Promise<ProductRequirementItem[]> {
    return getRequirements(this.executor, productId);
  }

  getRequirementsForProducts(
    productIds: string[]
  ): Promise<ProductRequirementAssertionRecord[]> {
    return getRequirementsForProducts(this.executor, productIds);
  }

  getRequirementAssertionsForProducts(
    productIds: string[]
  ): Promise<ProductRequirementAssertionRecord[]> {
    return getRequirementAssertionsForProducts(this.executor, productIds);
  }

  getCompatibilityAssertions(
    productId: string
  ): Promise<CompatibilityAssertionDetail[]> {
    return getCompatibilityAssertions(this.executor, productId);
  }

  getCompatibilityAssertionsForProducts(
    productIds: string[]
  ): Promise<ProductCompatibilityRecord[]> {
    return getCompatibilityAssertionsForProducts(this.executor, productIds);
  }

  getProductCapabilities(productId: string): Promise<ProductCapabilitiesDetail> {
    return getProductCapabilities(this.executor, productId);
  }

  integrationTargetExists(
    targetKind: "Ecosystem" | "Protocol" | "Product",
    targetId: string
  ): Promise<{ exists: boolean; name: string | null }> {
    return integrationTargetExists(this.executor, targetKind, targetId);
  }

  getEvidenceForProduct(productId: string): Promise<ProductEvidenceBundle> {
    return getEvidenceForProduct(this.executor, productId);
  }

  getFeatureAssertions(productId: string): Promise<FeatureAssertionRecord[]> {
    return getFeatureAssertions(this.executor, productId);
  }

  getSharedDependencies(
    leftProductId: string,
    rightProductId: string,
    maxDepth?: number
  ): Promise<SharedDependencyItem[]> {
    return getSharedDependencies(
      this.executor,
      leftProductId,
      rightProductId,
      maxDepth
    );
  }

  getUserSetup(setupId: string): Promise<UserSetupDetail | null> {
    return getUserSetup(this.executor, setupId);
  }

  getSetupOptions(filter?: {
    catalogContext?: CatalogContext;
  }): Promise<SetupOptionsData> {
    return getSetupOptions(this.executor, filter);
  }

  getProductGraph(
    productId: string,
    maxDepth?: number,
    view?: GraphViewMode
  ): Promise<GraphProjection> {
    return getProductGraph(this.executor, productId, maxDepth, view);
  }

  async getCatalogStats(catalogContext?: CatalogContext): Promise<CatalogStats> {
    const params: Record<string, string> = catalogContext
      ? { catalogContext }
      : {};
    const nodeRes = await this.executor.queryAsync(
      `MATCH (n)
       WHERE NOT n:_InitMeta
       ${catalogContext ? "AND COALESCE(n.catalogContext, 'illustrative') = $catalogContext" : ""}
       UNWIND labels(n) AS label
       RETURN label, count(n) AS count
       ORDER BY label ASC`,
      params
    );

    const relRes = await this.executor.queryAsync(
      `MATCH (a)-[r]->(b)
       WHERE NOT a:_InitMeta AND NOT b:_InitMeta
       ${catalogContext ? "AND COALESCE(r.catalogContext, 'illustrative') = $catalogContext" : ""}
       RETURN type(r) AS relType, count(r) AS count
       ORDER BY relType ASC`,
      params
    );

    const nodesByLabel: Record<string, number> = {};
    let totalNodes = 0;
    for (const row of nodeRes.rows) {
      const count = Number(row.count);
      nodesByLabel[String(row.label)] = count;
      totalNodes += count;
    }

    const relationshipsByType: Record<string, number> = {};
    let totalRelationships = 0;
    for (const row of relRes.rows) {
      const count = Number(row.count);
      relationshipsByType[String(row.relType)] = count;
      totalRelationships += count;
    }

    return {
      totalNodes,
      totalRelationships,
      nodesByLabel,
      relationshipsByType,
    };
  }
}
