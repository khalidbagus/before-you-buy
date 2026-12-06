import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  CatalogContext,
  CustomUserSetupDto,
  EvidenceInspectionPayload,
  IntegrationRequestDto,
  StoragePreference,
  UsageProfile,
} from "../api/contracts";
import {
  clearStoredScenario,
  COMMERCIAL_DEFAULT_PRODUCTS,
  type CostPerspective,
  DEFAULT_SCENARIO_STATE,
  ILLUSTRATIVE_DEFAULT_PRODUCTS,
  loadStoredScenario,
  saveStoredScenario,
  type SetupMode,
  type StoredScenarioState,
} from "../lib/storage";

interface ScenarioContextValue {
  state: StoredScenarioState;
  evidencePayload: EvidenceInspectionPayload | null;
  openEvidence: (payload: EvidenceInspectionPayload) => void;
  closeEvidence: () => void;
  setCatalogContext: (catalogContext: CatalogContext) => void;
  setUsageProfile: (usageProfile: UsageProfile) => void;
  setStoragePreference: (storagePreference: StoragePreference) => void;
  toggleProductSelection: (productId: string) => {
    ok: boolean;
    message?: string;
  };
  setSelectedProductIds: (ids: string[]) => void;
  setHorizonMonths: (horizon: number) => void;
  setCurrency: (currency: string) => void;
  setCostPerspective: (perspective: CostPerspective) => void;
  setSetupMode: (mode: SetupMode) => void;
  applySeededSetup: (setupId: string) => void;
  applyCustomSetup: (customSetup: CustomUserSetupDto) => void;
  clearSetup: () => void;
  setIntegrations: (integrations: IntegrationRequestDto[]) => void;
  resetScenario: () => void;
  getSetupRequestSlice: () => {
    setupId?: string;
    customSetup?: CustomUserSetupDto;
  };
}

const ScenarioContext = createContext<ScenarioContextValue | null>(null);

