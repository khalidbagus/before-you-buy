import type { FastifyInstance } from "fastify";
import type { ProductComparisonService } from "../../application/product-comparison-service.js";
import { compareProductsRequestSchema } from "../../contracts/schemas.js";
import { parseOrThrow } from "../errors.js";

export function registerCompareRoute(
  app: FastifyInstance,
  comparisonService: ProductComparisonService
): void {
  app.post("/api/compare", async (request) => {
    const body = parseOrThrow(
      compareProductsRequestSchema,
      request.body,
      "comparison request"
    );
    return comparisonService.compare(body);
  });
}
