import { describe, expect, it } from "vitest";
import {
  compareVersions,
  evaluateRequirements,
  normalizeStorageToGb,
  parseDottedVersion,
} from "../src/domain/compatibility/requirement-evaluator.js";
import {
  createEmptySetup,
  normalizeCustomSetup,
} from "../src/domain/setup/setup-normalizer.js";
import type { ProductRequirementAssertionRecord } from "../src/graph/types/graph.js";

function makeReqRecord(params: {
  requirementId: string;
  key: string;
  operator: string;
  value: string;
  unit?: string | null;
  conditionCode?: string;
  mandatory?: boolean;
  hasEvidence?: boolean;
  verificationStatus?: "verified" | "illustrative" | "disputed" | "superseded";
}): ProductRequirementAssertionRecord {
  const hasEvidence = params.hasEvidence ?? true;
  return {
    productId: "prod-1",
    mandatory: params.mandatory ?? true,
    conditionCode: params.conditionCode ?? "always",
    requirement: {
      requirementId: params.requirementId,
      kind: "technical",
      key: params.key,
      operator: params.operator,
      value: params.value,
      unit: params.unit ?? null,
      region: "US",
      dataClassification: "illustrative",
    },
    assertion: hasEvidence
      ? {
          assertionId: `ra-${params.requirementId}`,
          verificationStatus: params.verificationStatus ?? "illustrative",
          mandatory: params.mandatory ?? true,
          conditionCode: params.conditionCode ?? "always",
          scope: "base",
          region: "US",
          validFrom: "2026-12-01T00:00:00Z",
          validUntil: null,
          recordedAt: "2026-12-01T00:00:00Z",
          dataClassification: "illustrative",
          notes: null,
        }
      : null,
    sources: hasEvidence
      ? [
          {
            sourceId: "src-1",
            url: null,
            publisher: "Demo",
            sourceType: "synthetic_demo",
            title: "Demo",
            publishedAt: null,
            retrievedAt: "2026-12-01T00:00:00Z",
            contentHash: null,
            dataClassification: "illustrative",
          },
        ]
      : [],
  };
}

