const FEATURE_SCOPE_LABELS: Record<string, string> = {
  voice_and_live_view: "Voice control and live viewing",
  local_video_recording: "Local video recording",
  motion_alerts: "Motion alerts",
  smart_home_routines: "Smart home routines",
  matter_control: "Matter smart home control",
};

const ECOSYSTEM_LABELS: Record<string, string> = {
  "eco-google-home": "Google Home",
  "eco-apple-home": "Apple Home",
  "eco-alexa": "Amazon Alexa",
  "eco-home-assistant": "Home Assistant",
};

const PROTOCOL_LABELS: Record<string, string> = {
  "proto-wifi": "Wi-Fi",
  "proto-matter": "Matter",
  "proto-zigbee": "Zigbee 3.0",
};

const SETUP_LABELS: Record<string, string> = {
  "setup-demo-home": "Demo Smart Apartment",
  "setup-no-hub-home": "Starter Home (No Hub)",
  "setup-comm-starter-home": "New US Home Buyer (No Prior Hub/SD)",
  "setup-comm-existing-homebase3": "Existing eufy HomeBase 3 Owner",
  "setup-comm-existing-microsd": "Existing 128GB microSD Owner",
};

const REASON_CODE_LABELS: Record<string, string> = {
  CAPABILITY_UNKNOWN: "Your device capability hasn't been confirmed",
  REQUIRED_CAPABILITY_MISSING: "Your setup does not meet this requirement",
  REQUIREMENT_SATISFIED: "Meets this technical requirement",
  OWNED_EQUIPMENT_SUFFICIENT: "Covered by equipment you already own",
  OWNED_EQUIPMENT_MISSING: "Required equipment missing from your setup",
  HARDWARE_INVENTORY_UNKNOWN: "Equipment ownership hasn't been confirmed",
};

const CONDITION_CODE_LABELS: Record<string, string> = {
  OPTIONAL_OUTDOOR_MOUNT: "Optional outdoor mounting",
  OPTIONAL_CLOUD_BACKUP: "Optional cloud backup",
  OPTIONAL_LOCAL_STORAGE: "Optional local storage",
  LOCAL_STORAGE_OPTIONAL: "Optional local storage",
  LOCAL_STORAGE_REQUIRED: "Required for local video storage",
  HUB_REQUIRED: "Required proprietary hub",
  MATTER_BRIDGE_REQUIRED: "Required Matter bridge",
  ZIGBEE_BRIDGE_REQUIRED: "Required Zigbee bridge",
  POWER_ADAPTER_REQUIRED: "Required external power adapter",
  CLOUD_SUBSCRIPTION_REQUIRED: "Required cloud storage plan",
  PERIODIC_BATTERY_REPLACEMENT: "Periodic battery replacement",
  RECORDED_EVENT_HISTORY_CLOUD_ONLY: "Required for recorded cloud event history",
  RECORDED_EVENT_HISTORY_CLOUD: "Selected cloud recorded-event storage plan",
  RECORDED_EVENT_HISTORY_LOCAL: "Required microSD card for local recorded events",
};

const EXPLANATION_CODE_LABELS: Record<string, string> = {
  COMPATIBLE_EXPLICIT_ASSERTION: "Verified compatible by explicit graph assertion",
  COMPATIBLE_ADVERTISED_SUPPORT: "Compatible via modeled ecosystem support",
  INCOMPATIBLE_EXPLICIT_ASSERTION: "Confirmed incompatible by graph assertion",
  UNKNOWN_NO_COMPATIBILITY_EVIDENCE: "No compatibility evidence for this feature scope",
  UNKNOWN_CONFLICTING_ASSERTIONS: "Conflicting compatibility evidence exists",
};

export function formatFeatureScopeLabel(scope: string): string {
  return FEATURE_SCOPE_LABELS[scope] ?? humanizeCodeFallback(scope);
}

export function formatIntegrationTargetLabel(targetId: string, fallbackName?: string): string {
  if (fallbackName) return fallbackName;
  return ECOSYSTEM_LABELS[targetId] ?? PROTOCOL_LABELS[targetId] ?? targetId;
}

export function formatSetupDisplayName(
  setupId: string | null | undefined,
  setupSource?: "seeded" | "custom" | "none",
  customName?: string | null
): string {
  if (setupSource === "none" || (!setupId && setupSource !== "custom")) {
    return "No equipment assumed";
  }
  if (setupSource === "custom") {
    return customName?.trim() || "Custom Home Setup";
  }
  if (setupId && SETUP_LABELS[setupId]) {
    return SETUP_LABELS[setupId];
  }
  return setupId ?? "Example home setup";
}

export function formatReasonCodeLabel(code: string): string {
  return REASON_CODE_LABELS[code] ?? "Additional confirmation needed";
}

export function formatConditionCodeLabel(code: string): string {
  return CONDITION_CODE_LABELS[code] ?? humanizeCodeFallback(code);
}

export function formatExplanationCodeLabel(code: string): string {
  return EXPLANATION_CODE_LABELS[code] ?? humanizeCodeFallback(code);
}

export function formatRequirementLabel(
  key: string,
  operator: string,
  value: string,
  unit?: string | null
): string {
  const cleanValue = unit && !value.includes(unit) ? `${value} ${unit}` : value;

  if (key === "ios_version") {
    return operator === "gte" ? `iOS ${value} or later` : `iOS ${cleanValue}`;
  }
  if (key === "android_version") {
    return operator === "gte" ? `Android ${value} or later` : `Android ${cleanValue}`;
  }
  if (key === "wifi_band") {
    return `${value} Wi-Fi network`;
  }
  if (key === "ethernet_port") {
    return operator === "gte" && value === "1"
      ? "At least 1 router Ethernet port"
      : `Router Ethernet ports (${operator} ${value})`;
  }
  if (key === "microsd_capacity_gb") {
    return operator === "gte"
      ? `MicroSD card ${value} GB or larger`
      : `MicroSD ${cleanValue}`;
  }
  return `${humanizeCodeFallback(key)} (${cleanValue})`;
}

export function humanizeCodeFallback(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatOfferAvailabilityLabel(availability: string): string {
  switch (availability) {
    case "reference_msrp":
      return "Reference price · merchant availability not verified";
    case "in_stock":
      return "In stock (modeled)";
    case "out_of_stock":
      return "Out of stock";
    case "preorder":
      return "Preorder";
    default:
      return "Availability unverified";
  }
}
