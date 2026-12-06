import type { FastifyInstance } from "fastify";
import type { CompatibilityAnalysisService } from "../../application/compatibility-analysis-service.js";
import { compatibilityRequestSchema } from "../../contracts/schemas.js";
import { parseOrThrow } from "../errors.js";

export function registerCompatibilityRoute(
  app: FastifyInstance,
  compatibilityService: CompatibilityAnalysisService
): void {
  app.post("/api/compatibility", async (request) => {
    const body = parseOrThrow(
      compatibilityRequestSchema,
      request.body,
      "compatibility request"
    );
    return compatibilityService.analyze(body);
  });
}