describe("Requirement Evaluator (§21 B)", () => {
  const asOf = "2026-12-05T12:00:00Z";
  const basePaths = {
    "prod-1": [
      { nodeIds: ["prod-1"], dependencyIds: [], hopDepth: 0, assertionIds: [] },
    ],
  };

  it("evaluates Wi-Fi bands under open-world semantics", () => {
    const wifiReq = makeReqRecord({
      requirementId: "req-wifi",
      key: "wifi_band",
      operator: "equals",
      value: "2.4 GHz",
    });

    // Confirmed 2.4 GHz + multiple bands
    const multiBandSetup = normalizeCustomSetup({
      capabilities: { wifiBands: ["2.4 GHz", "5 GHz"] },
    });
    const resOk = evaluateRequirements({
      records: [wifiReq],
      setup: multiBandSetup,
      productNames: { "prod-1": "Cam" },
      originatingPathsByProduct: basePaths,
      asOf,
    });
    expect(resOk[0].status).toBe("satisfied");
    expect(resOk[0].reasonCode).toBe("REQUIREMENT_SATISFIED");

    // 5 GHz only reported without saying 2.4 GHz is unsupported -> unknown!
    const fiveOnlySetup = normalizeCustomSetup({
      capabilities: { wifiBands: ["5 GHz"] },
    });
    const resUnknown = evaluateRequirements({
      records: [wifiReq],
      setup: fiveOnlySetup,
      productNames: { "prod-1": "Cam" },
      originatingPathsByProduct: basePaths,
      asOf,
    });
    expect(resUnknown[0].status).toBe("unknown");
    expect(resUnknown[0].reasonCode).toBe("CAPABILITY_UNKNOWN");

    // Explicitly unsupported 2.4 GHz -> unsatisfied!
    const unsupportedSetup = normalizeCustomSetup({
      capabilities: { explicitlyUnsupported: ["wifi_band:2.4 GHz"] },
    });
    const resFail = evaluateRequirements({
      records: [wifiReq],
      setup: unsupportedSetup,
      productNames: { "prod-1": "Cam" },
      originatingPathsByProduct: basePaths,
      asOf,
    });
    expect(resFail[0].status).toBe("unsatisfied");
    expect(resFail[0].reasonCode).toBe("REQUIRED_CAPABILITY_MISSING");
  });

  it("evaluates numeric capacity with unit normalization (not lexicographic)", () => {
    expect(normalizeStorageToGb("1", "TB")).toBe(1000);
    const sdReq = makeReqRecord({
      requirementId: "req-sd",
      key: "microsd_capacity",
      operator: "gte",
      value: "128",
      unit: "GB",
    });

    const okSetup = normalizeCustomSetup({
      capabilities: { microsdCapacityGb: 256 },
    });
    const lowSetup = normalizeCustomSetup({
      capabilities: { microsdCapacityGb: 64 },
    });
    const missingSetup = createEmptySetup();

    expect(
      evaluateRequirements({
        records: [sdReq],
        setup: okSetup,
        productNames: { "prod-1": "Cam" },
        originatingPathsByProduct: basePaths,
        asOf,
      })[0].status
    ).toBe("satisfied");

    const lowRes = evaluateRequirements({
      records: [sdReq],
      setup: lowSetup,
      productNames: { "prod-1": "Cam" },
      originatingPathsByProduct: basePaths,
      asOf,
    })[0];
    expect(lowRes.status).toBe("unsatisfied");
    expect(lowRes.reasonCode).toBe("CAPABILITY_VALUE_TOO_LOW");

    expect(
      evaluateRequirements({
        records: [sdReq],
        setup: missingSetup,
        productNames: { "prod-1": "Cam" },
        originatingPathsByProduct: basePaths,
        asOf,
      })[0].status
    ).toBe("unknown");

    // Incompatible unit -> unknown
    const badUnitReq = makeReqRecord({
      requirementId: "req-sd-badunit",
      key: "microsd_capacity",
      operator: "gte",
      value: "128",
      unit: "GHz",
    });
    const unitRes = evaluateRequirements({
      records: [badUnitReq],
      setup: okSetup,
      productNames: { "prod-1": "Cam" },
      originatingPathsByProduct: basePaths,
      asOf,
    })[0];
    expect(unitRes.status).toBe("unknown");
    expect(unitRes.reasonCode).toBe("CAPABILITY_UNIT_MISMATCH");
  });

  it("evaluates dotted version numbers numerically (10.0 > 9.5) and rejects unparseable as unknown", () => {
    const v95 = parseDottedVersion("9.5");
    const v10 = parseDottedVersion("10.0");
    expect(v95).not.toBeNull();
    expect(v10).not.toBeNull();
    expect(compareVersions(v10!, v95!)).toBe(1);

    const iosReq = makeReqRecord({
      requirementId: "req-ios",
      key: "ios_version",
      operator: "gte",
      value: "16.0",
    });

    const ios17 = normalizeCustomSetup({ capabilities: { iosVersion: "17.4" } });
    const ios15 = normalizeCustomSetup({ capabilities: { iosVersion: "15.8" } });
    const iosBad = normalizeCustomSetup({
      capabilities: { iosVersion: "beta-preview" },
    });

    expect(
      evaluateRequirements({
        records: [iosReq],
        setup: ios17,
        productNames: { "prod-1": "Cam" },
        originatingPathsByProduct: basePaths,
        asOf,
      })[0].status
    ).toBe("satisfied");

    expect(
      evaluateRequirements({
        records: [iosReq],
        setup: ios15,
        productNames: { "prod-1": "Cam" },
        originatingPathsByProduct: basePaths,
        asOf,
      })[0].status
    ).toBe("unsatisfied");

    const badVerRes = evaluateRequirements({
      records: [iosReq],
      setup: iosBad,
      productNames: { "prod-1": "Cam" },
      originatingPathsByProduct: basePaths,
      asOf,
    })[0];
    expect(badVerRes.status).toBe("unknown");
    expect(badVerRes.reasonCode).toBe("CAPABILITY_VERSION_UNPARSEABLE");
  });

  it("handles unsupported operators, unknown/inactive conditions, and missing requirement evidence", () => {
    const setup = normalizeCustomSetup({
      capabilities: { wifiBands: ["2.4 GHz"], ethernetPorts: 2 },
    });

    const badOp = makeReqRecord({
      requirementId: "req-op",
      key: "ethernet_port",
      operator: "regex_match",
      value: "1",
    });
    expect(
      evaluateRequirements({
        records: [badOp],
        setup,
        productNames: { "prod-1": "Cam" },
        originatingPathsByProduct: basePaths,
        asOf,
      })[0].reasonCode
    ).toBe("UNSUPPORTED_REQUIREMENT_OPERATOR");

    const unknownCond = makeReqRecord({
      requirementId: "req-ucond",
      key: "ethernet_port",
      operator: "gte",
      value: "1",
      conditionCode: "MYSTERY_REQ_COND",
    });
    expect(
      evaluateRequirements({
        records: [unknownCond],
        setup,
        productNames: { "prod-1": "Cam" },
        originatingPathsByProduct: basePaths,
        asOf,
      })[0].reasonCode
    ).toBe("REQUIREMENT_CONDITION_UNKNOWN");

    const inactiveCond = makeReqRecord({
      requirementId: "req-inact",
      key: "ethernet_port",
      operator: "gte",
      value: "1",
      conditionCode: "OUTDOOR_INSTALLATION",
    });
    expect(
      evaluateRequirements({
        records: [inactiveCond],
        setup,
        productNames: { "prod-1": "Cam" },
        originatingPathsByProduct: basePaths,
        conditionContext: { installationEnvironment: "indoor" },
        asOf,
      })
    ).toHaveLength(0);

    const noEvidence = makeReqRecord({
      requirementId: "req-noev",
      key: "ethernet_port",
      operator: "gte",
      value: "1",
      hasEvidence: false,
    });
    const noEvRes = evaluateRequirements({
      records: [noEvidence],
      setup,
      productNames: { "prod-1": "Cam" },
      originatingPathsByProduct: basePaths,
      asOf,
    })[0];
    expect(noEvRes.status).toBe("unknown");
    expect(noEvRes.reasonCode).toBe("REQUIREMENT_EVIDENCE_MISSING");
  });
});
