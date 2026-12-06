import {
  ArrowRight,
  Check,
  Copy,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { apiClient } from "../api/client";
import type {
  CustomUserSetupDto,
  IntegrationRequestDto,
  SetupOptionsResponseDto,
  UserSetupDetailResponseDto,
} from "../api/contracts";
import { ApiClientError } from "../api/errors";
import { ErrorPanel, LoadingPanel } from "../components/feedback/StatePanels";
import { DataClassificationBadge } from "../components/ui/StatusBadges";
import {
  formatFeatureScopeLabel,
  formatIntegrationTargetLabel,
} from "../lib/labels";
import { useScenario } from "../state/scenario-context";

type TriStateHardware = "owned" | "absent" | "unknown";
type TriStateCapability = "supported" | "unsupported" | "unknown";

const WIFI_BANDS = ["2.4 GHz", "5 GHz", "6 GHz"] as const;

interface CustomDraftState {
  name: string;
  inventoryComplete: boolean;
  hardwareStates: Record<string, TriStateHardware>;
  hardwareQuantities: Record<string, number>;
  wifiBandStates: Record<string, TriStateCapability>;
  ethernetState: TriStateCapability;
  ethernetPortsText: string;
  iosVersion: string;
  androidVersion: string;
  microsdCapacityGbText: string;
  ecosystemIds: string[];
  protocolIds: string[];
}

function emptyCustomDraft(): CustomDraftState {
  return {
    name: "My Custom Home Setup",
    inventoryComplete: false,
    hardwareStates: {},
    hardwareQuantities: {},
    wifiBandStates: {},
    ethernetState: "unknown",
    ethernetPortsText: "",
    iosVersion: "",
    androidVersion: "",
    microsdCapacityGbText: "",
    ecosystemIds: [],
    protocolIds: [],
  };
}

function customDtoToDraft(dto: CustomUserSetupDto | null): CustomDraftState {
  const base = emptyCustomDraft();
  if (!dto) return base;

  base.name = dto.name || "My Custom Home Setup";
  base.inventoryComplete = dto.inventoryComplete ?? false;

  for (const owned of dto.ownedProducts ?? []) {
    base.hardwareStates[owned.productId] = "owned";
    base.hardwareQuantities[owned.productId] = owned.quantity;
  }
  for (const absentId of dto.explicitlyAbsentProductIds ?? []) {
    base.hardwareStates[absentId] = "absent";
  }

  for (const band of dto.capabilities?.wifiBands ?? []) {
    base.wifiBandStates[band] = "supported";
  }
  for (const unsupported of dto.capabilities?.explicitlyUnsupported ?? []) {
    if (unsupported.startsWith("wifi_band:")) {
      const bandName = unsupported.slice("wifi_band:".length);
      base.wifiBandStates[bandName] = "unsupported";
    }
    if (unsupported === "ethernet_port") {
      base.ethernetState = "unsupported";
    }
  }

  if (dto.capabilities?.ethernetAvailable === true) {
    base.ethernetState = "supported";
    if (dto.capabilities.ethernetPorts !== undefined) {
      base.ethernetPortsText = String(dto.capabilities.ethernetPorts);
    }
  } else if (
    dto.capabilities?.ethernetAvailable === false ||
    dto.capabilities?.ethernetPorts === 0
  ) {
    base.ethernetState = "unsupported";
  }

  base.iosVersion = dto.capabilities?.iosVersion ?? "";
  base.androidVersion = dto.capabilities?.androidVersion ?? "";
  base.microsdCapacityGbText =
    dto.capabilities?.microsdCapacityGb !== undefined
      ? String(dto.capabilities.microsdCapacityGb)
      : "";
  base.ecosystemIds = [...(dto.ecosystemIds ?? [])];
  base.protocolIds = [...(dto.protocolIds ?? [])];
  return base;
}

function seededDetailToDraft(detail: UserSetupDetailResponseDto): CustomDraftState {
  const base = emptyCustomDraft();
  base.name = `${detail.setup.name} (Custom Copy)`;
  base.inventoryComplete = detail.setup.inventoryComplete;

  for (const owned of detail.ownedProducts) {
    base.hardwareStates[owned.product.productId] = "owned";
    base.hardwareQuantities[owned.product.productId] = owned.quantity;
  }
  for (const absentId of detail.setup.explicitlyAbsentProductIds) {
    base.hardwareStates[absentId] = "absent";
  }

  for (const cap of detail.capabilities) {
    if (cap.key === "wifi_band") {
      base.wifiBandStates[cap.value] = "supported";
    } else if (cap.key === "ethernet_port") {
      base.ethernetState = "supported";
      const parsed = Number(cap.value);
      if (Number.isFinite(parsed) && parsed > 0) {
        base.ethernetPortsText = String(parsed);
      }
    } else if (cap.key === "mobile_os_ios") {
      base.iosVersion = cap.value;
    } else if (cap.key === "mobile_os_android") {
      base.androidVersion = cap.value;
    } else if (cap.key === "microsd_capacity_gb") {
      base.microsdCapacityGbText = cap.value;
    }
  }

  base.ecosystemIds = detail.ecosystems.map((e) => e.ecosystemId);
  base.protocolIds = detail.protocols.map((p) => p.protocolId);
  return base;
}

function buildCustomDtoFromDraft(draft: CustomDraftState): CustomUserSetupDto {
  const ownedProducts: NonNullable<CustomUserSetupDto["ownedProducts"]> = [];
  const explicitlyAbsentProductIds: string[] = [];

  for (const [productId, state] of Object.entries(draft.hardwareStates)) {
    if (state === "owned") {
      const qty = Math.max(1, draft.hardwareQuantities[productId] || 1);
      ownedProducts.push({ productId, quantity: qty });
    } else if (state === "absent") {
      explicitlyAbsentProductIds.push(productId);
    }
  }

  const wifiBands: string[] = [];
  const explicitlyUnsupported: string[] = [];

  for (const [band, bandState] of Object.entries(draft.wifiBandStates)) {
    if (bandState === "supported") {
      wifiBands.push(band);
    } else if (bandState === "unsupported") {
      explicitlyUnsupported.push(`wifi_band:${band}`);
    }
  }

  const capabilities: NonNullable<CustomUserSetupDto["capabilities"]> = {};
  if (wifiBands.length > 0) {
    capabilities.wifiBands = wifiBands;
  }

  if (draft.ethernetState === "supported") {
    capabilities.ethernetAvailable = true;
    const ports = Number(draft.ethernetPortsText.trim());
    if (draft.ethernetPortsText.trim() !== "" && Number.isFinite(ports) && ports >= 1) {
      capabilities.ethernetPorts = Math.floor(ports);
    }
  } else if (draft.ethernetState === "unsupported") {
    capabilities.ethernetAvailable = false;
    capabilities.ethernetPorts = 0;
    explicitlyUnsupported.push("ethernet_port");
  }

  if (explicitlyUnsupported.length > 0) {
    capabilities.explicitlyUnsupported = explicitlyUnsupported;
  }
  if (draft.iosVersion.trim()) {
    capabilities.iosVersion = draft.iosVersion.trim();
  }
  if (draft.androidVersion.trim()) {
    capabilities.androidVersion = draft.androidVersion.trim();
  }
  if (draft.microsdCapacityGbText.trim()) {
    const capGb = Number(draft.microsdCapacityGbText.trim());
    if (Number.isFinite(capGb) && capGb >= 0) {
      capabilities.microsdCapacityGb = capGb;
    }
  }

  return {
    name: draft.name.trim() || "Custom Home Setup",
    region: "US",
    currency: "USD",
    inventoryComplete: draft.inventoryComplete,
    ownedProducts,
    explicitlyAbsentProductIds,
    capabilities,
    ecosystemIds: draft.ecosystemIds,
    protocolIds: draft.protocolIds,
  };
}

export function EcosystemPage() {
  const {
    state,
    setSetupMode,
    applySeededSetup,
    applyCustomSetup,
    clearSetup,
    setIntegrations,
    resetScenario,
  } = useScenario();

  const [options, setOptions] = useState<SetupOptionsResponseDto | null>(null);
  const [seededDetail, setSeededDetail] =
    useState<UserSetupDetailResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [draft, setDraft] = useState<CustomDraftState>(() =>
    customDtoToDraft(state.customSetup)
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Desired integration draft
  const [integTargetId, setIntegTargetId] = useState("");
  const [integScope, setIntegScope] = useState("voice_and_live_view");
  const [integMandatory, setIntegMandatory] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    apiClient
      .getSetupOptions(state.catalogContext, controller.signal)
      .then((res) => {
        setOptions(res);
        setIntegTargetId(res.ecosystems[0]?.ecosystemId ?? "");
        if (
          res.supportedIntegrationFeatureScopes.length > 0 &&
          !res.supportedIntegrationFeatureScopes.includes(integScope)
        ) {
          setIntegScope(res.supportedIntegrationFeatureScopes[0]);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to load setup options."
        );
        setLoading(false);
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadTick, state.catalogContext]);

  // Fetch seeded preset detail whenever setupMode === "seeded"
  const activeSeededId =
    state.selectedSetupId ?? options?.seededSetups[0]?.setupId ?? null;

  useEffect(() => {
    if (!activeSeededId) {
      setSeededDetail(null);
      return;
    }
    const controller = new AbortController();
    apiClient
      .getSetup(activeSeededId, controller.signal)
      .then((detail) => setSeededDetail(detail))
      .catch(() => setSeededDetail(null));
    return () => controller.abort();
  }, [activeSeededId]);

  function handleSaveCustom() {
    const dto = buildCustomDtoFromDraft(draft);
    applyCustomSetup(dto);
    setSavedNotice("Custom setup saved and applied to Cost & Compatibility analyses.");
  }

  function handleCopyPresetToCustom() {
    if (!seededDetail) return;
    const copied = seededDetailToDraft(seededDetail);
    setDraft(copied);
    setSetupMode("custom");
    const dto = buildCustomDtoFromDraft(copied);
    applyCustomSetup(dto);
    setSavedNotice(`Copied "${seededDetail.setup.name}" into Custom Setup editor.`);
  }

  function handleClearCustomAndReset() {
    setDraft(emptyCustomDraft());
    clearSetup();
    setSavedNotice("Setup cleared — analyses now assume no owned equipment.");
  }

  function handleAddIntegration() {
    if (!integTargetId || !options) return;
    const isEcosystem = options.ecosystems.some(
      (e) => e.ecosystemId === integTargetId
    );
    const targetKind: IntegrationRequestDto["targetKind"] = isEcosystem
      ? "Ecosystem"
      : "Protocol";

    if (
      state.integrations.some(
        (i) =>
          i.targetId === integTargetId &&
          i.targetKind === targetKind &&
          i.featureScope === integScope
      )
    ) {
      return;
    }

    setIntegrations([
      ...state.integrations,
      {
        targetId: integTargetId,
        targetKind,
        featureScope: integScope,
        mandatory: integMandatory,
      },
    ]);
  }

  if (loading && !options) {
    return <LoadingPanel label="Loading ecosystem setup options..." />;
  }

  if (error || !options) {
    return (
      <ErrorPanel
        title="Unable to load setup options"
        message={error ?? "Setup options unavailable."}
        onRetry={() => setReloadTick((n) => n + 1)}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink">
              Your Home Ecosystem &amp; Capabilities
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-ink-muted">
              Tell BeforeYouBuy what hubs, bridges, network bands, and ecosystems
              you already own or require. Under strict open-world semantics,
              leaving an item or capability blank keeps it{" "}
              <strong className="text-ink">Unknown</strong> instead of silently
              marking it absent or incompatible.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/compare"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-4 py-2 text-xs font-semibold text-white hover:bg-teal-hover"
            >
              Return to Compare
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => {
                resetScenario();
                setDraft(emptyCustomDraft());
                setSavedNotice("Reset full scenario to default.");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-canvas"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset All
            </button>
          </div>
        </div>

        {/* Mode Switcher */}
        <div
          className="mt-5 flex flex-wrap gap-2 border-t border-border pt-5"
          role="group"
          aria-label="Home setup mode"
        >
          <button
            type="button"
            aria-pressed={state.setupMode === "none"}
            onClick={() => {
              clearSetup();
              setSavedNotice(
                "Using baseline assumption (no existing equipment assumed)."
              );
            }}
            className={`rounded-lg border px-4 py-2 text-xs font-semibold ${
              state.setupMode === "none"
                ? "border-forest bg-forest text-white"
                : "border-border bg-surface text-ink hover:border-teal"
            }`}
          >
            None (No Owned Gear)
          </button>
          <button
            type="button"
            aria-pressed={state.setupMode === "seeded"}
            onClick={() => {
              const target =
                state.selectedSetupId ??
                options.seededSetups[0]?.setupId ??
                "setup-demo-home";
              applySeededSetup(target);
              setSavedNotice(`Applied example home setup "${target}".`);
            }}
            className={`rounded-lg border px-4 py-2 text-xs font-semibold ${
              state.setupMode === "seeded"
                ? "border-forest bg-forest text-white"
                : "border-border bg-surface text-ink hover:border-teal"
            }`}
          >
            Example home setup
          </button>
          <button
            type="button"
            aria-pressed={state.setupMode === "custom"}
            onClick={() => {
              setSetupMode("custom");
              setSavedNotice(null);
            }}
            className={`rounded-lg border px-4 py-2 text-xs font-semibold ${
              state.setupMode === "custom"
                ? "border-forest bg-forest text-white"
                : "border-border bg-surface text-ink hover:border-teal"
            }`}
          >
            Custom Home Setup
          </button>
        </div>

        {savedNotice && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-lg border border-emerald/30 bg-emerald-soft px-3 py-2 text-xs font-medium text-emerald"
          >
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{savedNotice}</span>
          </div>
        )}
      </section>

      {/* Mode Body */}
      {state.setupMode === "none" && (
        <section className="rounded-xl border border-border bg-surface p-6 shadow-xs space-y-2">
          <h2 className="text-base font-bold text-ink">
            No Existing Equipment Assumed
          </h2>
          <p className="text-sm text-ink-muted">
            Ownership estimates assume you have no existing equipment. Your
            actual equipment and technical capabilities have not been confirmed.
          </p>
          <p className="text-xs text-ink-muted">
            Note: Modeled readiness checks hardware and router/mobile
            prerequisites; subscription activation is not assessed by readiness.
          </p>
        </section>
      )}

      {state.setupMode === "seeded" && (
        <section className="rounded-xl border border-border bg-surface p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-ink">
                Example Home Setups
              </h2>
              <p className="text-xs text-ink-muted">
                Choose a curated example profile stored in Relate, or copy it
                into the Custom Editor to customize items. Modeled readiness
                does not assess subscription activation.
              </p>
            </div>
            {seededDetail && (
              <button
                type="button"
                onClick={handleCopyPresetToCustom}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal bg-teal-soft px-3 py-1.5 text-xs font-semibold text-teal hover:bg-teal/15"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy Setup to Custom Editor
              </button>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {options.seededSetups.map((preset) => {
              const isSelected = activeSeededId === preset.setupId;
              return (
                <button
                  key={preset.setupId}
                  type="button"
                  onClick={() => {
                    applySeededSetup(preset.setupId);
                    setSavedNotice(`Applied preset "${preset.name}".`);
                  }}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    isSelected
                      ? "border-teal bg-teal-soft/40 ring-1 ring-teal"
                      : "border-border bg-canvas hover:border-teal/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">
                      {preset.name}
                    </span>
                    {isSelected && (
                      <span className="rounded-full bg-teal px-2 py-0.5 text-[11px] font-semibold text-white">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="mt-1 font-mono text-xs text-ink-muted">
                    {preset.setupId} &middot; {preset.region} &middot;{" "}
                    {preset.currency}
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Inventory completeness:{" "}
                    <strong className="text-ink">
                      {preset.inventoryComplete ? "Complete" : "Partial"}
                    </strong>
                  </p>
                </button>
              );
            })}
          </div>

          {seededDetail && (
            <div className="grid gap-4 rounded-xl border border-border bg-canvas p-4 md:grid-cols-3 text-xs">
              <div>
                <h3 className="font-semibold uppercase tracking-wide text-ink-muted">
                  Owned Hardware ({seededDetail.ownedProducts.length})
                </h3>
                {seededDetail.ownedProducts.length === 0 ? (
                  <p className="mt-2 text-ink-muted">
                    No hubs or bridges owned.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {seededDetail.ownedProducts.map((op) => (
                      <li key={op.product.productId} className="text-ink">
                        <span className="font-semibold">{op.product.name}</span>{" "}
                        (&times;{op.quantity})
                      </li>
                    ))}
                  </ul>
                )}
                {seededDetail.setup.explicitlyAbsentProductIds.length > 0 && (
                  <p className="mt-2 text-ink-muted">
                    Explicitly absent:{" "}
                    {seededDetail.setup.explicitlyAbsentProductIds.join(", ")}
                  </p>
                )}
              </div>

              <div>
                <h3 className="font-semibold uppercase tracking-wide text-ink-muted">
                  Reported Capabilities ({seededDetail.capabilities.length})
                </h3>
                <ul className="mt-2 space-y-1">
                  {seededDetail.capabilities.map((cap) => (
                    <li key={cap.requirementId} className="text-ink">
                      <span className="font-mono">{cap.key}</span>: {cap.value}
                      {cap.unit && !cap.value.includes(cap.unit)
                        ? ` ${cap.unit}`
                        : ""}
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="font-semibold uppercase tracking-wide text-ink-muted">
                  Ecosystems &amp; Protocols
                </h3>
                <p className="mt-2 text-ink">
                  Ecosystems:{" "}
                  {seededDetail.ecosystems.map((e) => e.name).join(", ") ||
                    "None"}
                </p>
                <p className="mt-1 text-ink">
                  Protocols:{" "}
                  {seededDetail.protocols.map((p) => p.name).join(", ") ||
                    "None"}
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {state.setupMode === "custom" && (
        <section className="rounded-xl border border-border bg-surface p-6 shadow-xs space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-ink">
                Custom Home Equipment &amp; Capabilities
              </h2>
              <p className="text-xs text-ink-muted">
                Mark items as Owned, Explicitly Absent, or Unknown. Blank fields
                stay Unknown.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleClearCustomAndReset}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-canvas"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear Setup
              </button>
              <button
                type="button"
                onClick={handleSaveCustom}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-4 py-2 text-xs font-semibold text-white hover:bg-teal-hover"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Save &amp; Apply Custom Setup
              </button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="custom-setup-name"
                className="block text-xs font-semibold text-ink"
              >
                Setup Profile Name
              </label>
              <input
                id="custom-setup-name"
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-teal focus:outline-none"
              />
            </div>

            <div className="flex items-end">
              <label className="flex items-start gap-2.5 rounded-lg border border-border bg-canvas p-3 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={draft.inventoryComplete}
                  onChange={(e) =>
                    setDraft({ ...draft, inventoryComplete: e.target.checked })
                  }
                  className="mt-0.5 rounded border-border"
                />
                <span>
                  <strong>Complete hardware inventory:</strong> Treat any
                  unlisted hub or accessory as absent rather than unknown.
                </span>
              </label>
            </div>
          </div>

          {/* Hardware Inventory */}
          <div>
            <h3 className="text-sm font-bold text-ink">
              Hubs, Bridges &amp; Accessories
            </h3>
            <div className="mt-3 divide-y divide-border rounded-lg border border-border">
              {options.hubsAndAccessories.map((item) => {
                const hwState = draft.hardwareStates[item.productId] ?? "unknown";
                const qty = draft.hardwareQuantities[item.productId] ?? 1;

                return (
                  <div
                    key={item.productId}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-ink">
                          {item.name}
                        </span>
                        <DataClassificationBadge
                          classification={item.dataClassification}
                        />
                      </div>
                      <div className="text-ink-muted">
                        {item.manufacturer} &middot; {item.productType}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {hwState === "owned" && (
                        <label className="inline-flex items-center gap-1.5 text-ink">
                          Qty
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={qty}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                hardwareQuantities: {
                                  ...draft.hardwareQuantities,
                                  [item.productId]: Math.max(
                                    1,
                                    Number(e.target.value) || 1
                                  ),
                                },
                              })
                            }
                            aria-label={`${item.name} quantity`}
                            className="w-16 rounded border border-border bg-surface px-2 py-1 font-mono text-xs text-ink"
                          />
                        </label>
                      )}

                      <div
                        className="inline-flex rounded-lg border border-border bg-canvas p-0.5"
                        role="group"
                        aria-label={`${item.name} ownership status`}
                      >
                        {(["owned", "absent", "unknown"] as const).map(
                          (option) => (
                            <button
                              key={option}
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  hardwareStates: {
                                    ...draft.hardwareStates,
                                    [item.productId]: option,
                                  },
                                })
                              }
                              className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition-colors ${
                                hwState === option
                                  ? option === "owned"
                                    ? "bg-emerald text-white"
                                    : option === "absent"
                                    ? "bg-rose text-white"
                                    : "bg-slate-600 text-white"
                                  : "text-ink-muted hover:text-ink"
                              }`}
                            >
                              {option}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Capabilities */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Wi-Fi & Ethernet */}
            <div className="space-y-4 rounded-lg border border-border bg-canvas p-4">
              <h3 className="text-sm font-bold text-ink">
                Router &amp; Network Capabilities
              </h3>

              <div className="space-y-2.5">
                {WIFI_BANDS.map((band) => {
                  const bandState = draft.wifiBandStates[band] ?? "unknown";
                  return (
                    <div
                      key={band}
                      className="flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="font-medium text-ink">
                        Wi-Fi {band}
                      </span>
                      <div
                        className="inline-flex rounded-lg border border-border bg-surface p-0.5"
                        role="group"
                        aria-label={`Wi-Fi ${band} support`}
                      >
                        {(["supported", "unsupported", "unknown"] as const).map(
                          (opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  wifiBandStates: {
                                    ...draft.wifiBandStates,
                                    [band]: opt,
                                  },
                                })
                              }
                              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize ${
                                bandState === opt
                                  ? opt === "supported"
                                    ? "bg-emerald text-white"
                                    : opt === "unsupported"
                                    ? "bg-rose text-white"
                                    : "bg-slate-600 text-white"
                                  : "text-ink-muted hover:text-ink"
                              }`}
                            >
                              {opt}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-border pt-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-ink">
                    Router Ethernet Port
                  </span>
                  <div
                    className="inline-flex rounded-lg border border-border bg-surface p-0.5"
                    role="group"
                    aria-label="Router Ethernet Port availability"
                  >
                    {(["supported", "unsupported", "unknown"] as const).map(
                      (opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() =>
                            setDraft({ ...draft, ethernetState: opt })
                          }
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize ${
                            draft.ethernetState === opt
                              ? opt === "supported"
                                ? "bg-emerald text-white"
                                : opt === "unsupported"
                                ? "bg-rose text-white"
                                : "bg-slate-600 text-white"
                              : "text-ink-muted hover:text-ink"
                          }`}
                        >
                          {opt === "supported"
                            ? "Available"
                            : opt === "unsupported"
                            ? "Unavailable"
                            : "Unknown"}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {draft.ethernetState === "supported" && (
                  <label className="block text-ink-muted">
                    Free Ethernet Ports (optional)
                    <input
                      type="number"
                      min={1}
                      max={64}
                      placeholder="e.g. 2"
                      value={draft.ethernetPortsText}
                      onChange={(e) =>
                        setDraft({ ...draft, ethernetPortsText: e.target.value })
                      }
                      className="mt-1 w-full rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-ink"
                    />
                  </label>
                )}
              </div>
            </div>

            {/* Mobile & Storage */}
            <div className="space-y-3 rounded-lg border border-border bg-canvas p-4 text-xs">
              <h3 className="text-sm font-bold text-ink">
                Mobile Device &amp; Storage Media
              </h3>

              <label className="block font-medium text-ink">
                iOS Version (leave blank for Unknown)
                <input
                  type="text"
                  placeholder="e.g. 16.0"
                  value={draft.iosVersion}
                  onChange={(e) =>
                    setDraft({ ...draft, iosVersion: e.target.value })
                  }
                  className="mt-1 w-full rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>

              <label className="block font-medium text-ink">
                Android Version (leave blank for Unknown)
                <input
                  type="text"
                  placeholder="e.g. 13.0"
                  value={draft.androidVersion}
                  onChange={(e) =>
                    setDraft({ ...draft, androidVersion: e.target.value })
                  }
                  className="mt-1 w-full rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>

              <label className="block font-medium text-ink">
                Available MicroSD Capacity in GB (leave blank for Unknown)
                <input
                  type="number"
                  min={0}
                  placeholder="e.g. 128"
                  value={draft.microsdCapacityGbText}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      microsdCapacityGbText: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-ink"
                />
              </label>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSaveCustom}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-hover"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              Save &amp; Apply Custom Setup
            </button>
          </div>
        </section>
      )}

      {/* Desired Integrations Editor (Global Scenario Slice) */}
      <section className="rounded-xl border border-border bg-surface p-6 shadow-xs space-y-4">
        <div>
          <h2 className="text-lg font-bold text-ink">
            Desired Ecosystem Integrations
          </h2>
          <p className="mt-1 text-xs text-ink-muted">
            Select voice assistants, ecosystems, or protocols that your setup
            must work with. These checks apply across Compare and Product Detail
            pages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Choose ecosystem or protocol integration"
            value={integTargetId}
            onChange={(e) => setIntegTargetId(e.target.value)}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-ink"
          >
            <optgroup label="Ecosystems">
              {options.ecosystems.map((e) => (
                <option key={e.ecosystemId} value={e.ecosystemId}>
                  {e.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Protocols">
              {options.protocols.map((p) => (
                <option key={p.protocolId} value={p.protocolId}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          </select>

          <select
            aria-label="Choose integration feature scope"
            value={integScope}
            onChange={(e) => setIntegScope(e.target.value)}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-ink"
          >
            {options.supportedIntegrationFeatureScopes.map((scope) => (
              <option key={scope} value={scope}>
                {formatFeatureScopeLabel(scope)}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-ink">
            <input
              type="checkbox"
              checked={integMandatory}
              onChange={(e) => setIntegMandatory(e.target.checked)}
              className="rounded border-border"
            />
            Mandatory requirement
          </label>

          <button
            type="button"
            onClick={handleAddIntegration}
            className="inline-flex items-center gap-1 rounded-lg border border-teal bg-teal-soft px-3 py-2 text-xs font-semibold text-teal hover:bg-teal/15"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Integration
          </button>
        </div>

        {state.integrations.length === 0 ? (
          <p className="text-xs text-ink-muted">
            No ecosystem integration requirements active yet.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {state.integrations.map((integ, idx) => (
              <span
                key={`${integ.targetKind}-${integ.targetId}-${integ.featureScope}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-3 py-1.5 text-xs text-ink"
              >
                <Layers className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                <span className="font-semibold">
                  {formatIntegrationTargetLabel(integ.targetId)}
                </span>
                <span className="text-ink-muted">
                  ({formatFeatureScopeLabel(integ.featureScope)})
                </span>
                {integ.mandatory && (
                  <span className="rounded bg-amber-soft px-1.5 py-0.5 text-[10px] font-semibold text-amber">
                    Mandatory
                  </span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setIntegrations(
                      state.integrations.filter((_, i) => i !== idx)
                    )
                  }
                  aria-label={`Remove ${integ.targetId}`}
                  className="rounded p-0.5 text-ink-muted hover:text-ink"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
