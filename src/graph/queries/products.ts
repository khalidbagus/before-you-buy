import type { CatalogProductIdentityRecord } from "../../domain/identity/resolve-identity.js";
import type {
  GraphNodeValue,
  GraphQueryExecutor as QueryExecutor,
  GraphRelationshipValue,
} from "../executor.js";
import type {
  CatalogContext,
  OfferWithDetails,
  ProductNode,
  ProductOfferSummary,
  ProductRequirementItem,
  ProductType,
  ProductWithOfferSummary,
} from "../types/graph.js";
import {
  toMerchantNode,
  toOfferNode,
  toPriceObservationNode,
  toProductNode,
  toRequirementNode,
  toSourceNode,
} from "./helpers.js";

/** List products with optional productType, category, and catalogContext filters. */
export async function listProducts(
  executor: QueryExecutor,
  filter?: {
    productType?: ProductType;
    category?: string;
    catalogContext?: CatalogContext;
  }
): Promise<ProductNode[]> {
  const clauses: string[] = [];
  const params: Record<string, string> = {};
  if (filter?.productType) {
    clauses.push("p.productType = $productType");
    params.productType = filter.productType;
  }
  if (filter?.category) {
    clauses.push("p.category = $category");
    params.category = filter.category;
  }
  if (filter?.catalogContext) {
    clauses.push("COALESCE(p.catalogContext, 'illustrative') = $catalogContext");
    params.catalogContext = filter.catalogContext;
  }
  const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const res = await executor.queryAsync(
    `MATCH (p:Product)
     ${whereClause}
     RETURN p
     ORDER BY p.productType ASC, p.name ASC`,
    params
  );
  return res.rows.map((row) => toProductNode(row.p as GraphNodeValue));
}

/** List products with lowest eligible in-stock offer summary (single batch query). */
export async function listProductsWithOfferSummaries(
  executor: QueryExecutor,
  filter?: {
    productType?: ProductType;
    category?: string;
    catalogContext?: CatalogContext;
  }
): Promise<ProductWithOfferSummary[]> {
  const clauses: string[] = [];
  const params: Record<string, string> = {};
  if (filter?.productType) {
    clauses.push("p.productType = $productType");
    params.productType = filter.productType;
  }
  if (filter?.category) {
    clauses.push("p.category = $category");
    params.category = filter.category;
  }
  if (filter?.catalogContext) {
    clauses.push("COALESCE(p.catalogContext, 'illustrative') = $catalogContext");
    params.catalogContext = filter.catalogContext;
  }
  const whereClause = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";

  const res = await executor.queryAsync(
    `MATCH (p:Product)
     ${whereClause}
     OPTIONAL MATCH (p)-[:HAS_OFFER]->(o:Offer)-[:SOLD_BY]->(m:Merchant)
     OPTIONAL MATCH (o)-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)
     RETURN p, o, m, po
     ORDER BY p.productType ASC, p.name ASC, o.offerId ASC, po.observedAt DESC`,
    params
  );

  const byProduct = new Map<
    string,
    {
      product: ProductNode;
      offerBestObs: Map<
        string,
        {
          offerId: string;
          availability: string;
          merchantName: string;
          obs: ReturnType<typeof toPriceObservationNode>;
        }
      >;
    }
  >();

  for (const row of res.rows) {
    const product = toProductNode(row.p as GraphNodeValue);
    let entry = byProduct.get(product.productId);
    if (!entry) {
      entry = { product, offerBestObs: new Map() };
      byProduct.set(product.productId, entry);
    }

    if (row.o && row.m && row.po) {
      const offer = toOfferNode(row.o as GraphNodeValue);
      const merchant = toMerchantNode(row.m as GraphNodeValue);
      const obs = toPriceObservationNode(row.po as GraphNodeValue);
      if (
        offer.availability !== "in_stock" &&
        offer.availability !== "reference_msrp"
      ) {
        continue;
      }

      const existing = entry.offerBestObs.get(offer.offerId);
      if (
        !existing ||
        Date.parse(obs.observedAt) > Date.parse(existing.obs.observedAt)
      ) {
        entry.offerBestObs.set(offer.offerId, {
          offerId: offer.offerId,
          availability: offer.availability,
          merchantName: merchant.name,
          obs,
        });
      }
    }
  }

  const results: ProductWithOfferSummary[] = [];
  for (const entry of byProduct.values()) {
    const candidates = [...entry.offerBestObs.values()].filter(
      (c) => Number.isSafeInteger(c.obs.amountMinor) && c.obs.amountMinor >= 0
    );
    candidates.sort((a, b) => {
      const diff = a.obs.amountMinor - b.obs.amountMinor;
      if (diff !== 0) return diff;
      return a.offerId.localeCompare(b.offerId);
    });

    const best = candidates[0];
    const lowestOfferSummary: ProductOfferSummary | null = best
      ? {
          offerId: best.offerId,
          amountMinor: best.obs.amountMinor,
          currency: best.obs.currency,
          merchantName: best.merchantName,
          observationId: best.obs.observationId,
          observedAt: best.obs.observedAt,
          dataClassification: best.obs.dataClassification,
        }
      : null;

    results.push({
      product: entry.product,
      lowestOfferSummary,
    });
  }

  return results;
}

