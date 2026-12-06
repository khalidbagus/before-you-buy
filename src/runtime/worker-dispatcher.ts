import { z, ZodError } from "zod";
import { ApplicationError } from "../application/errors.js";
import {
  advisorAskRequestSchema,
  advisorExplainRequestSchema,
} from "../contracts/advisor.js";
import {
  analyzeProductRequestSchema,
  compareProductsRequestSchema,
  compatibilityRequestSchema,
  productCaptureCandidateSchema,
} from "../contracts/schemas.js";
import { GraphQueryError } from "../graph/executor.js";
import type { IntelligenceServices } from "./compose-services.js";
import type {
  IntelligenceError,
  RuntimeStatus,
} from "./intelligence-client.js";
import type { WorkerOperation, WorkerRequest } from "./worker-protocol.js";

const WORKER_OPERATIONS = [
  "initialize",
  "getRuntimeStatus",
  "dispose",
  "listProducts",
  "getProduct",
  "getProductGraph",
  "getSetup",
  "getSetupOptions",
  "analyzeOwnership",
  "compareProducts",
  "analyzeCompatibility",
  "resolveCapture",
  "getAdvisorCapabilities",
  "explain",
  "ask",
] as const;

export const workerEnvelopeSchema = z.object({
  requestId: z.string().trim().min(1).max(128),
  generation: z.number().int().nonnegative(),
  operation: z.enum(WORKER_OPERATIONS),
  payload: z.unknown().optional(),
});

const initializeRuntimeSchema = z
  .object({
    storageMode: z.enum(["opfs", "memory"]).optional(),
    storeName: z
      .string()
      .trim()
      .min(1)
      .max(128)
      .regex(/^[a-zA-Z0-9._-]+$/, "Invalid OPFS storeName.")
      .optional(),
    allowMemoryFallback: z.boolean().optional(),
  })
  .strict()
  .optional();

const listProductsSchema = z
  .object({
    productType: z
      .enum(["camera", "hub", "accessory", "storage_device"])
      .optional(),
    category: z.string().trim().min(1).max(128).optional(),
    catalogContext: z.enum(["illustrative", "commercial"]).optional(),
    includeOfferSummary: z.boolean().optional(),
  })
  .strict()
  .optional();

const getProductSchema = z
  .object({
    productId: z.string().trim().min(1).max(128),
  })
  .strict();

const getProductGraphSchema = z
  .object({
    productId: z.string().trim().min(1).max(128),
    maxDepth: z.number().int().min(1).max(8).optional(),
    view: z.enum(["all", "ownership", "compatibility", "evidence"]).optional(),
  })
  .strict();

const getSetupSchema = z
  .object({
    setupId: z.string().trim().min(1).max(128),
  })
  .strict();

const getSetupOptionsSchema = z
  .object({
    catalogContext: z.enum(["illustrative", "commercial"]).optional(),
  })
  .strict()
  .optional();

const emptyPayloadSchema = z.undefined().optional();

export interface DispatcherLifecycleHooks {
  getStatus: () => RuntimeStatus;
  initialize: (payload: unknown, generation: number) => Promise<RuntimeStatus>;
  dispose: () => Promise<void>;
}

export class WorkerDispatchError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "WorkerDispatchError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function mapToIntelligenceError(err: unknown): IntelligenceError {
  if (err instanceof ApplicationError || err instanceof WorkerDispatchError) {
    return {
      code: err.code,
      message: err.message,
      statusCode: err.statusCode,
    };
  }
  if (err instanceof ZodError) {
    return {
      code: "VALIDATION_ERROR",
      message: "Request validation failed.",
      statusCode: 400,
      details: err.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    };
  }
  if (err instanceof GraphQueryError) {
    return {
      code: err.kind.toUpperCase(),
      message: err.message,
      statusCode: err.kind === "storage_error" ? 503 : 500,
      isWasmTrap: err.isWasmTrap,
    };
  }
  return {
    code: "INTERNAL_ERROR",
    message: err instanceof Error ? err.message : String(err),
    statusCode: 500,
  };
}