export function ScenarioProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StoredScenarioState>(() => {
    const loaded = loadStoredScenario();
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const urlCat = params.get("catalog");
      const isCommPath =
        window.location.pathname.includes("prod-comm-") ||
        (params.get("products") ?? "").includes("prod-comm-") ||
        (params.get("productId") ?? "").startsWith("prod-comm-");

      if (urlCat === "commercial" || isCommPath) {
        const productsParam = params.get("products");
        return {
          ...loaded,
          catalogContext: "commercial",
          selectedProductIds: productsParam
            ? productsParam
                .split(",")
                .map((id) => id.trim())
                .filter((id) => id.length > 0)
                .slice(0, 5)
            : loaded.catalogContext === "commercial"
              ? loaded.selectedProductIds
              : [...COMMERCIAL_DEFAULT_PRODUCTS],
          setupMode:
            loaded.catalogContext === "commercial" ? loaded.setupMode : "none",
          selectedSetupId:
            loaded.catalogContext === "commercial"
              ? loaded.selectedSetupId
              : "setup-comm-starter-home",
        };
      }
      if (urlCat === "illustrative") {
        return {
          ...loaded,
          catalogContext: "illustrative",
          selectedProductIds:
            loaded.catalogContext === "illustrative"
              ? loaded.selectedProductIds
              : [...ILLUSTRATIVE_DEFAULT_PRODUCTS],
          setupMode:
            loaded.catalogContext === "illustrative" ? loaded.setupMode : "none",
          selectedSetupId:
            loaded.catalogContext === "illustrative"
              ? loaded.selectedSetupId
              : "setup-demo-home",
        };
      }
    }
    return loaded;
  });
  const [evidencePayload, setEvidencePayload] =
    useState<EvidenceInspectionPayload | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    saveStoredScenario(state);
  }, [state]);

  const openEvidence = useCallback((payload: EvidenceInspectionPayload) => {
    if (document.activeElement instanceof HTMLElement) {
      lastTriggerRef.current = document.activeElement;
    }
    setEvidencePayload(payload);
  }, []);

  const closeEvidence = useCallback(() => {
    setEvidencePayload(null);
    const trigger = lastTriggerRef.current;
    if (trigger && trigger.isConnected) {
      requestAnimationFrame(() => trigger.focus());
    }
  }, []);

  const setCatalogContext = useCallback((catalogContext: CatalogContext) => {
    setState((prev) => {
      if (prev.catalogContext === catalogContext) return prev;
      return {
        ...prev,
        catalogContext,
        selectedProductIds:
          catalogContext === "commercial"
            ? [...COMMERCIAL_DEFAULT_PRODUCTS]
            : [...ILLUSTRATIVE_DEFAULT_PRODUCTS],
        setupMode: "none",
        selectedSetupId:
          catalogContext === "commercial"
            ? "setup-comm-starter-home"
            : "setup-demo-home",
        customSetup: DEFAULT_SCENARIO_STATE.customSetup,
        integrations: [],
      };
    });
  }, []);

  const setUsageProfile = useCallback((usageProfile: UsageProfile) => {
    setState((prev) => ({ ...prev, usageProfile }));
  }, []);

  const setStoragePreference = useCallback(
    (storagePreference: StoragePreference) => {
      setState((prev) => ({ ...prev, storagePreference }));
    },
    []
  );

  const toggleProductSelection = useCallback(
    (productId: string): { ok: boolean; message?: string } => {
      let outcome: { ok: boolean; message?: string } = { ok: true };
      setState((prev) => {
        if (prev.selectedProductIds.includes(productId)) {
          return {
            ...prev,
            selectedProductIds: prev.selectedProductIds.filter(
              (id) => id !== productId
            ),
          };
        }
        if (prev.selectedProductIds.length >= 5) {
          outcome = {
            ok: false,
            message: "You can compare up to 5 products at a time.",
          };
          return prev;
        }
        return {
          ...prev,
          selectedProductIds: [...prev.selectedProductIds, productId],
        };
      });
      return outcome;
    },
    []
  );

  const setSelectedProductIds = useCallback((ids: string[]) => {
    const unique = [...new Set(ids)].slice(0, 5);
    setState((prev) => ({ ...prev, selectedProductIds: unique }));
  }, []);

  const setHorizonMonths = useCallback((horizonMonths: number) => {
    if (!Number.isInteger(horizonMonths) || horizonMonths < 1 || horizonMonths > 60) {
      return;
    }
    setState((prev) => ({ ...prev, horizonMonths }));
  }, []);

  const setCurrency = useCallback((currency: string) => {
    if (!/^[A-Z]{3}$/.test(currency)) return;
    setState((prev) => ({ ...prev, currency }));
  }, []);

  const setCostPerspective = useCallback((costPerspective: CostPerspective) => {
    setState((prev) => ({ ...prev, costPerspective }));
  }, []);

  const setSetupMode = useCallback((setupMode: SetupMode) => {
    setState((prev) => ({ ...prev, setupMode }));
  }, []);

  const applySeededSetup = useCallback((selectedSetupId: string) => {
    setState((prev) => ({
      ...prev,
      setupMode: "seeded",
      selectedSetupId,
    }));
  }, []);

  const applyCustomSetup = useCallback((customSetup: CustomUserSetupDto) => {
    setState((prev) => ({
      ...prev,
      setupMode: "custom",
      customSetup,
    }));
  }, []);

  const clearSetup = useCallback(() => {
    setState((prev) => ({
      ...prev,
      setupMode: "none",
    }));
  }, []);

  const setIntegrations = useCallback(
    (integrations: IntegrationRequestDto[]) => {
      setState((prev) => ({ ...prev, integrations }));
    },
    []
  );

  const resetScenario = useCallback(() => {
    clearStoredScenario();
    setState(DEFAULT_SCENARIO_STATE);
  }, []);

  const getSetupRequestSlice = useCallback(() => {
    if (state.setupMode === "seeded" && state.selectedSetupId) {
      return { setupId: state.selectedSetupId };
    }
    if (state.setupMode === "custom") {
      return { customSetup: state.customSetup };
    }
    return {};
  }, [state.setupMode, state.selectedSetupId, state.customSetup]);

  const value = useMemo<ScenarioContextValue>(
    () => ({
      state,
      evidencePayload,
      openEvidence,
      closeEvidence,
      setCatalogContext,
      setUsageProfile,
      setStoragePreference,
      toggleProductSelection,
      setSelectedProductIds,
      setHorizonMonths,
      setCurrency,
      setCostPerspective,
      setSetupMode,
      applySeededSetup,
      applyCustomSetup,
      clearSetup,
      setIntegrations,
      resetScenario,
      getSetupRequestSlice,
    }),
    [
      state,
      evidencePayload,
      openEvidence,
      closeEvidence,
      setCatalogContext,
      setUsageProfile,
      setStoragePreference,
      toggleProductSelection,
      setSelectedProductIds,
      setHorizonMonths,
      setCurrency,
      setCostPerspective,
      setSetupMode,
      applySeededSetup,
      applyCustomSetup,
      clearSetup,
      setIntegrations,
      resetScenario,
      getSetupRequestSlice,
    ]
  );

  return (
    <ScenarioContext.Provider value={value}>{children}</ScenarioContext.Provider>
  );
}

export function useScenario(): ScenarioContextValue {
  const ctx = useContext(ScenarioContext);
  if (!ctx) {
    throw new Error("useScenario must be used within ScenarioProvider");
  }
  return ctx;
}
