import type { FastifyInstance } from "fastify";
import type { GraphRepository } from "../../graph/repository.js";

export function registerHealthRoute(
  app: FastifyInstance,
  repo: GraphRepository
): void {
  app.get("/health", async (_request, reply) => {
    const ready = await repo.checkHealth();
    if (!ready) {
      return reply.status(503).send({
        status: "unavailable",
        database: "unavailable",
      });
    }

    return reply.status(200).send({
      status: "ok",
      database: "ready",
    });
  });
}
