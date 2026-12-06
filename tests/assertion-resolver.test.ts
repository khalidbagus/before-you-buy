import { describe, expect, it } from "vitest";
import { resolveIntegrationAssertions } from "../src/domain/compatibility/assertion-resolver.js";
import type { ProductCompatibilityRecord } from "../src/graph/types/graph.js";

function makeCompatRecord(params: {
  assertionId: string;
  productId?: string;
  targetKind?: "Ecosystem" | "Protocol" | "Product";
  targetId?: string;
  status?: "compatible" | "incompatible";
  scope?: string;
  region?: string;
  verificationStatus?: "verified" | "illustrative" | "disputed" | "superseded";
  dataClassification?: "illustrative" | "verified";
  firmwareRange?: string | null;
  validFrom?: string | null;
  validUntil?: string | null;
  hasSource?: boolean;
}): ProductCompatibilityRecord {
  const hasSource = params.hasSource ?? true;
  return {
    productId: params.productId ?? "prod-cam",
    targetKind: params.targetKind ?? "Ecosystem",
    targetId: params.targetId ?? "eco-apple-home",
    targetName: params.targetId ?? "eco-apple-home",
    assertion: {
      assertionId: params.assertionId,
      status: params.status ?? "compatible",
      verificationStatus: params.verificationStatus ?? "illustrative",
      scope: params.scope ?? "live_view",
      region: params.region ?? "US",
      firmwareRange:
        params.firmwareRange === undefined ? "*" : params.firmwareRange,
      validFrom:
        params.validFrom === undefined ? "2026-12-01T00:00:00Z" : params.validFrom,
      validUntil: params.validUntil ?? null,
      recordedAt: "2026-12-01T00:00:00Z",
      dataClassification: params.dataClassification ?? "illustrative",
      notes: null,
    },
    sources: hasSource
      ? [
          {
            sourceId: "src-compat",
            url: null,
            publisher: "Demo",
            sourceType: "synthetic_demo",
            title: "Demo",
            publishedAt: null,
            retrievedAt: "2026-12-01T00:00:00Z",
            contentHash: null,
            dataClassification: params.dataClassification ?? "illustrative",
          },
        ]
      : [],
  };
}

