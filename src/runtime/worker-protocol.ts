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
import type { AdvisorResponse } from "../domain/advisor/types.js";
import type {
  GraphProjection,
  GraphViewMode,
  ProductNode,
  ProductWithOfferSummary,
  SetupOptionsData,
  UserSetupDetail,
} from "../graph/types/graph.js";
import type {
  AdvisorAskRequest,
  AdvisorCapabilitiesResponse,
  AdvisorExplainRequest,
  GetProductDetailResult,
  GetProductGraphInput,
  GetSetupOptionsInput,
  InitializeRuntimeOptions,
  IntelligenceError,
  ListProductsInput,
  RuntimeStatus,
} from "./intelligence-client.js";

export type WorkerOperationMap = {
  initialize: InitializeRuntimeOptions | undefined;
  getRuntimeStatus: undefined;
  dispose: undefined;
  listProducts: ListProductsInput | undefined;
  getProduct: { productId: string };
  getProductGraph: GetProductGraphInput;
  getSetup: { setupId: string };
  getSetupOptions: GetSetupOptionsInput | undefined;
  analyzeOwnership: AnalyzeProductRequest;
  compareProducts: CompareProductsRequest;
  analyzeCompatibility: CompatibilityRequest;
  resolveCapture: ProductCaptureCandidateRequest;
  getAdvisorCapabilities: undefined;
  explain: AdvisorExplainRequest;
  ask: AdvisorAskRequest;
};

export type WorkerResultMap = {
  initialize: RuntimeStatus;
  getRuntimeStatus: RuntimeStatus;
  dispose: { disposed: boolean };
  listProducts: { products: ProductNode[] | ProductWithOfferSummary[] };
  getProduct: GetProductDetailResult;
  getProductGraph: GraphProjection & {
    productId: string;
    maxDepth: number;
    view: GraphViewMode;
  };
  getSetup: UserSetupDetail;
  getSetupOptions: SetupOptionsData;
  analyzeOwnership: OwnershipAnalysisResponse;
  compareProducts: ProductComparisonResponse;
  analyzeCompatibility: CompatibilityAnalysisResponse;
  resolveCapture: CapturePreviewResponse;
  getAdvisorCapabilities: AdvisorCapabilitiesResponse;
  explain: AdvisorResponse;
  ask: AdvisorResponse;
};

export type WorkerOperation = keyof WorkerOperationMap;

export type WorkerRequest<K extends WorkerOperation = WorkerOperation> = {
  requestId: string;
  generation: number;
  operation: K;
  payload: WorkerOperationMap[K];
};

export type WorkerResponse<K extends WorkerOperation = WorkerOperation> =
  | {
      requestId: string;
      generation: number;
      operation: K;
      ok: true;
      data: WorkerResultMap[K];
    }
  | {
      requestId: string;
      generation: number;
      operation: K;
      ok: false;
      error: IntelligenceError;
    };
