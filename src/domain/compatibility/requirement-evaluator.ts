import type {
  DataClassification,
  ProductRequirementAssertionRecord,
  RequirementNode,
} from "../../graph/types/graph.js";
import { evaluateCondition } from "../ownership/condition-evaluator.js";
import type { AnalysisMode, ConditionContext } from "../ownership/types.js";
import type { NormalizedUserSetup } from "../setup/types.js";
import type { CompatibilityIssueCode } from "./issues.js";
import type { RequirementFinding, RequirementStatus } from "./types.js";

const SUPPORTED_OPERATORS = new Set([
  "equals",
  "eq",
  "contains",
  "gte",
  "greater_than_or_equal",
  "version_gte",
  "version_greater_than_or_equal",
  "exists",
]);

export function parseDottedVersion(raw: string): number[] | null {
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d+)*$/.test(trimmed)) {
    return null;
  }
  const parts = trimmed.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isSafeInteger(n) || n < 0)) {
    return null;
  }
  return parts;
}

export function compareVersions(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left > right) return 1;
    if (left < right) return -1;
  }
  return 0;
}

export function normalizeStorageToGb(
  rawValue: string,
  unit: string | null
): number | null {
  const numeric = Number(rawValue.trim());
  if (!Number.isFinite(numeric) || numeric < 0) {
    return null;
  }
  const normalizedUnit = (unit ?? "GB").trim().toUpperCase();
  if (normalizedUnit === "GB") return numeric;
  if (normalizedUnit === "TB") return numeric * 1000;
  if (normalizedUnit === "MB") return numeric / 1000;
  return null;
}

function formatRequirementLabel(req: RequirementNode): string {
  switch (req.key) {
    case "wifi_band":
      return `Wi-Fi ${req.value}`;
    case "ethernet_port":
      return `Ethernet (${req.operator} ${req.value} ${req.unit ?? "port"})`;
    case "ios_version":
      return `iOS ${req.operator} ${req.value}`;
    case "android_version":
      return `Android ${req.operator} ${req.value}`;
    case "microsd_capacity":
      return `Local storage ${req.operator} ${req.value} ${req.unit ?? "GB"}`;
    default:
      return `${req.key} ${req.operator} ${req.value}${req.unit ? ` ${req.unit}` : ""}`;
  }
}

