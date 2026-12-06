import type { UserSetupDetail } from "../../graph/types/graph.js";
import type {
  CustomUserSetupInput,
  NormalizedCapabilities,
  NormalizedUserSetup,
} from "./types.js";

function emptyCapabilities(): NormalizedCapabilities {
  return {
    wifiBands: null,
    ethernetAvailable: null,
    ethernetPorts: null,
    iosVersion: null,
    androidVersion: null,
    microsdCapacityGb: null,
    explicitlyUnsupported: [],
  };
}

export function normalizeSeededSetup(detail: UserSetupDetail): NormalizedUserSetup {
  const caps = emptyCapabilities();
  const wifiBands: string[] = [];

  for (const req of detail.capabilities) {
    switch (req.key) {
      case "wifi_band":
        wifiBands.push(req.value);
        break;
      case "ethernet_port":
        caps.ethernetAvailable = true;
        caps.ethernetPorts = Math.max(
          caps.ethernetPorts ?? 0,
          Number.parseInt(req.value, 10) || 1
        );
        break;
      case "ios_version":
        caps.iosVersion = req.value;
        break;
      case "android_version":
        caps.androidVersion = req.value;
        break;
      case "microsd_capacity":
        caps.microsdCapacityGb = Number.parseFloat(req.value) || null;
        break;
      default:
        break;
    }
  }

  if (wifiBands.length > 0) {
    caps.wifiBands = wifiBands;
  }

  return {
    sourceKind: "seeded",
    setupId: detail.setup.setupId,
    name: detail.setup.name,
    region: detail.setup.region,
    currency: detail.setup.currency,
    inventoryComplete: detail.setup.inventoryComplete,
    ownedProducts: detail.ownedProducts.map((o) => ({
      productId: o.product.productId,
      quantity: o.quantity,
      firmwareVersion: null,
    })),
    explicitlyAbsentProductIds: [...detail.setup.explicitlyAbsentProductIds],
    configuredProductIds: [...(detail.setup.configuredProductIds ?? [])],
    capabilities: caps,
    ecosystemIds: detail.ecosystems.map((e) => e.ecosystemId),
    protocolIds: detail.protocols.map((p) => p.protocolId),
  };
}

export function normalizeCustomSetup(
  custom: CustomUserSetupInput
): NormalizedUserSetup {
  const rawCaps = custom.capabilities;
  const ethernetPorts =
    rawCaps?.ethernetPorts !== undefined
      ? rawCaps.ethernetPorts
      : rawCaps?.ethernetAvailable === true
        ? 1
        : rawCaps?.ethernetAvailable === false
          ? 0
          : null;

  const unsupported = new Set(rawCaps?.explicitlyUnsupported ?? []);
  if (rawCaps?.ethernetAvailable === false || rawCaps?.ethernetPorts === 0) {
    unsupported.add("ethernet_port");
  }

  return {
    sourceKind: "custom",
    setupId: null,
    name: custom.name ?? "Custom Request Setup",
    region: custom.region ?? null,
    currency: custom.currency ?? null,
    inventoryComplete: custom.inventoryComplete ?? false,
    ownedProducts: (custom.ownedProducts ?? []).map((o) => ({
      productId: o.productId,
      quantity: o.quantity,
      firmwareVersion: o.firmwareVersion ?? null,
    })),
    explicitlyAbsentProductIds: [...(custom.explicitlyAbsentProductIds ?? [])],
    configuredProductIds: [...(custom.configuredProductIds ?? [])],
    capabilities: {
      wifiBands: rawCaps?.wifiBands ? [...rawCaps.wifiBands] : null,
      ethernetAvailable: rawCaps?.ethernetAvailable ?? null,
      ethernetPorts,
      iosVersion: rawCaps?.iosVersion ?? null,
      androidVersion: rawCaps?.androidVersion ?? null,
      microsdCapacityGb: rawCaps?.microsdCapacityGb ?? null,
      explicitlyUnsupported: [...unsupported],
    },
    ecosystemIds: [...(custom.ecosystemIds ?? [])],
    protocolIds: [...(custom.protocolIds ?? [])],
  };
}

export function createEmptySetup(): NormalizedUserSetup {
  return {
    sourceKind: "none",
    setupId: null,
    name: "No User Setup Supplied",
    region: null,
    currency: null,
    inventoryComplete: false,
    ownedProducts: [],
    explicitlyAbsentProductIds: [],
    configuredProductIds: [],
    capabilities: emptyCapabilities(),
    ecosystemIds: [],
    protocolIds: [],
  };
}