describe("Compatibility Assertion Resolver (§21 A)", () => {
  const asOf = "2026-12-05T12:00:00Z";
  const baseReq = {
    targetId: "eco-apple-home",
    targetKind: "Ecosystem" as const,
    featureScope: "live_view",
    mandatory: true,
  };

  it("handles positive, negative, missing, missing-source, and verified-mode filtering", () => {
    const pos = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [baseReq],
      assertions: [makeCompatRecord({ assertionId: "a1", status: "compatible" })],
      targetNames: { "eco-apple-home": "Apple Home" },
      asOf,
      analysisMode: "illustrative",
    });
    expect(pos[0].status).toBe("compatible");

    const neg = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [baseReq],
      assertions: [makeCompatRecord({ assertionId: "a2", status: "incompatible" })],
      targetNames: { "eco-apple-home": "Apple Home" },
      asOf,
      analysisMode: "illustrative",
    });
    expect(neg[0].status).toBe("incompatible");

    const missing = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [baseReq],
      assertions: [],
      targetNames: { "eco-apple-home": "Apple Home" },
      asOf,
    });
    expect(missing[0].status).toBe("unknown");
    expect(missing[0].explanationCode).toBe("COMPATIBILITY_EVIDENCE_MISSING");

    const noSource = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [baseReq],
      assertions: [makeCompatRecord({ assertionId: "a-nosrc", hasSource: false })],
      targetNames: { "eco-apple-home": "Apple Home" },
      asOf,
    });
    expect(noSource[0].status).toBe("unknown");

    // Synthetic rejected in verified mode
    const rejectedInVerified = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [baseReq],
      assertions: [makeCompatRecord({ assertionId: "a-syn" })],
      targetNames: { "eco-apple-home": "Apple Home" },
      asOf,
      analysisMode: "verified",
    });
    expect(rejectedInVerified[0].status).toBe("unknown");
  });

  it("handles region, future validity, expired, superseded, and firmware constraints", () => {
    const assertions = [
      makeCompatRecord({ assertionId: "a-eu", region: "EU" }),
      makeCompatRecord({ assertionId: "a-future", validFrom: "2026-12-20T00:00:00Z" }),
      makeCompatRecord({ assertionId: "a-expired", validUntil: "2026-12-02T00:00:00Z" }),
      makeCompatRecord({ assertionId: "a-sup", verificationStatus: "superseded" }),
    ];

    const noneEligible = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [baseReq],
      assertions,
      targetNames: { "eco-apple-home": "Apple Home" },
      region: "US",
      asOf,
    });
    expect(noneEligible[0].status).toBe("unknown");
    expect(noneEligible[0].excludedAssertions).toHaveLength(4);

    // Unsupported firmware syntax -> unknown applicability
    const badFwSyntax = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [baseReq],
      assertions: [makeCompatRecord({ assertionId: "a-fw-syn", firmwareRange: "~1.2-beta" })],
      targetNames: { "eco-apple-home": "Apple Home" },
      asOf,
    });
    expect(badFwSyntax[0].status).toBe("unknown");
    expect(badFwSyntax[0].explanationCode).toBe("COMPATIBILITY_FIRMWARE_UNKNOWN");

    // Unparsable actual firmware -> unknown applicability
    const badActualFw = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [baseReq],
      assertions: [makeCompatRecord({ assertionId: "a-fw-min", firmwareRange: ">=2.0.0" })],
      targetNames: { "eco-apple-home": "Apple Home" },
      asOf,
      productFirmwareVersion: "custom-nightly",
    });
    expect(badActualFw[0].status).toBe("unknown");
  });

  it("detects conflicts on same scope, keeps distinct feature scopes isolated, and avoids transitive/protocol inference", () => {
    const conflict = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [baseReq],
      assertions: [
        makeCompatRecord({ assertionId: "a-pos", status: "compatible" }),
        makeCompatRecord({ assertionId: "a-neg", status: "incompatible" }),
      ],
      targetNames: { "eco-apple-home": "Apple Home" },
      asOf,
    });
    expect(conflict[0].status).toBe("unknown");
    expect(conflict[0].explanationCode).toBe("COMPATIBILITY_CONFLICT");
    expect(conflict[0].conflictingAssertionIds).toEqual(["a-pos", "a-neg"]);

    // Distinct feature scopes: live_view compatible, continuous_recording incompatible, ptz unknown
    const multiScopeAssertions = [
      makeCompatRecord({ assertionId: "a-live", scope: "live_view", status: "compatible" }),
      makeCompatRecord({ assertionId: "a-rec", scope: "continuous_recording", status: "incompatible" }),
    ];
    const multiScope = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [
        { ...baseReq, featureScope: "live_view" },
        { ...baseReq, featureScope: "continuous_recording" },
        { ...baseReq, featureScope: "ptz_control" },
      ],
      assertions: multiScopeAssertions,
      targetNames: { "eco-apple-home": "Apple Home" },
      asOf,
    });
    expect(multiScope.map((m) => m.status)).toEqual([
      "compatible",
      "incompatible",
      "unknown",
    ]);

    // No transitive inference: Camera compatible with Hub, Hub compatible with Apple Home -> Camera with Apple Home is still unknown!
    const transitiveCheck = resolveIntegrationAssertions({
      productId: "prod-cam",
      integrations: [baseReq],
      assertions: [
        makeCompatRecord({
          assertionId: "a-cam-hub",
          productId: "prod-cam",
          targetKind: "Product",
          targetId: "prod-hub",
        }),
        makeCompatRecord({
          assertionId: "a-hub-apple",
          productId: "prod-hub",
          targetKind: "Ecosystem",
          targetId: "eco-apple-home",
        }),
      ],
      targetNames: { "eco-apple-home": "Apple Home" },
      asOf,
    });
    expect(transitiveCheck[0].status).toBe("unknown");
  });
});