function evaluateCapabilityAgainstSetup(
  req: RequirementNode,
  setup: NormalizedUserSetup
): {
  status: RequirementStatus;
  reasonCode: CompatibilityIssueCode;
  actualValue: string | string[] | number | boolean | null;
} {
  if (!SUPPORTED_OPERATORS.has(req.operator)) {
    return {
      status: "unknown",
      reasonCode: "UNSUPPORTED_REQUIREMENT_OPERATOR",
      actualValue: null,
    };
  }

  const unsupported = new Set(setup.capabilities.explicitlyUnsupported);
  if (unsupported.has(req.key) || unsupported.has(`${req.key}:${req.value}`)) {
    return {
      status: "unsatisfied",
      reasonCode: "REQUIRED_CAPABILITY_MISSING",
      actualValue: false,
    };
  }

  switch (req.key) {
    case "wifi_band": {
      const bands = setup.capabilities.wifiBands;
      if (bands === null) {
        return {
          status: "unknown",
          reasonCode: "CAPABILITY_UNKNOWN",
          actualValue: null,
        };
      }
      const target = req.value.trim().toLowerCase();
      const hasMatch = bands.some((b) => b.trim().toLowerCase() === target);
      if (hasMatch) {
        return {
          status: "satisfied",
          reasonCode: "REQUIREMENT_SATISFIED",
          actualValue: bands,
        };
      }
      // Open-world semantics: reporting ["5 GHz"] without mentioning 2.4 GHz stays unknown.
      return {
        status: "unknown",
        reasonCode: "CAPABILITY_UNKNOWN",
        actualValue: bands,
      };
    }

    case "ethernet_port": {
      if (
        setup.capabilities.ethernetAvailable === false ||
        setup.capabilities.ethernetPorts === 0
      ) {
        return {
          status: "unsatisfied",
          reasonCode: "REQUIRED_CAPABILITY_MISSING",
          actualValue: 0,
        };
      }
      const ports = setup.capabilities.ethernetPorts;
      if (ports === null) {
        if (setup.capabilities.ethernetAvailable === true && req.operator === "exists") {
          return {
            status: "satisfied",
            reasonCode: "REQUIREMENT_SATISFIED",
            actualValue: true,
          };
        }
        return {
          status: "unknown",
          reasonCode: "CAPABILITY_UNKNOWN",
          actualValue: null,
        };
      }
      if (req.operator === "exists") {
        return {
          status: ports > 0 ? "satisfied" : "unsatisfied",
          reasonCode: ports > 0 ? "REQUIREMENT_SATISFIED" : "REQUIRED_CAPABILITY_MISSING",
          actualValue: ports,
        };
      }
      const expected = Number(req.value);
      if (!Number.isFinite(expected)) {
        return {
          status: "unknown",
          reasonCode: "CAPABILITY_UNKNOWN",
          actualValue: ports,
        };
      }
      if (ports >= expected) {
        return {
          status: "satisfied",
          reasonCode: "REQUIREMENT_SATISFIED",
          actualValue: ports,
        };
      }
      return {
        status: "unsatisfied",
        reasonCode: "CAPABILITY_VALUE_TOO_LOW",
        actualValue: ports,
      };
    }

    case "ios_version":
    case "android_version": {
      const actualStr =
        req.key === "ios_version"
          ? setup.capabilities.iosVersion
          : setup.capabilities.androidVersion;
      if (actualStr === null) {
        return {
          status: "unknown",
          reasonCode: "CAPABILITY_UNKNOWN",
          actualValue: null,
        };
      }
      const actualVer = parseDottedVersion(actualStr);
      const expectedVer = parseDottedVersion(req.value);
      if (!actualVer || !expectedVer) {
        return {
          status: "unknown",
          reasonCode: "CAPABILITY_VERSION_UNPARSEABLE",
          actualValue: actualStr,
        };
      }
      const cmp = compareVersions(actualVer, expectedVer);
      if (req.operator === "equals" || req.operator === "eq") {
        return {
          status: cmp === 0 ? "satisfied" : "unsatisfied",
          reasonCode: cmp === 0 ? "REQUIREMENT_SATISFIED" : "CAPABILITY_VALUE_TOO_LOW",
          actualValue: actualStr,
        };
      }
      if (cmp >= 0) {
        return {
          status: "satisfied",
          reasonCode: "REQUIREMENT_SATISFIED",
          actualValue: actualStr,
        };
      }
      return {
        status: "unsatisfied",
        reasonCode: "CAPABILITY_VALUE_TOO_LOW",
        actualValue: actualStr,
      };
    }

    case "microsd_capacity": {
      const actualGb = setup.capabilities.microsdCapacityGb;
      if (actualGb === null) {
        return {
          status: "unknown",
          reasonCode: "CAPABILITY_UNKNOWN",
          actualValue: null,
        };
      }
      const expectedGb = normalizeStorageToGb(req.value, req.unit);
      if (expectedGb === null) {
        return {
          status: "unknown",
          reasonCode: "CAPABILITY_UNIT_MISMATCH",
          actualValue: actualGb,
        };
      }
      if (actualGb >= expectedGb) {
        return {
          status: "satisfied",
          reasonCode: "REQUIREMENT_SATISFIED",
          actualValue: actualGb,
        };
      }
      return {
        status: "unsatisfied",
        reasonCode: "CAPABILITY_VALUE_TOO_LOW",
        actualValue: actualGb,
      };
    }

    default:
      return {
        status: "unknown",
        reasonCode: "CAPABILITY_UNKNOWN",
        actualValue: null,
      };
  }
}

export interface EvaluateRequirementsInput {
  records: ProductRequirementAssertionRecord[];
  setup: NormalizedUserSetup;
  productNames: Record<string, string>;
  originatingPathsByProduct: Record<
    string,
    Array<{ nodeIds: string[]; dependencyIds: string[]; hopDepth: number; assertionIds: string[] }>
  >;
  conditionContext?: ConditionContext;
  region?: string;
  asOf: string;
  analysisMode?: AnalysisMode;
}

