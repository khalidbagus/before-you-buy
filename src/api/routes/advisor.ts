import type { FastifyInstance } from "fastify";
import type { AdvisorService } from "../../application/advisor/advisor-service.js";
import {
  advisorAskRequestSchema,
  advisorExplainRequestSchema,
} from "../../contracts/advisor.js";

export function registerAdvisorRoutes(
  app: FastifyInstance,
  advisorService: AdvisorService
): void {
  app.get("/api/advisor/capabilities", async () => {
    return advisorService.getCapabilities();
  });

  app.post("/api/advisor/explain", async (request) => {
    const parsed = advisorExplainRequestSchema.parse(request.body);
    return advisorService.explain(parsed);
  });

  app.post("/api/advisor/ask", async (request) => {
    const parsed = advisorAskRequestSchema.parse(request.body);
    return advisorService.ask(parsed);
  });
}
