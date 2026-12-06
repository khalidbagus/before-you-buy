export interface CustomSetupCapabilitiesInput {
  wifiBands?: string[];
  ethernetAvailable?: boolean;
  ethernetPorts?: number;
  iosVersion?: string;
  androidVersion?: string;
  microsdCapacityGb?: number;
  explicitlyUnsupported?: string[];
}

export interface CustomOwnedProductInput {
  productId: string;
  quantity: number;
  firmwareVersion?: string | null;
}

export interface CustomUserSetupInput {
  name?: string;
  region?: string;
  currency?: string;
  inventoryComplete?: boolean;
  ownedProducts?: CustomOwnedProductInput[];
  explicitlyAbsentProductIds?: string[];
  configuredProductIds?: string[];
  capabilities?: CustomSetupCapabilitiesInput;
  ecosystemIds?: string[];
  protocolIds?: string[];
}

export interface NormalizedCapabilities {
  wifiBands: string[] | null;
  ethernetAvailable: boolean | null;
  ethernetPorts: number | null;
  iosVersion: string | null;
  androidVersion: string | null;
  microsdCapacityGb: number | null;
  explicitlyUnsupported: string[];
}

export interface NormalizedUserSetup {
  sourceKind: "seeded" | "custom" | "none";
  setupId: string | null;
  name: string;
  region: string | null;
  currency: string | null;
  inventoryComplete: boolean;
  ownedProducts: Array<{
    productId: string;
    quantity: number;
    firmwareVersion: string | null;
  }>;
  explicitlyAbsentProductIds: string[];
  configuredProductIds: string[];
  capabilities: NormalizedCapabilities;
  ecosystemIds: string[];
  protocolIds: string[];
}
