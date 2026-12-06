import type {
  AdvisorAskInput,
  AdvisorExplainInput,
  AdvisorService,
} from "../application/advisor/advisor-service.js";
import type { CompatibilityAnalysisResponse } from "../application/compatibility-analysis-service.js";
import type { OwnershipAnalysisResponse } from "../application/ownership-analysis-service.js";
import type { CapturePreviewResponse } from "../application/product-capture-service.js";
import type { ProductComparisonResponse } from "../application/product-comparison-service.js";
import type {
  AnalyzeProductRequest,
  CompareProductsRequest,
  CompatibilityRequest,
  ProductCaptureCandidateRequest,
} from "../contracts/schemas.js";

export type AdvisorCapabilitiesResponse = ReturnType<
  AdvisorService["getCapabilities"]
>;
export type AdvisorExplainRequest = AdvisorExplainInput;
export type AdvisorAskRequest = AdvisorAskInput;
import type { AdvisorResponse } from "../domain/advisor/types.js";
import type {
  CatalogContext,
  GraphProjection,
  GraphViewMode,
  OfferWithDetails,
  ProductNode,
  ProductType,
  ProductWithOfferSummary,
  SetupOptionsData,
  UserSetupDetail,
} from "../graph/types/graph.js";

export type RuntimeLifecycleState =
  | "NOT_STARTED"
  | "INITIALIZING"
  | "READY"
  | "FAILED"
  | "RECOVERING"
  | "DISPOSED";

export type RuntimeStorageMode = "opfs" | "memory" | null;

export interface IntelligenceError {
  code: string;
  message: string;
  statusCode?: number;
  isWasmTrap?: boolean;
  details?: Array<{ path?: string; message: string }>;
}

export interface RuntimeStatus {
  state: RuntimeLifecycleState;
  engine: "relate-wasm";
  engineVersion: string;
  schemaVersion: string;
  catalogFingerprint: string | null;
  storageMode: RuntimeStorageMode;
  requestedStorageMode: "opfs" | "memory" | null;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  storeName: string | null;
  recoveredFromIncomplete: boolean;
  reseeded: boolean;
  generation: number;
  error: IntelligenceError | null;
}

export interface ListProductsInput {
  productType?: ProductType;
  category?: string;
  catalogContext?: CatalogContext;
  includeOfferSummary?: boolean;
}

export interface GetProductDetailResult {
  product: ProductNode;
  offers: OfferWithDetails[];
}

export interface GetProductGraphInput {
  productId: string;
  maxDepth?: number;
  view?: GraphViewMode;
}

export interface GetSetupOptionsInput {
  catalogContext?: CatalogContext;
}

export interface InitializeRuntimeOptions {
  storageMode?: "opfs" | "memory";
  storeName?: string;
  allowMemoryFallback?: boolean;
}

export interface IntelligenceClient {
  initialize(options?: InitializeRuntimeOptions): Promise<RuntimeStatus>;
  getRuntimeStatus(): Promise<RuntimeStatus>;
  dispose(): Promise<void>;

  listProducts(input?: ListProductsInput): Promise<{
    products: ProductNode[] | ProductWithOfferSummary[];
  }>;
  getProduct(productId: string): Promise<GetProductDetailResult>;
  getProductGraph(input: GetProductGraphInput): Promise<
    GraphProjection & { productId: string; maxDepth: number; view: GraphViewMode }
  >;
  getSetup(setupId: string): Promise<UserSetupDetail>;
  getSetupOptions(input?: GetSetupOptionsInput): Promise<SetupOptionsData>;

  analyzeOwnership(
    request: AnalyzeProductRequest
  ): Promise<OwnershipAnalysisResponse>;
  compareProducts(
    request: CompareProductsRequest
  ): Promise<ProductComparisonResponse>;
  analyzeCompatibility(
    request: CompatibilityRequest
  ): Promise<CompatibilityAnalysisResponse>;
  resolveCapture(
    request: ProductCaptureCandidateRequest
  ): Promise<CapturePreviewResponse>;

  getAdvisorCapabilities(): Promise<AdvisorCapabilitiesResponse>;
  explain(request: AdvisorExplainRequest): Promise<AdvisorResponse>;
  ask(request: AdvisorAskRequest): Promise<AdvisorResponse>;
}
