import type {
  DataClassification,
  ProductCompatibilityRecord,
} from "../../graph/types/graph.js";
import type { AnalysisMode } from "../ownership/types.js";
import { compareVersions, parseDottedVersion } from "./requirement-evaluator.js";
import type { IntegrationFinding, IntegrationRequest } from "./types.js";

function evaluateFirmwareApplicability(
  firmwareRange: string | null,
  actualFirmware: string | null
): { status: "applicable" | "not_applicable" | "unknown"; reason?: string } {
  if (firmwareRange === null || firmwareRange.trim() === "*") {
    return { status: "applicable" };
  }

  const trimmed = firmwareRange.trim();
  const gteMatch = /^>=\s*(\d+(?:\.\d+)*)$/.exec(trimmed);
  if (gteMatch) {
    if (actualFirmware === null) {
      return { status: "applicable" };
    }
    const minVer = parseDottedVersion(gteMatch[1]);
    const actualVer = parseDottedVersion(actualFirmware);
    if (!minVer || !actualVer) {
      return {
        status: "unknown",
        reason: `Firmware version '${actualFirmware}' cannot be parsed against '${trimmed}'.`,
      };
    }
    return compareVersions(actualVer, minVer) >= 0
      ? { status: "applicable" }
      : {
          status: "not_applicable",
          reason: `Firmware '${actualFirmware}' is below required '${trimmed}'.`,
        };
  }

  const exactVer = parseDottedVersion(trimmed);
  if (exactVer) {
    if (actualFirmware === null) {
      return {
        status: "unknown",
        reason: `Exact firmware constraint '${trimmed}' requires confirmed firmware version.`,
      };
    }
    const actualVer = parseDottedVersion(actualFirmware);
    if (!actualVer) {
      return {
        status: "unknown",
        reason: `Firmware version '${actualFirmware}' cannot be parsed.`,
      };
    }
    return compareVersions(actualVer, exactVer) === 0
      ? { status: "applicable" }
      : {
          status: "not_applicable",
          reason: `Firmware '${actualFirmware}' does not match '${trimmed}'.`,
        };
  }

  return {
    status: "unknown",
    reason: `Unsupported firmware range syntax '${trimmed}'.`,
  };
}

export interface ResolveIntegrationAssertionsInput {
  productId: string;
  integrations: IntegrationRequest[];
  assertions: ProductCompatibilityRecord[];
  targetNames: Record<string, string>;
  region?: string;
  asOf: string;
  analysisMode?: AnalysisMode;
  productFirmwareVersion?: string | null;
}

