import type { FastifyInstance } from "fastify";
import { catalogContextQuerySchema } from "../../contracts/schemas.js";
import type { GraphRepository } from "../../graph/repository.js";
import { parseOrThrow } from "../errors.js";

const CAPABILITY_INPUT_DEFINITIONS = [
  {
    key: "wifiBands",
    label: "Supported Wi-Fi Bands",
    valueType: "string[]",
    allowedValues: ["2.4 GHz", "5 GHz", "6 GHz"],
  },
  {
    key: "ethernetAvailable",
    label: "Router Ethernet Available",
    valueType: "boolean",
  },
  {
    key: "ethernetPorts",
    label: "Free Router Ethernet Ports",
    valueType: "integer",
    min: 0,
    max: 64,
  },
  {
    key: "iosVersion",
    label: "iOS Version",
    valueType: "version",
    example: "17.2",
  },
  {
    key: "androidVersion",
    label: "Android Version",
    valueType: "version",
    example: "14.0",
  },
  {
    key: "microsdCapacityGb",
    label: "Available MicroSD Capacity (GB)",
    valueType: "number",
    unit: "GB",
  },
  {
    key: "explicitlyUnsupported",
    label: "Explicitly Absent Capabilities",
    valueType: "string[]",
  },
] as const;

const SUPPORTED_FEATURE_SCOPES = [
  "voice_and_live_view",
  "live_view",
  "continuous_recording",
  "homekit_secure_video",
  "local_rtsp_integration",
  "matter_bridge_pairing",
  "protocol_pairing",
  "local_control",
] as const;

export function registerSetupOptionsRoute(
  app: FastifyInstance,
  repo: GraphRepository
): void {
  app.get("/api/setup-options", async (request) => {
    const query = parseOrThrow(
      catalogContextQuerySchema,
      request.query ?? {},
      "query parameters"
    );
    const catalogContext = query.catalogContext ?? "illustrative";
    const options = await repo.getSetupOptions({ catalogContext });
    return {
      catalogContext,
      hubsAndAccessories: options.hubsAndAccessories.map((p) => ({
        productId: p.productId,
        name: p.name,
        manufacturer: p.manufacturer,
        productType: p.productType,
        catalogContext: p.catalogContext ?? "illustrative",
        dataClassification: p.dataClassification,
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
      capabilityInputs: CAPABILITY_INPUT_DEFINITIONS,
      supportedIntegrationFeatureScopes: SUPPORTED_FEATURE_SCOPES,
      seededSetups: options.seededSetups,
    };
  });
}