export async function dispatchWorkerOperation(
  req: WorkerRequest,
  getServices: () => IntelligenceServices | null,
  lifecycle: DispatcherLifecycleHooks
): Promise<unknown> {
  const envCheck = workerEnvelopeSchema.safeParse(req);
  if (!envCheck.success) {
    const isUnsupportedOp =
      req &&
      typeof req === "object" &&
      typeof (req as { operation?: unknown }).operation === "string" &&
      !WORKER_OPERATIONS.includes(
        (req as { operation: string }).operation as WorkerOperation
      );

    if (isUnsupportedOp) {
      throw new WorkerDispatchError(
        400,
        "UNSUPPORTED_OPERATION",
        `Unsupported worker operation: ${String((req as { operation: string }).operation)}`
      );
    }

    throw new WorkerDispatchError(
      400,
      "INVALID_WORKER_REQUEST",
      "Malformed worker request envelope."
    );
  }

  const envelope = envCheck.data;
  const op = envelope.operation;

  if (op === "getRuntimeStatus") {
    emptyPayloadSchema.parse(envelope.payload);
    return lifecycle.getStatus();
  }
  if (op === "initialize") {
    const parsedInit = initializeRuntimeSchema.parse(envelope.payload);
    return lifecycle.initialize(parsedInit, envelope.generation);
  }
  if (op === "dispose") {
    emptyPayloadSchema.parse(envelope.payload);
    await lifecycle.dispose();
    return { disposed: true };
  }

  const services = getServices();
  const status = lifecycle.getStatus();
  if (!services || status.state !== "READY") {
    throw new WorkerDispatchError(
      503,
      "RUNTIME_NOT_READY",
      `Intelligence runtime is not READY (current state: ${status.state}).`
    );
  }

  if (status.generation > 0 && envelope.generation !== status.generation) {
    throw new WorkerDispatchError(
      409,
      "STALE_GENERATION",
      `Request generation (${envelope.generation}) does not match active worker session generation (${status.generation}).`
    );
  }

  switch (op) {
    case "listProducts": {
      const p = listProductsSchema.parse(envelope.payload) ?? {};
      if (p.includeOfferSummary) {
        const products = await services.repo.listProductsWithOfferSummaries({
          productType: p.productType,
          category: p.category,
          catalogContext: p.catalogContext,
        });
        return { products };
      }
      const products = await services.repo.listProducts({
        productType: p.productType,
        category: p.category,
        catalogContext: p.catalogContext,
      });
      return { products };
    }
    case "getProduct": {
      const p = getProductSchema.parse(envelope.payload);
      const product = await services.repo.getProduct(p.productId);
      if (!product) {
        throw new ApplicationError(
          404,
          "PRODUCT_NOT_FOUND",
          `Product '${p.productId}' was not found.`
        );
      }
      const [
        offers,
        requirements,
        directAndTransitiveMandatoryDependencies,
        optionalAddons,
        subscriptions,
        evidence,
      ] = await Promise.all([
        services.repo.getOffers(p.productId),
        services.repo.getRequirements(p.productId),
        services.repo.getMandatoryDependencies(p.productId, 5),
        services.repo.getOptionalAddons(p.productId),
        services.repo.getSubscriptions(p.productId),
        services.repo.getEvidenceForProduct(p.productId),
      ]);
      return {
        product,
        offers,
        requirements,
        directAndTransitiveMandatoryDependencies,
        optionalAddons,
        subscriptions,
        evidence,
      };
    }
    case "getProductGraph": {
      const p = getProductGraphSchema.parse(envelope.payload);
      const product = await services.repo.getProduct(p.productId);
      if (!product) {
        throw new ApplicationError(
          404,
          "PRODUCT_NOT_FOUND",
          `Product '${p.productId}' was not found.`
        );
      }
      const maxDepth = p.maxDepth ?? 5;
      const view = p.view ?? "all";
      const projection = await services.repo.getProductGraph(
        p.productId,
        maxDepth,
        view
      );
      const nodeElementIds = new Set(projection.nodes.map((n) => n.elementId));
      const consistentRelationships = projection.relationships.filter(
        (r) =>
          nodeElementIds.has(r.startElementId) &&
          nodeElementIds.has(r.endElementId)
      );
      return {
        productId: p.productId,
        maxDepth,
        view,
        dataClassification: product.dataClassification,
        nodes: projection.nodes,
        relationships: consistentRelationships,
      };
    }
    case "getSetup": {
      const p = getSetupSchema.parse(envelope.payload);
      const setup = await services.repo.getUserSetup(p.setupId);
      if (!setup) {
        throw new ApplicationError(
          404,
          "SETUP_NOT_FOUND",
          `UserSetup '${p.setupId}' was not found.`
        );
      }
      return setup;
    }
    case "getSetupOptions": {
      const p = getSetupOptionsSchema.parse(envelope.payload) ?? {};
      const catalogContext = p.catalogContext ?? "illustrative";
      const options = await services.repo.getSetupOptions({ catalogContext });
      return {
        catalogContext,
        hubsAndAccessories: options.hubsAndAccessories.map((prod) => ({
          productId: prod.productId,
          name: prod.name,
          manufacturer: prod.manufacturer,
          productType: prod.productType,
          catalogContext: prod.catalogContext ?? "illustrative",
          dataClassification: prod.dataClassification,
        })),
        ecosystems: options.ecosystems.map((e) => ({
          ecosystemId: e.ecosystemId,
          name: e.name,
          vendor: e.vendor,
          dataClassification: e.dataClassification,
        })),
        protocols: options.protocols.map((pr) => ({
          protocolId: pr.protocolId,
          name: pr.name,
          version: pr.version,
          frequencyBand: pr.frequencyBand,
          dataClassification: pr.dataClassification,
        })),
        requirements: options.requirements,
        capabilityInputs: [
          { key: "wifiBands", label: "Supported Wi-Fi Bands", valueType: "string[]", allowedValues: ["2.4 GHz", "5 GHz", "6 GHz"] },
          { key: "ethernetAvailable", label: "Router Ethernet Available", valueType: "boolean" },
          { key: "ethernetPorts", label: "Free Router Ethernet Ports", valueType: "integer", min: 0, max: 64 },
          { key: "iosVersion", label: "iOS Version", valueType: "version", example: "17.2" },
          { key: "androidVersion", label: "Android Version", valueType: "version", example: "14.0" },
          { key: "microsdCapacityGb", label: "Available MicroSD Capacity (GB)", valueType: "number", unit: "GB" },
          { key: "explicitlyUnsupported", label: "Explicitly Absent Capabilities", valueType: "string[]" },
        ],
        supportedIntegrationFeatureScopes: [
          "voice_and_live_view",
          "live_view",
          "continuous_recording",
          "homekit_secure_video",
          "local_rtsp_integration",
          "matter_bridge_pairing",
          "protocol_pairing",
          "local_control",
        ],
        seededSetups: options.seededSetups,
      };
    }
    case "analyzeOwnership": {
      const parsed = analyzeProductRequestSchema.parse(envelope.payload);
      return services.analysisService.analyze(parsed);
    }
    case "compareProducts": {
      const parsed = compareProductsRequestSchema.parse(envelope.payload);
      return services.comparisonService.compare(parsed);
    }
    case "analyzeCompatibility": {
      const parsed = compatibilityRequestSchema.parse(envelope.payload);
      return services.compatibilityService.analyze(parsed);
    }
    case "resolveCapture": {
      const parsed = productCaptureCandidateSchema.parse(envelope.payload);
      return services.captureService.previewCapture(parsed);
    }
    case "getAdvisorCapabilities": {
      emptyPayloadSchema.parse(envelope.payload);
      return services.advisorService.getCapabilities();
    }
    case "explain": {
      const parsed = advisorExplainRequestSchema.parse(envelope.payload);
      return services.advisorService.explain(parsed);
    }
    case "ask": {
      const parsed = advisorAskRequestSchema.parse(envelope.payload);
      return services.advisorService.ask(parsed);
    }
    default: {
      throw new WorkerDispatchError(
        400,
        "UNSUPPORTED_OPERATION",
        `Unsupported worker operation: ${String(op)}`
      );
    }
  }
}
