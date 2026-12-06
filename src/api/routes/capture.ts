import type { FastifyInstance } from "fastify";
import type { ProductCaptureService } from "../../application/product-capture-service.js";
import { productCaptureCandidateSchema } from "../../contracts/schemas.js";
import { parseOrThrow } from "../errors.js";

export function registerCaptureRoute(
  app: FastifyInstance,
  captureService: ProductCaptureService
): void {
  app.post("/api/capture", async (request, reply) => {
    const contentType = request.headers["content-type"] ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return reply.status(415).send({
        error: {
          code: "UNSUPPORTED_MEDIA_TYPE",
          message: "POST /api/capture requires Content-Type: application/json.",
          details: [],
        },
      });
    }

    const input = parseOrThrow(
      productCaptureCandidateSchema,
      request.body,
      "capture candidate"
    );

    const result = await captureService.previewCapture(input);
    return reply.status(200).send(result);
  });
}
