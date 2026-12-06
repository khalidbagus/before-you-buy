import type { ConditionContext } from "./types.js";

export type ConditionVerdict = "applicable" | "not_applicable" | "unknown";

const ALWAYS_APPLICABLE_CODES = new Set<string>([
  "always",
  "ALWAYS",
  "HUB_REQUIRED",
  "CLOUD_PLAN_REQUIRED",
  "MATTER_BRIDGE_REQUIRED",
  "ZIGBEE_BRIDGE_REQUIRED",
  "POWER_ADAPTER_REQUIRED",
  "PERIODIC_BATTERY_REPLACEMENT",
  "LOCAL_STORAGE_REQUIRED",
  "WIFI_24GHZ_REQUIRED",
  "APP_SETUP_REQUIRED",
  "ROUTER_ETHERNET_REQUIRED",
  "SD_CAPACITY_MIN_128",
]);

/**
 * Deterministic condition evaluator for dependency edge conditionCodes.
 * Never uses dynamic eval or LLM interpretation.
 */
export function evaluateCondition(
  conditionCode: string,
  context: ConditionContext = {}
): ConditionVerdict {
  if (ALWAYS_APPLICABLE_CODES.has(conditionCode)) {
    return "applicable";
  }

  if (
    context.customFlags &&
    Object.prototype.hasOwnProperty.call(context.customFlags, conditionCode)
  ) {
    return context.customFlags[conditionCode] ? "applicable" : "not_applicable";
  }

  switch (conditionCode) {
    case "OUTDOOR_INSTALLATION": {
      if (context.installationEnvironment === "outdoor") return "applicable";
      if (context.installationEnvironment === "indoor") return "not_applicable";
      return "unknown";
    }
    case "CLOUD_BACKUP_ENABLED": {
      if (context.cloudBackupEnabled === true) return "applicable";
      if (context.cloudBackupEnabled === false) return "not_applicable";
      return "unknown";
    }
    case "EXPANDED_LOCAL_STORAGE": {
      if (context.expandedLocalStorage === true) return "applicable";
      if (context.expandedLocalStorage === false) return "not_applicable";
      return "unknown";
    }
    case "RECORDED_EVENT_HISTORY_CLOUD_ONLY": {
      if (context.usageProfile === "basic_monitoring") return "not_applicable";
      if (context.usageProfile === "recorded_event_history") {
        // Applies whenever user wants recorded history (even if local-only is unsupported, service flags featureFulfillment=unsupported)
        return context.storagePreference === "local" ? "not_applicable" : "applicable";
      }
      return "unknown";
    }
    case "RECORDED_EVENT_HISTORY_LOCAL": {
      if (context.usageProfile === "basic_monitoring") return "not_applicable";
      if (context.usageProfile === "recorded_event_history") {
        return context.storagePreference === "cloud" ? "not_applicable" : "applicable";
      }
      return "unknown";
    }
    case "RECORDED_EVENT_HISTORY_CLOUD": {
      if (context.usageProfile === "basic_monitoring") return "not_applicable";
      if (context.usageProfile === "recorded_event_history") {
        return context.storagePreference === "local" ? "not_applicable" : "applicable";
      }
      return "unknown";
    }
    default:
      return "unknown";
  }
}
