import type {
  CatalogContext,
  CustomUserSetupDto,
  IntegrationRequestDto,
  StoragePreference,
  UsageProfile,
} from "../api/contracts";

export const STORAGE_KEY = "beforeyoubuy.scenario.v1";

export type SetupMode = "none" | "seeded" | "custom";
export type CostPerspective = "incremental" | "baseline";

export const ILLUSTRATIVE_DEFAULT_PRODUCTS = [
  "prod-cloudcam-lite",
  "prod-localcam-pro",
];

export const COMMERCIAL_DEFAULT_PRODUCTS = [
  "prod-comm-ring-indoor-cam-2nd-gen",
  "prod-comm-tapo-c120",
  "prod-comm-eufycam-s330-addon",
];

export interface StoredScenarioState {
  version: 1;
  catalogContext: CatalogContext;
  usageProfile: UsageProfile;
  storagePreference: StoragePreference;
  selectedProductIds: string[];
  horizonMonths: number;
  currency: string;
  setupMode: SetupMode;
  selectedSetupId: string;
  customSetup: CustomUserSetupDto;
  integrations: IntegrationRequestDto[];
  costPerspective: CostPerspective;
}

export const DEFAULT_SCENARIO_STATE: StoredScenarioState = {
  version: 1,
  catalogContext: "illustrative",
  usageProfile: "recorded_event_history",
  storagePreference: "any",
  selectedProductIds: [...ILLUSTRATIVE_DEFAULT_PRODUCTS],
  horizonMonths: 36,
  currency: "USD",
  setupMode: "none",
  selectedSetupId: "setup-demo-home",
  customSetup: {
    name: "My Custom Smart Home",
    inventoryComplete: false,
    ownedProducts: [],
    explicitlyAbsentProductIds: [],
    capabilities: {},
    ecosystemIds: [],
    protocolIds: [],
  },
  integrations: [],
  costPerspective: "incremental",
};

export function validateStoredScenario(raw: unknown): StoredScenarioState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return null;

  const selectedProductIds = Array.isArray(obj.selectedProductIds)
    ? [...new Set(obj.selectedProductIds.filter((x): x is string => typeof x === "string" && x.length > 0))].slice(0, 5)
    : DEFAULT_SCENARIO_STATE.selectedProductIds;

  const horizonMonths =
    typeof obj.horizonMonths === "number" &&
    Number.isInteger(obj.horizonMonths) &&
    obj.horizonMonths >= 1 &&
    obj.horizonMonths <= 60
      ? obj.horizonMonths
      : 36;

  const currency =
    typeof obj.currency === "string" && /^[A-Z]{3}$/.test(obj.currency)
      ? obj.currency
      : "USD";

  const setupMode: SetupMode =
    obj.setupMode === "seeded" || obj.setupMode === "custom" || obj.setupMode === "none"
      ? obj.setupMode
      : "none";

  const selectedSetupId =
    typeof obj.selectedSetupId === "string" && obj.selectedSetupId.length > 0
      ? obj.selectedSetupId
      : "setup-demo-home";

  const costPerspective: CostPerspective =
    obj.costPerspective === "baseline" || obj.costPerspective === "incremental"
      ? obj.costPerspective
      : "incremental";

  const customSetup: CustomUserSetupDto =
    obj.customSetup && typeof obj.customSetup === "object"
      ? (obj.customSetup as CustomUserSetupDto)
      : DEFAULT_SCENARIO_STATE.customSetup;

  const integrations: IntegrationRequestDto[] = Array.isArray(obj.integrations)
    ? obj.integrations.filter(
        (i): i is IntegrationRequestDto =>
          Boolean(i) &&
          typeof i === "object" &&
          typeof (i as IntegrationRequestDto).targetId === "string" &&
          ((i as IntegrationRequestDto).targetKind === "Ecosystem" ||
            (i as IntegrationRequestDto).targetKind === "Protocol" ||
            (i as IntegrationRequestDto).targetKind === "Product") &&
          typeof (i as IntegrationRequestDto).featureScope === "string" &&
          typeof (i as IntegrationRequestDto).mandatory === "boolean"
      )
    : [];

  const catalogContext: CatalogContext =
    obj.catalogContext === "commercial" ? "commercial" : "illustrative";

  const usageProfile: UsageProfile =
    obj.usageProfile === "basic_monitoring"
      ? "basic_monitoring"
      : "recorded_event_history";

  const storagePreference: StoragePreference =
    obj.storagePreference === "local" || obj.storagePreference === "cloud"
      ? obj.storagePreference
      : "any";

  return {
    version: 1,
    catalogContext,
    usageProfile,
    storagePreference,
    selectedProductIds,
    horizonMonths,
    currency,
    setupMode,
    selectedSetupId,
    customSetup,
    integrations,
    costPerspective,
  };
}

export function loadStoredScenario(): StoredScenarioState {
  if (typeof window === "undefined") return DEFAULT_SCENARIO_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SCENARIO_STATE;
    const parsed = validateStoredScenario(JSON.parse(raw));
    return parsed ?? DEFAULT_SCENARIO_STATE;
  } catch {
    return DEFAULT_SCENARIO_STATE;
  }
}

export function saveStoredScenario(state: StoredScenarioState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted browser contexts.
  }
}

export function clearStoredScenario(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
