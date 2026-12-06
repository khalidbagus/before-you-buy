import { describe, expect, it } from "vitest";
import { evaluateCompatibility } from "../src/domain/compatibility/compatibility-engine.js";
import type { IntegrationRequest } from "../src/domain/compatibility/types.js";
import { createIssue } from "../src/domain/ownership/issues.js";
import type { ResolvedDependencyRequirement } from "../src/domain/ownership/types.js";
import { normalizeCustomSetup } from "../src/domain/setup/setup-normalizer.js";
import type {
  ProductCompatibilityRecord,
  ProductRequirementAssertionRecord,
} from "../src/graph/types/graph.js";

const HUB_DEP: ResolvedDependencyRequirement = {
  targetKind: "Product",
  targetId: "prod-proprietary-hub",
  targetName: "Proprietary Hub",
  targetProperties: {},
  baselineQuantity: 1,
  incrementalQuantity: 1,
  alreadyOwnedQuantity: 0,
  costSharingPolicy: "shared",
  verificationStatus: "illustrative",
  assertionIds: ["da-hub"],
  dependencyIds: ["dep-hub"],
  sourceIds: ["src-1"],
  paths: [
    {
      dependencyIds: ["dep-hub"],
      assertionIds: ["da-hub"],
      hopDepth: 1,
      effectiveQuantity: 1,
    },
  ],
};

const REQ_WIFI: ProductRequirementAssertionRecord = {
  productId: "prod-cam",
  mandatory: true,
  conditionCode: "always",
  requirement: {
    requirementId: "req-wifi",
    kind: "network",
    key: "wifi_band",
    operator: "equals",
    value: "2.4 GHz",
    unit: "GHz",
    region: "US",
    dataClassification: "illustrative",
  },
  assertion: {
    assertionId: "ra-wifi",
    verificationStatus: "illustrative",
    mandatory: true,
    conditionCode: "always",
    scope: "network",
    region: "US",
    validFrom: "2026-12-01T00:00:00Z",
    validUntil: null,
    recordedAt: "2026-12-01T00:00:00Z",
    dataClassification: "illustrative",
    notes: null,
  },
  sources: [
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
  ],
};

const COMPAT_GOOGLE: ProductCompatibilityRecord = {
  productId: "prod-cam",
  targetKind: "Ecosystem",
  targetId: "eco-google-home",
  targetName: "Google Home",
  assertion: {
    assertionId: "ca-gh",
    status: "compatible",
    verificationStatus: "illustrative",
    scope: "live_view",
    region: "US",
    firmwareRange: "*",
    validFrom: "2026-12-01T00:00:00Z",
    validUntil: null,
    recordedAt: "2026-12-01T00:00:00Z",
    dataClassification: "illustrative",
    notes: null,
  },
  sources: REQ_WIFI.sources,
};

