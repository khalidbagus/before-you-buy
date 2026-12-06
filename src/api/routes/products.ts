import type { FastifyInstance } from "fastify";
import { ApplicationError } from "../../application/errors.js";
import {
  listProductsQuerySchema,
  productGraphQuerySchema,
  productIdParamSchema,
} from "../../contracts/schemas.js";
import type { GraphRepository } from "../../graph/repository.js";
import { parseOrThrow } from "../errors.js";

export function registerProductRoutes(
  app: FastifyInstance,
  repo: GraphRepository
): void {
  app.get("/api/products", async (request) => {
    const query = parseOrThrow(
      listProductsQuerySchema,
      request.query ?? {},
      "query parameters"
    );
    const entries = await repo.listProductsWithOfferSummaries({
      ...query,
      catalogContext: query.catalogContext ?? "illustrative",
    });
    return {
      count: entries.length,
      catalogContext: query.catalogContext ?? "illustrative",
      filters: {
        productType: query.productType ?? null,
        category: query.category ?? null,
        catalogContext: query.catalogContext ?? "illustrative",
      },
      products: entries.map(({ product: p, lowestOfferSummary }) => ({
        productId: p.productId,
        name: p.name,
        manufacturer: p.manufacturer,
        model: p.model,
        variant: p.variant,
        productType: p.productType,
        productConfiguration: p.productConfiguration ?? null,
        category: p.category,
        region: p.region,
        catalogContext: p.catalogContext ?? "illustrative",
        dataClassification: p.dataClassification,
        catalogCoverage: p.catalogCoverage,
        lowestOfferSummary,
      })),
    };
  });

  app.get("/api/products/:productId", async (request) => {
    const { productId } = parseOrThrow(
      productIdParamSchema,
      request.params,
      "path parameters"
    );

    const product = await repo.getProduct(productId);
    if (!product) {
      throw new ApplicationError(
        404,
        "PRODUCT_NOT_FOUND",
        `Product '${productId}' does not exist.`
      );
    }

    const [
      offers,
      requirements,
      mandatoryDependencies,
      optionalAddons,
      subscriptions,
      evidence,
    ] = await Promise.all([
      repo.getOffers(productId),
      repo.getRequirements(productId),
      repo.getMandatoryDependencies(productId, 5),
      repo.getOptionalAddons(productId),
      repo.getSubscriptions(productId),
      repo.getEvidenceForProduct(productId),
    ]);

    return {
      product,
      offers,
      requirements,
      directAndTransitiveMandatoryDependencies: mandatoryDependencies,
      optionalAddons,
      subscriptions,
      evidence,
    };
  });

  app.get("/api/products/:productId/graph", async (request) => {
    const { productId } = parseOrThrow(
      productIdParamSchema,
      request.params,
      "path parameters"
    );
    const { maxDepth, view } = parseOrThrow(
      productGraphQuerySchema,
      request.query ?? {},
      "query parameters"
    );

    const product = await repo.getProduct(productId);
    if (!product) {
      throw new ApplicationError(
        404,
        "PRODUCT_NOT_FOUND",
        `Product '${productId}' does not exist.`
      );
    }

    const projection = await repo.getProductGraph(productId, maxDepth, view);
    const nodeElementIds = new Set(projection.nodes.map((n) => n.elementId));
    const consistentRelationships = projection.relationships.filter(
      (r) =>
        nodeElementIds.has(r.startElementId) && nodeElementIds.has(r.endElementId)
    );

    return {
      productId,
      maxDepth,
      view,
      dataClassification: product.dataClassification,
      nodes: projection.nodes,
      relationships: consistentRelationships,
    };
  });
}
