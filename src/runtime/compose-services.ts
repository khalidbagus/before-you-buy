import {
  AdvisorService,
  type AdvisorLlmProvider,
} from "../application/advisor/advisor-service.js";
import { AdvisorIntelligenceTools } from "../application/advisor/intelligence-tools.js";
import { DisabledAdvisorProvider } from "../application/advisor/providers/disabled-provider.js";
import { CaptureSessionRegistry } from "../application/capture-session-registry.js";
import { CompatibilityAnalysisService } from "../application/compatibility-analysis-service.js";
import { OwnershipAnalysisService } from "../application/ownership-analysis-service.js";
import { ProductCaptureService } from "../application/product-capture-service.js";
import { ProductComparisonService } from "../application/product-comparison-service.js";
import type { GraphRepository } from "../graph/repository.js";

export interface IntelligenceServiceCompositionOptions {
  priceMaxAgeDays?: number;
  advisorProvider?: AdvisorLlmProvider;
}

export interface IntelligenceServices {
  repo: GraphRepository;
  captureRegistry: CaptureSessionRegistry;
  analysisService: OwnershipAnalysisService;
  compatibilityService: CompatibilityAnalysisService;
  comparisonService: ProductComparisonService;
  captureService: ProductCaptureService;
  advisorTools: AdvisorIntelligenceTools;
  advisorService: AdvisorService;
}

/**
 * Runtime-neutral application-service composition used by both the native
 * Fastify API server and the browser Dedicated Intelligence Worker.
 */
export function createIntelligenceServices(
  repo: GraphRepository,
  options: IntelligenceServiceCompositionOptions = {}
): IntelligenceServices {
  const captureRegistry = new CaptureSessionRegistry();
  const analysisService = new OwnershipAnalysisService(repo, {
    priceMaxAgeDays: options.priceMaxAgeDays ?? 30,
    captureRegistry,
  });
  const compatibilityService = new CompatibilityAnalysisService(repo);
  const comparisonService = new ProductComparisonService(analysisService);
  const captureService = new ProductCaptureService(repo, captureRegistry);
  const advisorTools = new AdvisorIntelligenceTools(
    repo,
    analysisService,
    comparisonService
  );
  const advisorService = new AdvisorService(
    advisorTools,
    options.advisorProvider ?? new DisabledAdvisorProvider()
  );

  return {
    repo,
    captureRegistry,
    analysisService,
    compatibilityService,
    comparisonService,
    captureService,
    advisorTools,
    advisorService,
  };
}
