import type {
  AnalyzeProductRequest,
  CompareProductsRequest,
} from "../../contracts/schemas.js";
import type { GraphRepository } from "../../graph/repository.js";
import type {
  CatalogContext,
  ProductEvidenceBundle,
  SetupOptionsData,
} from "../../graph/types/graph.js";
import type {
  OwnershipAnalysisResponse,
  OwnershipAnalysisService,
} from "../ownership-analysis-service.js";
import type {
  ProductComparisonResponse,
  ProductComparisonService,
} from "../product-comparison-service.js";

/**
 * Strictly read-only intelligence tool registry used by the Advisor.
 * Never exposes write or mutation methods on Relate.
 */
export class AdvisorIntelligenceTools {
  constructor(
    private readonly repo: GraphRepository,
    private readonly analysisService: OwnershipAnalysisService,
    private readonly comparisonService: ProductComparisonService
  ) {}

  analyzeProduct(
    request: AnalyzeProductRequest
  ): Promise<OwnershipAnalysisResponse> {
    return this.analysisService.analyze(request);
  }

  compareProducts(
    request: CompareProductsRequest
  ): Promise<ProductComparisonResponse> {
    return this.comparisonService.compare(request);
  }

  getProductEvidence(productId: string): Promise<ProductEvidenceBundle> {
    return this.repo.getEvidenceForProduct(productId);
  }

  getSetupOptions(catalogContext?: CatalogContext): Promise<SetupOptionsData> {
    return this.repo.getSetupOptions(
      catalogContext ? { catalogContext } : undefined
    );
  }
}