describe("Operational Readiness & Overall Compatibility (§21 C, D)", () => {
  const asOf = "2026-12-05T12:00:00Z";
  const integGoogle: IntegrationRequest = {
    targetId: "eco-google-home",
    targetKind: "Ecosystem",
    featureScope: "live_view",
    mandatory: true,
  };

  function runEval(params: {
    setup: ReturnType<typeof normalizeCustomSetup>;
    integrations?: IntegrationRequest[];
    deps?: ResolvedDependencyRequirement[];
    resolverIssues?: ReturnType<typeof createIssue>[];
    catalogCoverage?: "complete_illustrative" | "partial";
  }) {
    return evaluateCompatibility({
      productId: "prod-cam",
      catalogCoverage: params.catalogCoverage ?? "complete_illustrative",
      setup: params.setup,
      integrations: params.integrations ?? [integGoogle],
      resolvedDependencies: params.deps ?? [HUB_DEP],
      resolverIssues: params.resolverIssues ?? [],
      requirementRecords: [REQ_WIFI],
      compatibilityRecords: [COMPAT_GOOGLE],
      advertisedProtocols: [],
      advertisedEcosystems: [],
      productNames: {
        "prod-cam": "Cam",
        "prod-proprietary-hub": "Proprietary Hub",
      },
      targetNames: {
        "eco-google-home": "Google Home",
        "eco-apple-home": "Apple Home",
      },
      originatingPathsByProduct: {
        "prod-cam": [
          { nodeIds: ["prod-cam"], dependencyIds: [], hopDepth: 0, assertionIds: [] },
        ],
      },
      asOf,
    });
  }

  it("returns ready & compatible when all prerequisites and mandatory integrations are satisfied", () => {
    const setup = normalizeCustomSetup({
      ownedProducts: [{ productId: "prod-proprietary-hub", quantity: 1 }],
      capabilities: { wifiBands: ["2.4 GHz"] },
    });
    const res = runEval({ setup });
    expect(res.compatibility.status).toBe("compatible");
    expect(res.readiness.status).toBe("ready");
    expect(res.readiness.actions).toHaveLength(0);
  });

  it("returns not_ready (with remediation pointing to existing TCO costId) while keeping compatibility=compatible when hub is explicitly absent", () => {
    const setup = normalizeCustomSetup({
      inventoryComplete: true,
      ownedProducts: [],
      capabilities: { wifiBands: ["2.4 GHz"] },
    });
    const res = runEval({ setup });
    expect(res.compatibility.status).toBe("compatible");
    expect(res.readiness.status).toBe("not_ready");
    expect(res.readiness.actions[0]).toMatchObject({
      kind: "acquire_hardware",
      priority: "blocking",
      targetId: "prod-proprietary-hub",
      relatedCostId: "dep:Product:prod-proprietary-hub",
    });
  });

  it("returns unknown readiness when inventory is incomplete and hub ownership is unconfirmed", () => {
    const setup = normalizeCustomSetup({
      inventoryComplete: false,
      ownedProducts: [],
      capabilities: { wifiBands: ["2.4 GHz"] },
    });
    const res = runEval({ setup });
    expect(res.compatibility.status).toBe("compatible");
    expect(res.readiness.status).toBe("unknown");
  });

  it("distinguishes mandatory vs optional unknown integration and blocks ready on incomplete coverage/truncated traversal", () => {
    const setup = normalizeCustomSetup({
      ownedProducts: [{ productId: "prod-proprietary-hub", quantity: 1 }],
      capabilities: { wifiBands: ["2.4 GHz"] },
    });

    // Unknown optional integration does NOT block readiness
    const optUnknown = runEval({
      setup,
      integrations: [
        integGoogle,
        {
          targetId: "eco-apple-home",
          targetKind: "Ecosystem",
          featureScope: "live_view",
          mandatory: false,
        },
      ],
    });
    expect(optUnknown.readiness.status).toBe("ready");
    expect(optUnknown.compatibility.status).toBe("compatible");

    // Unknown mandatory integration -> unknown readiness & unknown compatibility
    const mandUnknown = runEval({
      setup,
      integrations: [
        {
          targetId: "eco-apple-home",
          targetKind: "Ecosystem",
          featureScope: "live_view",
          mandatory: true,
        },
      ],
    });
    expect(mandUnknown.readiness.status).toBe("unknown");
    expect(mandUnknown.compatibility.status).toBe("unknown");

    // Partial coverage or truncated traversal prevents positive ready
    const partialCov = runEval({ setup, catalogCoverage: "partial" });
    expect(partialCov.readiness.status).toBe("unknown");
    expect(partialCov.compatibility.status).toBe("unknown");

    const truncated = runEval({
      setup,
      resolverIssues: [
        createIssue({
          code: "MAX_DEPTH_TRUNCATED",
          severity: "error",
          message: "Truncated",
        }),
      ],
    });
    expect(truncated.readiness.status).toBe("unknown");
    expect(truncated.compatibility.status).toBe("unknown");
  });
});
