import { describe, expect, it } from "vitest";
import type {
  ProductComparisonResponseDto,
  ProductGraphResponseDto,
} from "../../web/src/api/contracts";
import { formatIsoDate, isSafeHttpUrl } from "../../web/src/lib/format-date";
import { buildComparisonInsight } from "../../web/src/lib/format-insight";
import {
  formatEstimateHeadline,
  formatMinorCurrency,
} from "../../web/src/lib/format-money";
import {
  traceConnectedGraphPath,
  transformGraphToCytoscape,
} from "../../web/src/lib/graph-transform";
import {
  formatConditionCodeLabel,
  formatFeatureScopeLabel,
  formatReasonCodeLabel,
  formatRequirementLabel,
  formatSetupDisplayName,
} from "../../web/src/lib/labels";
import {
  DEFAULT_SCENARIO_STATE,
  validateStoredScenario,
} from "../../web/src/lib/storage";

describe("M5 frontend formatting & graph utilities", () => {
  it("formats minor integer currency accurately including zero and null", () => {
    expect(formatMinorCurrency(0, "USD")).toBe("$0");
    expect(formatMinorCurrency(7900, "USD")).toBe("$79");
    expect(formatMinorCurrency(7999, "USD")).toBe("$79.99");
    expect(formatMinorCurrency(40600, "USD")).toBe("$406");
    expect(formatMinorCurrency(40600, "USD", { alwaysShowCents: true })).toBe(
      "$406.00"
    );
    expect(formatMinorCurrency(null, "USD")).toBe("Cost unavailable");
  });

  it("formats ownership estimate headlines honestly for incomplete and currency_mismatch", () => {
    expect(
      formatEstimateHeadline(
        { status: "complete", totalMinor: 12900, knownSubtotalMinor: 12900 },
        "USD"
      )
    ).toBe("$129");

    expect(
      formatEstimateHeadline(
        { status: "incomplete", totalMinor: null, knownSubtotalMinor: 19900 },
        "USD"
      )
    ).toBe("$199 + unknown costs");

    expect(
      formatEstimateHeadline(
        { status: "incomplete", totalMinor: null, knownSubtotalMinor: 0 },
        "USD"
      )
    ).toBe("Cost unavailable");

    expect(
      formatEstimateHeadline(
        { status: "currency_mismatch", totalMinor: null, knownSubtotalMinor: 0 },
        "EUR"
      )
    ).toBe("Ownership cost unavailable in the selected currency.");
  });

  it("validates HTTP(S) URLs strictly and formats ISO dates cleanly", () => {
    expect(isSafeHttpUrl("https://example.com/spec")).toBe(true);
    expect(isSafeHttpUrl("http://localhost:3000/test")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl(null)).toBe(false);
    expect(formatIsoDate("2026-11-15T12:00:00.000Z")).toContain("2026");
    expect(formatIsoDate(null)).toBe("Not specified");
  });

  it("transforms ProductGraphResponseDto cleanly and drops dangling edges safely", () => {
    const mockGraph: ProductGraphResponseDto = {
      productId: "prod-mattercam-outdoor",
      maxDepth: 5,
      view: "evidence",
      dataClassification: "illustrative",
      nodes: [
        {
          elementId: "el-root",
          labels: ["Product"],
          properties: { productId: "prod-mattercam-outdoor", name: "MatterCam Outdoor" },
        },
        {
          elementId: "el-req",
          labels: ["Requirement"],
          properties: { requirementId: "req-ethernet-port", key: "ethernet_port", value: "1" },
        },
      ],
      relationships: [
        {
          elementId: "rel-valid",
          type: "REQUIRES",
          startElementId: "el-root",
          endElementId: "el-req",
          properties: { mandatory: true },
        },
        {
          elementId: "rel-dangling",
          type: "SUPPORTED_BY",
          startElementId: "el-req",
          endElementId: "el-missing-node",
          properties: {},
        },
      ],
    };

    const result = transformGraphToCytoscape(mockGraph);
    expect(result.nodes).toHaveLength(2);
    expect(result.nodes.find((n) => n.data.id === "el-root")?.data.role).toBe("root");
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0].data.id).toBe("rel-valid");
    expect(result.droppedEdgeCount).toBe(1);
  });

  it("validates stored scenario safely and rejects malformed schemas", () => {
    expect(validateStoredScenario(null)).toBeNull();
    expect(validateStoredScenario({ version: 99 })).toBeNull();

    const valid = validateStoredScenario({
      ...DEFAULT_SCENARIO_STATE,
      selectedProductIds: ["prod-cloudcam-lite", "prod-cloudcam-lite", "prod-localcam-pro"],
      horizonMonths: 60,
      setupMode: "seeded",
      selectedSetupId: "setup-no-hub-home",
    });

    expect(valid).not.toBeNull();
    expect(valid?.selectedProductIds).toEqual([
      "prod-cloudcam-lite",
      "prod-localcam-pro",
    ]);
    expect(valid?.horizonMonths).toBe(60);
    expect(valid?.setupMode).toBe("seeded");
    expect(valid?.selectedSetupId).toBe("setup-no-hub-home");
  });

  it("maps internal codes and requirement expressions to human-readable labels cleanly", () => {
    expect(formatFeatureScopeLabel("voice_and_live_view")).toBe(
      "Voice control and live viewing"
    );
    expect(formatSetupDisplayName("setup-demo-home", "seeded")).toBe(
      "Demo Smart Apartment"
    );
    expect(formatReasonCodeLabel("CAPABILITY_UNKNOWN")).toBe(
      "Your device capability hasn't been confirmed"
    );
    expect(formatConditionCodeLabel("OPTIONAL_OUTDOOR_MOUNT")).toBe(
      "Optional outdoor mounting"
    );
    expect(formatRequirementLabel("ios_version", "gte", "16.0")).toBe(
      "iOS 16.0 or later"
    );
  });

  it("formats consumer insight trade-offs from structured comparison fields without exposing minor units", () => {
    const mockComparison = {
      horizonMonths: 36,
      currency: "USD",
      region: "US",
      setupId: "setup-demo-home",
      setupSource: "seeded",
      asOf: "2026-12-05T12:00:00Z",
      dataClassification: "illustrative",
      analyses: [
        {
          productId: "prod-localcam-pro",
          product: { productId: "prod-localcam-pro", name: "LocalCam Pro" },
          baseline: { status: "complete", totalMinor: 12900, knownSubtotalMinor: 12900, issues: [] },
          incremental: { status: "complete", totalMinor: 12900, knownSubtotalMinor: 12900, issues: [] },
          compatibility: {
            compatibility: { status: "incompatible", scope: "requested" },
            readiness: { status: "unknown", scope: "modeled", actions: [], disclosures: [] },
          },
        },
        {
          productId: "prod-cloudcam-lite",
          product: { productId: "prod-cloudcam-lite", name: "CloudCam Lite" },
          baseline: { status: "complete", totalMinor: 40600, knownSubtotalMinor: 40600, issues: [] },
          incremental: { status: "complete", totalMinor: 36700, knownSubtotalMinor: 36700, issues: [] },
          compatibility: {
            compatibility: { status: "compatible", scope: "requested" },
            readiness: { status: "ready", scope: "modeled", actions: [], disclosures: [] },
          },
        },
      ],
      baselineRanking: {
        ranked: [
          { rank: 1, productId: "prod-localcam-pro", productName: "LocalCam Pro", totalMinor: 12900, deltaFromLowestMinor: 0, tiedWithProductIds: [] },
          { rank: 2, productId: "prod-cloudcam-lite", productName: "CloudCam Lite", totalMinor: 40600, deltaFromLowestMinor: 27700, tiedWithProductIds: [] },
        ],
        excluded: [],
        hasUnresolvedAlternatives: false,
        unconditionalLowestProductId: "prod-localcam-pro",
        summaryMessage: "LocalCam Pro has the lowest complete baseline ownership cost (12900 minor units).",
      },
      incrementalRanking: {
        ranked: [
          { rank: 1, productId: "prod-localcam-pro", productName: "LocalCam Pro", totalMinor: 12900, deltaFromLowestMinor: 0, tiedWithProductIds: [] },
          { rank: 2, productId: "prod-cloudcam-lite", productName: "CloudCam Lite", totalMinor: 36700, deltaFromLowestMinor: 23800, tiedWithProductIds: [] },
        ],
        excluded: [],
        hasUnresolvedAlternatives: false,
        unconditionalLowestProductId: "prod-localcam-pro",
        summaryMessage: "LocalCam Pro has the lowest complete incremental ownership cost (12900 minor units).",
      },
      compatibilitySummary: null,
      compatibleOnlyBaselineRanking: {
        ranked: [{ rank: 1, productId: "prod-cloudcam-lite", productName: "CloudCam Lite", totalMinor: 36700, deltaFromLowestMinor: 0, tiedWithProductIds: [] }],
        excluded: [],
        hasUnresolvedAlternatives: false,
        unconditionalLowestProductId: "prod-cloudcam-lite",
        summaryMessage: "compatible",
      },
      compatibleOnlyIncrementalRanking: {
        ranked: [{ rank: 1, productId: "prod-cloudcam-lite", productName: "CloudCam Lite", totalMinor: 36700, deltaFromLowestMinor: 0, tiedWithProductIds: [] }],
        excluded: [],
        hasUnresolvedAlternatives: false,
        unconditionalLowestProductId: "prod-cloudcam-lite",
        summaryMessage: "compatible",
      },
    } as unknown as ProductComparisonResponseDto;

    const insight = buildComparisonInsight(mockComparison, "incremental");
    expect(insight.headline).not.toContain("minor units");
    expect(insight.headline).toContain("$129");
    expect(insight.tradeoffDetail).toContain("$238");
    expect(insight.tradeoffDetail).toContain("incompatible");
  });

  it("traces actual shortest connected path over Relate relationships without inventing shortcuts", () => {
    const graph: ProductGraphResponseDto = {
      productId: "prod-mattercam-outdoor",
      maxDepth: 5,
      view: "evidence",
      dataClassification: "illustrative",
      nodes: [
        { elementId: "n-root", labels: ["Product"], properties: { productId: "prod-mattercam-outdoor", name: "MatterCam Outdoor" } },
        { elementId: "n-bridge", labels: ["Product"], properties: { productId: "prod-matter-bridge", name: "Matter Bridge" } },
        { elementId: "n-ra", labels: ["RequirementAssertion"], properties: { assertionId: "ra-mb-ethernet" } },
        { elementId: "n-req", labels: ["Requirement"], properties: { requirementId: "req-ethernet-port", key: "ethernet_port", value: "1" } },
        { elementId: "n-src", labels: ["Source"], properties: { sourceId: "src-demo-catalog-v1", title: "Catalog Source" } },
        { elementId: "n-extra", labels: ["Product"], properties: { productId: "prod-power-adapter", name: "Power Adapter" } },
      ],
      relationships: [
        { elementId: "e-1", type: "REQUIRES", startElementId: "n-root", endElementId: "n-bridge", properties: {} },
        { elementId: "e-2", type: "HAS_REQUIREMENT_ASSERTION", startElementId: "n-bridge", endElementId: "n-ra", properties: {} },
        { elementId: "e-3", type: "ABOUT_TARGET", startElementId: "n-ra", endElementId: "n-req", properties: {} },
        { elementId: "e-4", type: "SUPPORTED_BY", startElementId: "n-ra", endElementId: "n-src", properties: {} },
        { elementId: "e-5", type: "REQUIRES", startElementId: "n-bridge", endElementId: "n-extra", properties: {} },
      ],
    };

    const traced = traceConnectedGraphPath(graph, "n-req");
    expect(traced).not.toBeNull();
    expect([...(traced?.nodeIds ?? [])].sort()).toEqual([
      "n-bridge",
      "n-ra",
      "n-req",
      "n-root",
      "n-src",
    ]);
    expect([...(traced?.edgeIds ?? [])].sort()).toEqual(["e-1", "e-2", "e-3", "e-4"]);
  });
});
