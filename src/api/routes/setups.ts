import type { FastifyInstance } from "fastify";
import { ApplicationError } from "../../application/errors.js";
import { setupIdParamSchema } from "../../contracts/schemas.js";
import type { GraphRepository } from "../../graph/repository.js";
import { parseOrThrow } from "../errors.js";

export function registerSetupRoutes(
  app: FastifyInstance,
  repo: GraphRepository
): void {
  app.get("/api/setups/:setupId", async (request) => {
    const { setupId } = parseOrThrow(
      setupIdParamSchema,
      request.params,
      "path parameters"
    );

    const setup = await repo.getUserSetup(setupId);
    if (!setup) {
      throw new ApplicationError(
        404,
        "SETUP_NOT_FOUND",
        `UserSetup '${setupId}' does not exist.`
      );
    }

    return setup;
  });
}
