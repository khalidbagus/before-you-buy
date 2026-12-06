import type { FastifyInstance } from "fastify";
import type { OwnershipAnalysisService } from "../../application/ownership-analysis-service.js";
import { analyzeProductRequestSchema } from "../../contracts/schemas.js";
import { parseOrThrow } from "../errors.js";

export function registerAnalyzeRoute(
  app: FastifyInstance,
  analysisService: OwnershipAnalysisService
): void {
  app.post("/api/analyze", async (request) => {
    const body = parseOrThrow(
      analyzeProductRequestSchema,
      request.body,
      "analysis request"
    );
    return analysisService.analyze(body);
  });
}