/** Lookup which productId owns a given offerId, or null if the offer does not exist. */
export async function getOfferProductId(
  executor: QueryExecutor,
  offerId: string
): Promise<string | null> {
  const res = await executor.queryAsync(
    `MATCH (p:Product)-[:HAS_OFFER]->(o:Offer {offerId: $offerId})
     RETURN p.productId AS productId`,
    { offerId }
  );
  if (res.rows.length === 0) {
    return null;
  }
  return String(res.rows[0].productId);
}

/** Q1: Retrieve a Product by productId. */
export async function getProduct(
  executor: QueryExecutor,
  productId: string
): Promise<ProductNode | null> {
  const res = await executor.queryAsync(
    `MATCH (p:Product {productId: $productId})
     RETURN p`,
    { productId }
  );
  if (res.rows.length === 0) {
    return null;
  }
  return toProductNode(res.rows[0].p as GraphNodeValue);
}

/** Q2: Retrieve offers, merchants, price observations, and supporting sources for a Product. */
export async function getOffers(
  executor: QueryExecutor,
  productId: string
): Promise<OfferWithDetails[]> {
  const res = await executor.queryAsync(
    `MATCH (p:Product {productId: $productId})-[:HAS_OFFER]->(o:Offer)-[:SOLD_BY]->(m:Merchant)
     OPTIONAL MATCH (o)-[:HAS_PRICE_OBSERVATION]->(po:PriceObservation)-[:SUPPORTED_BY]->(s:Source)
     RETURN o, m, po, s
     ORDER BY o.offerId ASC, po.observedAt DESC`,
    { productId }
  );

  const byOfferId = new Map<string, OfferWithDetails>();
  const seenObs = new Set<string>();

  for (const row of res.rows) {
    const offer = toOfferNode(row.o as GraphNodeValue);
    const merchant = toMerchantNode(row.m as GraphNodeValue);

    let entry = byOfferId.get(offer.offerId);
    if (!entry) {
      entry = { offer, merchant, priceObservations: [] };
      byOfferId.set(offer.offerId, entry);
    }

    if (row.po && row.s) {
      const observation = toPriceObservationNode(row.po as GraphNodeValue);
      const source = toSourceNode(row.s as GraphNodeValue);
      const obsKey = `${offer.offerId}:${observation.observationId}:${source.sourceId}`;
      if (!seenObs.has(obsKey)) {
        seenObs.add(obsKey);
        entry.priceObservations.push({ observation, source });
      }
    }
  }

  return [...byOfferId.values()];
}

/** Q6: Retrieve technical requirements associated with a Product. */
export async function getRequirements(
  executor: QueryExecutor,
  productId: string
): Promise<ProductRequirementItem[]> {
  const res = await executor.queryAsync(
    `MATCH (p:Product {productId: $productId})-[r:HAS_REQUIREMENT]->(req:Requirement)
     RETURN r, req
     ORDER BY req.requirementId ASC`,
    { productId }
  );

  return res.rows.map((row) => {
    const rel = row.r as GraphRelationshipValue;
    const req = toRequirementNode(row.req as GraphNodeValue);
    return {
      requirement: req,
      mandatory: Boolean(rel.properties.mandatory),
      conditionCode: String(rel.properties.conditionCode),
    };
  });
}

/** Retrieve canonical product identity records + merchant-scoped offer SKUs in one Relate query. */
export async function listProductIdentityRecords(
  executor: QueryExecutor
): Promise<CatalogProductIdentityRecord[]> {
  const res = await executor.queryAsync(
    `MATCH (p:Product)
     OPTIONAL MATCH (p)-[:HAS_OFFER]->(o:Offer)-[:SOLD_BY]->(m:Merchant)
     RETURN p, o, m
     ORDER BY p.productId ASC, o.offerId ASC`
  );

  const byProduct = new Map<string, CatalogProductIdentityRecord>();
  for (const row of res.rows) {
    const prodNode = row.p as GraphNodeValue;
    const product = toProductNode(prodNode);
    let record = byProduct.get(product.productId);
    if (!record) {
      const props = prodNode.properties ?? {};
      const gtins: string[] = [];
      if (typeof props.gtin === "string") gtins.push(props.gtin);
      if (Array.isArray(props.gtins)) {
        gtins.push(...props.gtins.filter((x): x is string => typeof x === "string"));
      }
      const mpns: string[] = [];
      if (typeof props.mpn === "string") mpns.push(props.mpn);
      if (Array.isArray(props.mpns)) {
        mpns.push(...props.mpns.filter((x): x is string => typeof x === "string"));
      }
      const aliases: string[] = [];
      if (Array.isArray(props.aliases)) {
        aliases.push(...props.aliases.filter((x): x is string => typeof x === "string"));
      }

      record = {
        product,
        gtins,
        mpns,
        aliases,
        offers: [],
      };
      byProduct.set(product.productId, record);
    }

    if (row.o && row.m) {
      const offer = toOfferNode(row.o as GraphNodeValue);
      const merchant = toMerchantNode(row.m as GraphNodeValue);
      if (!record.offers.some((existing) => existing.offerId === offer.offerId)) {
        record.offers.push({
          offerId: offer.offerId,
          sellerSku: offer.sellerSku,
          merchantName: merchant.name,
        });
      }
    }
  }

  return [...byProduct.values()];
}