export function evaluateRequirements(
  input: EvaluateRequirementsInput
): RequirementFinding[] {
  const analysisMode = input.analysisMode ?? "illustrative";
  const conditionContext = input.conditionContext ?? {};
  const grouped = new Map<string, RequirementFinding>();

  for (const record of input.records) {
    if (input.region && record.requirement.region !== input.region) {
      continue;
    }

    const condVerdict = evaluateCondition(record.conditionCode, conditionContext);
    if (condVerdict === "not_applicable") {
      continue;
    }

    const paths = input.originatingPathsByProduct[record.productId] ?? [
      {
        nodeIds: [record.productId],
        dependencyIds: [],
        hopDepth: 0,
        assertionIds: [],
      },
    ];

    const key = `${record.productId}:${record.requirement.requirementId}:${record.conditionCode}`;
    const existing = grouped.get(key);
    const subjectProductName =
      input.productNames[record.productId] ?? record.productId;

    if (condVerdict === "unknown") {
      if (!existing) {
        grouped.set(key, {
          requirementId: record.requirement.requirementId,
          subjectProductId: record.productId,
          subjectProductName,
          key: record.requirement.key,
          operator: record.requirement.operator,
          label: formatRequirementLabel(record.requirement),
          expectedValue: record.requirement.value,
          unit: record.requirement.unit,
          actualValue: null,
          status: "unknown",
          reasonCode: "REQUIREMENT_CONDITION_UNKNOWN",
          mandatory: record.mandatory,
          originatingPaths: paths.map((p) => ({
            nodeIds: p.nodeIds,
            dependencyIds: p.dependencyIds,
            hopDepth: p.hopDepth,
          })),
          dependencyAssertionIds: [
            ...new Set(paths.flatMap((p) => p.assertionIds)),
          ],
          requirementAssertionIds: record.assertion
            ? [record.assertion.assertionId]
            : [],
          sourceIds: record.sources.map((s) => s.sourceId),
          dataClassification:
            record.assertion?.dataClassification ??
            record.requirement.dataClassification,
        });
      }
      continue;
    }

    // Check RequirementAssertion + Source provenance eligibility
    const assertion = record.assertion;
    const assertionValid =
      assertion !== null &&
      assertion.verificationStatus !== "superseded" &&
      assertion.verificationStatus !== "disputed" &&
      record.sources.length > 0 &&
      (analysisMode === "illustrative" ||
        assertion.verificationStatus === "verified") &&
      (assertion.validFrom === null || input.asOf >= assertion.validFrom) &&
      (assertion.validUntil === null || input.asOf <= assertion.validUntil);

    if (!assertionValid) {
      if (!existing) {
        grouped.set(key, {
          requirementId: record.requirement.requirementId,
          subjectProductId: record.productId,
          subjectProductName,
          key: record.requirement.key,
          operator: record.requirement.operator,
          label: formatRequirementLabel(record.requirement),
          expectedValue: record.requirement.value,
          unit: record.requirement.unit,
          actualValue: null,
          status: "unknown",
          reasonCode: "REQUIREMENT_EVIDENCE_MISSING",
          mandatory: record.mandatory,
          originatingPaths: paths.map((p) => ({
            nodeIds: p.nodeIds,
            dependencyIds: p.dependencyIds,
            hopDepth: p.hopDepth,
          })),
          dependencyAssertionIds: [
            ...new Set(paths.flatMap((p) => p.assertionIds)),
          ],
          requirementAssertionIds: assertion ? [assertion.assertionId] : [],
          sourceIds: record.sources.map((s) => s.sourceId),
          dataClassification:
            assertion?.dataClassification ?? record.requirement.dataClassification,
        });
      }
      continue;
    }

    const isInitialSetupAlreadyConfigured =
      assertion.lifecycleScope === "initial_setup" &&
      input.setup.configuredProductIds.includes(record.productId);

    const evalResult = isInitialSetupAlreadyConfigured
      ? {
          status: "satisfied" as const,
          reasonCode: "ALREADY_CONFIGURED_EQUIPMENT" as const,
          actualValue: "already_configured",
        }
      : evaluateCapabilityAgainstSetup(record.requirement, input.setup);

    const dataClass: DataClassification = assertion.dataClassification;

    if (!existing) {
      grouped.set(key, {
        requirementId: record.requirement.requirementId,
        subjectProductId: record.productId,
        subjectProductName,
        key: record.requirement.key,
        operator: record.requirement.operator,
        label: formatRequirementLabel(record.requirement),
        expectedValue: record.requirement.value,
        unit: record.requirement.unit,
        actualValue: evalResult.actualValue,
        status: evalResult.status,
        reasonCode: evalResult.reasonCode,
        mandatory: record.mandatory,
        originatingPaths: paths.map((p) => ({
          nodeIds: p.nodeIds,
          dependencyIds: p.dependencyIds,
          hopDepth: p.hopDepth,
        })),
        dependencyAssertionIds: [
          ...new Set(paths.flatMap((p) => p.assertionIds)),
        ],
        requirementAssertionIds: [assertion.assertionId],
        sourceIds: record.sources.map((s) => s.sourceId),
        dataClassification: dataClass,
      });
    } else {
      existing.requirementAssertionIds = [
        ...new Set([...existing.requirementAssertionIds, assertion.assertionId]),
      ];
      existing.sourceIds = [
        ...new Set([
          ...existing.sourceIds,
          ...record.sources.map((s) => s.sourceId),
        ]),
      ];
    }
  }

  return [...grouped.values()].sort((a, b) =>
    `${a.subjectProductId}:${a.requirementId}`.localeCompare(
      `${b.subjectProductId}:${b.requirementId}`
    )
  );
}