export function resolveIntegrationAssertions(
  input: ResolveIntegrationAssertionsInput
): IntegrationFinding[] {
  const analysisMode = input.analysisMode ?? "illustrative";
  const findings: IntegrationFinding[] = [];

  for (const req of input.integrations) {
    const targetName = input.targetNames[req.targetId] ?? req.targetId;
    const candidates = input.assertions.filter(
      (a) =>
        a.productId === input.productId &&
        a.targetKind === req.targetKind &&
        a.targetId === req.targetId
    );

    const activePositive: ProductCompatibilityRecord[] = [];
    const activeNegative: ProductCompatibilityRecord[] = [];
    const unknownApplicability: Array<{ assertionId: string; reason: string }> = [];
    const excludedAssertions: Array<{ assertionId: string; reason: string }> = [];

    for (const candidate of candidates) {
      const a = candidate.assertion;

      if (a.scope !== req.featureScope) {
        excludedAssertions.push({
          assertionId: a.assertionId,
          reason: `Feature scope '${a.scope}' does not match requested '${req.featureScope}'.`,
        });
        continue;
      }

      if (input.region && a.region !== input.region) {
        excludedAssertions.push({
          assertionId: a.assertionId,
          reason: `Region '${a.region}' does not match requested '${input.region}'.`,
        });
        continue;
      }

      if (a.verificationStatus === "superseded") {
        excludedAssertions.push({
          assertionId: a.assertionId,
          reason: "Assertion is superseded.",
        });
        continue;
      }

      if (a.verificationStatus === "disputed") {
        excludedAssertions.push({
          assertionId: a.assertionId,
          reason: "Assertion is disputed.",
        });
        continue;
      }

      if (analysisMode === "verified" && a.verificationStatus !== "verified") {
        excludedAssertions.push({
          assertionId: a.assertionId,
          reason: `Assertion verificationStatus '${a.verificationStatus}' is not eligible in verified mode.`,
        });
        continue;
      }

      if (candidate.sources.length === 0) {
        excludedAssertions.push({
          assertionId: a.assertionId,
          reason: "Assertion is missing supporting Source provenance.",
        });
        continue;
      }

      if (a.validFrom !== null && input.asOf < a.validFrom) {
        excludedAssertions.push({
          assertionId: a.assertionId,
          reason: `Assertion validFrom '${a.validFrom}' is after asOf '${input.asOf}'.`,
        });
        continue;
      }

      if (a.validUntil !== null && input.asOf > a.validUntil) {
        excludedAssertions.push({
          assertionId: a.assertionId,
          reason: `Assertion expired at '${a.validUntil}'.`,
        });
        continue;
      }

      const fwCheck = evaluateFirmwareApplicability(
        a.firmwareRange,
        input.productFirmwareVersion ?? null
      );
      if (fwCheck.status === "not_applicable") {
        excludedAssertions.push({
          assertionId: a.assertionId,
          reason: fwCheck.reason ?? "Firmware out of range.",
        });
        continue;
      }
      if (fwCheck.status === "unknown") {
        unknownApplicability.push({
          assertionId: a.assertionId,
          reason: fwCheck.reason ?? "Firmware applicability unknown.",
        });
        excludedAssertions.push({
          assertionId: a.assertionId,
          reason: fwCheck.reason ?? "Firmware applicability unknown.",
        });
        continue;
      }

      if (a.status === "compatible") {
        activePositive.push(candidate);
      } else {
        activeNegative.push(candidate);
      }
    }

    const activeDataClass: DataClassification =
      [...activePositive, ...activeNegative].every(
        (c) => c.assertion.dataClassification === "verified"
      ) && activePositive.length + activeNegative.length > 0
        ? "verified"
        : "illustrative";

    if (activePositive.length > 0 && activeNegative.length > 0) {
      const allConflicting = [...activePositive, ...activeNegative];
      findings.push({
        targetId: req.targetId,
        targetKind: req.targetKind,
        targetName,
        featureScope: req.featureScope,
        mandatory: req.mandatory,
        status: "unknown",
        explanationCode: "COMPATIBILITY_CONFLICT",
        explanation: `Conflicting active compatibility assertions exist for '${targetName}' scope '${req.featureScope}'.`,
        supportingAssertionIds: [],
        conflictingAssertionIds: allConflicting.map((c) => c.assertion.assertionId),
        sourceIds: [
          ...new Set(
            allConflicting.flatMap((c) => c.sources.map((s) => s.sourceId))
          ),
        ],
        sourceUrls: [
          ...new Set(allConflicting.flatMap((c) => c.sources.map((s) => s.url))),
        ],
        excludedAssertions,
        asOf: input.asOf,
        dataClassification: activeDataClass,
      });
    } else if (activePositive.length > 0 && unknownApplicability.length === 0) {
      findings.push({
        targetId: req.targetId,
        targetKind: req.targetKind,
        targetName,
        featureScope: req.featureScope,
        mandatory: req.mandatory,
        status: "compatible",
        explanationCode: "COMPATIBLE_ASSERTION_FOUND",
        explanation: `Supported by ${activePositive.length} active compatibility assertion(s) for '${targetName}' scope '${req.featureScope}'.`,
        supportingAssertionIds: activePositive.map((c) => c.assertion.assertionId),
        conflictingAssertionIds: [],
        sourceIds: [
          ...new Set(
            activePositive.flatMap((c) => c.sources.map((s) => s.sourceId))
          ),
        ],
        sourceUrls: [
          ...new Set(activePositive.flatMap((c) => c.sources.map((s) => s.url))),
        ],
        excludedAssertions,
        asOf: input.asOf,
        dataClassification: activeDataClass,
      });
    } else if (activeNegative.length > 0 && unknownApplicability.length === 0) {
      findings.push({
        targetId: req.targetId,
        targetKind: req.targetKind,
        targetName,
        featureScope: req.featureScope,
        mandatory: req.mandatory,
        status: "incompatible",
        explanationCode: "INCOMPATIBLE_ASSERTION_FOUND",
        explanation: `Documented incompatible for '${targetName}' scope '${req.featureScope}'.`,
        supportingAssertionIds: activeNegative.map((c) => c.assertion.assertionId),
        conflictingAssertionIds: [],
        sourceIds: [
          ...new Set(
            activeNegative.flatMap((c) => c.sources.map((s) => s.sourceId))
          ),
        ],
        sourceUrls: [
          ...new Set(activeNegative.flatMap((c) => c.sources.map((s) => s.url))),
        ],
        excludedAssertions,
        asOf: input.asOf,
        dataClassification: activeDataClass,
      });
    } else if (unknownApplicability.length > 0) {
      findings.push({
        targetId: req.targetId,
        targetKind: req.targetKind,
        targetName,
        featureScope: req.featureScope,
        mandatory: req.mandatory,
        status: "unknown",
        explanationCode: "COMPATIBILITY_FIRMWARE_UNKNOWN",
        explanation: unknownApplicability.map((u) => u.reason).join(" "),
        supportingAssertionIds: [],
        conflictingAssertionIds: [],
        sourceIds: [],
        sourceUrls: [],
        excludedAssertions,
        asOf: input.asOf,
        dataClassification: analysisMode === "verified" ? "verified" : "illustrative",
      });
    } else {
      findings.push({
        targetId: req.targetId,
        targetKind: req.targetKind,
        targetName,
        featureScope: req.featureScope,
        mandatory: req.mandatory,
        status: "unknown",
        explanationCode: "COMPATIBILITY_EVIDENCE_MISSING",
        explanation: `No active eligible compatibility assertion exists for '${targetName}' scope '${req.featureScope}'.`,
        supportingAssertionIds: [],
        conflictingAssertionIds: [],
        sourceIds: [],
        sourceUrls: [],
        excludedAssertions,
        asOf: input.asOf,
        dataClassification: analysisMode === "verified" ? "verified" : "illustrative",
      });
    }
  }

  return findings;
}
