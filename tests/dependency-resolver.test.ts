import { describe, expect, it } from "vitest";
import { resolveDependencies } from "../src/domain/ownership/dependency-resolver.js";
import type {
  CostSharingPolicy,
  DependencyAssertionRecord,
  DependencyTargetKind,
  RawDependencyPath,
  VerificationStatus,
} from "../src/graph/types/graph.js";

function makeAssertion(params: {
  assertionId: string;
  dependencyId: string;
  sourceProductId: string;
  targetKind: DependencyTargetKind;
  targetId: string;
  targetName: string;
  mandatory?: boolean;
  dependencyType?: "required" | "optional";
  conditionCode?: string;
  quantity?: number;
  costSharingPolicy?: CostSharingPolicy;
  verificationStatus?: VerificationStatus;
}): DependencyAssertionRecord {
  const mandatory = params.mandatory ?? true;
  return {
    sourceProductId: params.sourceProductId,
    targetKind: params.targetKind,
    targetId: params.targetId,
    targetName: params.targetName,
    assertion: {
      assertionId: params.assertionId,
      dependencyId: params.dependencyId,
      dependencyType: params.dependencyType ?? (mandatory ? "required" : "optional"),
      verificationStatus: params.verificationStatus ?? "illustrative",
      mandatory,
      conditionCode: params.conditionCode ?? "always",
      quantity: params.quantity ?? 1,
      costSharingPolicy: params.costSharingPolicy ?? "shared",
      scope: "base",
      region: "US",
      validFrom: "2026-12-05T00:00:00Z",
      validUntil: null,
      recordedAt: "2026-12-05T00:00:00Z",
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
        retrievedAt: "2026-12-05T00:00:00Z",
        contentHash: null,
        dataClassification: "illustrative",
      },
    ],
  };
}

describe("Dependency Resolver (§19 E)", () => {
  it("evaluates conditions before deduplication: prunes inactive branch while keeping active alternate path", () => {
    const rawPaths: RawDependencyPath[] = [
      // Path 1: cam -> outdoor-kit (OUTDOOR_INSTALLATION) -> cable
      {
        hopDepth: 1,
        hasCycle: false,
        nodes: [
          { kind: "Product", id: "cam", name: "Cam", properties: {} },
          { kind: "Product", id: "outdoor-kit", name: "Outdoor Kit", properties: {} },
        ],
        edges: [
          {
            dependencyId: "dep-outdoor",
            assertionId: "da-outdoor",
            mandatory: true,
            conditionCode: "OUTDOOR_INSTALLATION",
            quantity: 1,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "cam",
            targetKind: "Product",
            targetId: "outdoor-kit",
          },
        ],
      },
      {
        hopDepth: 2,
        hasCycle: false,
        nodes: [
          { kind: "Product", id: "cam", name: "Cam", properties: {} },
          { kind: "Product", id: "outdoor-kit", name: "Outdoor Kit", properties: {} },
          { kind: "Product", id: "power-cable", name: "Power Cable", properties: {} },
        ],
        edges: [
          {
            dependencyId: "dep-outdoor",
            assertionId: "da-outdoor",
            mandatory: true,
            conditionCode: "OUTDOOR_INSTALLATION",
            quantity: 1,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "cam",
            targetKind: "Product",
            targetId: "outdoor-kit",
          },
          {
            dependencyId: "dep-kit-cable",
            assertionId: "da-kit-cable",
            mandatory: true,
            conditionCode: "always",
            quantity: 1,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "outdoor-kit",
            targetKind: "Product",
            targetId: "power-cable",
          },
        ],
      },
      // Path 2: cam -> indoor-adapter -> power-cable (active alternate path!)
      {
        hopDepth: 2,
        hasCycle: false,
        nodes: [
          { kind: "Product", id: "cam", name: "Cam", properties: {} },
          { kind: "Product", id: "indoor-hub", name: "Indoor Hub", properties: {} },
          { kind: "Product", id: "power-cable", name: "Power Cable", properties: {} },
        ],
        edges: [
          {
            dependencyId: "dep-indoor",
            assertionId: "da-indoor",
            mandatory: true,
            conditionCode: "always",
            quantity: 1,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "cam",
            targetKind: "Product",
            targetId: "indoor-hub",
          },
          {
            dependencyId: "dep-hub-cable",
            assertionId: "da-hub-cable",
            mandatory: true,
            conditionCode: "always",
            quantity: 1,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "indoor-hub",
            targetKind: "Product",
            targetId: "power-cable",
          },
        ],
      },
    ];

    const assertions: DependencyAssertionRecord[] = [
      makeAssertion({
        assertionId: "da-outdoor",
        dependencyId: "dep-outdoor",
        sourceProductId: "cam",
        targetKind: "Product",
        targetId: "outdoor-kit",
        targetName: "Outdoor Kit",
        conditionCode: "OUTDOOR_INSTALLATION",
      }),
      makeAssertion({
        assertionId: "da-kit-cable",
        dependencyId: "dep-kit-cable",
        sourceProductId: "outdoor-kit",
        targetKind: "Product",
        targetId: "power-cable",
        targetName: "Power Cable",
      }),
      makeAssertion({
        assertionId: "da-indoor",
        dependencyId: "dep-indoor",
        sourceProductId: "cam",
        targetKind: "Product",
        targetId: "indoor-hub",
        targetName: "Indoor Hub",
      }),
      makeAssertion({
        assertionId: "da-hub-cable",
        dependencyId: "dep-hub-cable",
        sourceProductId: "indoor-hub",
        targetKind: "Product",
        targetId: "power-cable",
        targetName: "Power Cable",
      }),
    ];

    const indoorRes = resolveDependencies({
      rootProductId: "cam",
      rawPaths,
      assertions,
      conditionContext: { installationEnvironment: "indoor" },
    });

    expect(indoorRes.issues).toHaveLength(0);
    expect(indoorRes.resolvedDependencies.map((d) => d.targetId)).toEqual([
      "power-cable",
    ]);

    const outdoorRes = resolveDependencies({
      rootProductId: "cam",
      rawPaths,
      assertions,
      conditionContext: { installationEnvironment: "outdoor" },
    });
    expect(outdoorRes.resolvedDependencies.map((d) => d.targetId)).toEqual([
      "outdoor-kit",
      "power-cable",
    ]);
  });

  it("handles shared vs per_parent vs unknown sharing policies and partial ownership", () => {
    const rawPaths: RawDependencyPath[] = [
      {
        hopDepth: 1,
        hasCycle: false,
        nodes: [
          { kind: "Product", id: "cam", name: "Cam", properties: {} },
          { kind: "Product", id: "hub-a", name: "Hub A", properties: {} },
        ],
        edges: [
          {
            dependencyId: "dep-huba",
            assertionId: "da-huba",
            mandatory: true,
            conditionCode: "always",
            quantity: 1,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "cam",
            targetKind: "Product",
            targetId: "hub-a",
          },
        ],
      },
      {
        hopDepth: 2,
        hasCycle: false,
        nodes: [
          { kind: "Product", id: "cam", name: "Cam", properties: {} },
          { kind: "Product", id: "hub-a", name: "Hub A", properties: {} },
          { kind: "Product", id: "psu", name: "PSU", properties: {} },
        ],
        edges: [
          {
            dependencyId: "dep-huba",
            assertionId: "da-huba",
            mandatory: true,
            conditionCode: "always",
            quantity: 1,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "cam",
            targetKind: "Product",
            targetId: "hub-a",
          },
          {
            dependencyId: "dep-huba-psu",
            assertionId: "da-huba-psu",
            mandatory: true,
            conditionCode: "always",
            quantity: 1,
            costSharingPolicy: "per_parent",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "hub-a",
            targetKind: "Product",
            targetId: "psu",
          },
        ],
      },
      {
        hopDepth: 2,
        hasCycle: false,
        nodes: [
          { kind: "Product", id: "cam", name: "Cam", properties: {} },
          { kind: "Product", id: "hub-b", name: "Hub B", properties: {} },
          { kind: "Product", id: "psu", name: "PSU", properties: {} },
        ],
        edges: [
          {
            dependencyId: "dep-hubb",
            assertionId: "da-hubb",
            mandatory: true,
            conditionCode: "always",
            quantity: 2,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "cam",
            targetKind: "Product",
            targetId: "hub-b",
          },
          {
            dependencyId: "dep-hubb-psu",
            assertionId: "da-hubb-psu",
            mandatory: true,
            conditionCode: "always",
            quantity: 1,
            costSharingPolicy: "per_parent",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "hub-b",
            targetKind: "Product",
            targetId: "psu",
          },
        ],
      },
    ];

    const assertions = [
      makeAssertion({
        assertionId: "da-huba",
        dependencyId: "dep-huba",
        sourceProductId: "cam",
        targetKind: "Product",
        targetId: "hub-a",
        targetName: "Hub A",
      }),
      makeAssertion({
        assertionId: "da-huba-psu",
        dependencyId: "dep-huba-psu",
        sourceProductId: "hub-a",
        targetKind: "Product",
        targetId: "psu",
        targetName: "PSU",
        costSharingPolicy: "per_parent",
      }),
      makeAssertion({
        assertionId: "da-hubb",
        dependencyId: "dep-hubb",
        sourceProductId: "cam",
        targetKind: "Product",
        targetId: "hub-b",
        targetName: "Hub B",
        quantity: 2,
      }),
      makeAssertion({
        assertionId: "da-hubb-psu",
        dependencyId: "dep-hubb-psu",
        sourceProductId: "hub-b",
        targetKind: "Product",
        targetId: "psu",
        targetName: "PSU",
        costSharingPolicy: "per_parent",
      }),
    ];

    const res = resolveDependencies({
      rootProductId: "cam",
      rawPaths,
      assertions,
      ownedProducts: [{ productId: "psu", quantity: 1 }],
    });

    const psu = res.resolvedDependencies.find((d) => d.targetId === "psu");
    // 1 (from hub-a) + 2 (from hub-b qty=2) = 3 baseline, 1 owned -> 2 incremental!
    expect(psu?.baselineQuantity).toBe(3);
    expect(psu?.alreadyOwnedQuantity).toBe(1);
    expect(psu?.incrementalQuantity).toBe(2);

    // Also verify shared policy takes max(effectiveQuantity) across two active paths
    const sharedPaths: RawDependencyPath[] = [
      {
        hopDepth: 1,
        hasCycle: false,
        nodes: [
          { kind: "Product", id: "cam", name: "Cam", properties: {} },
          { kind: "Product", id: "shared-hub", name: "Shared Hub", properties: {} },
        ],
        edges: [
          {
            dependencyId: "dep-sh-1",
            assertionId: "da-sh-1",
            mandatory: true,
            conditionCode: "always",
            quantity: 1,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "cam",
            targetKind: "Product",
            targetId: "shared-hub",
          },
        ],
      },
      {
        hopDepth: 2,
        hasCycle: false,
        nodes: [
          { kind: "Product", id: "cam", name: "Cam", properties: {} },
          { kind: "Product", id: "relay", name: "Relay", properties: {} },
          { kind: "Product", id: "shared-hub", name: "Shared Hub", properties: {} },
        ],
        edges: [
          {
            dependencyId: "dep-rel",
            assertionId: "da-rel",
            mandatory: true,
            conditionCode: "always",
            quantity: 1,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "cam",
            targetKind: "Product",
            targetId: "relay",
          },
          {
            dependencyId: "dep-sh-2",
            assertionId: "da-sh-2",
            mandatory: true,
            conditionCode: "always",
            quantity: 2,
            costSharingPolicy: "shared",
            verificationStatus: "illustrative",
            region: "US",
            sourceProductId: "relay",
            targetKind: "Product",
            targetId: "shared-hub",
          },
        ],
      },
    ];
    const sharedRes = resolveDependencies({
      rootProductId: "cam",
      rawPaths: sharedPaths,
      assertions: [
        makeAssertion({
          assertionId: "da-sh-1",
          dependencyId: "dep-sh-1",
          sourceProductId: "cam",
          targetKind: "Product",
          targetId: "shared-hub",
          targetName: "Shared Hub",
          quantity: 1,
          costSharingPolicy: "shared",
        }),
        makeAssertion({
          assertionId: "da-rel",
          dependencyId: "dep-rel",
          sourceProductId: "cam",
          targetKind: "Product",
          targetId: "relay",
          targetName: "Relay",
          quantity: 1,
          costSharingPolicy: "shared",
        }),
        makeAssertion({
          assertionId: "da-sh-2",
          dependencyId: "dep-sh-2",
          sourceProductId: "relay",
          targetKind: "Product",
          targetId: "shared-hub",
          targetName: "Shared Hub",
          quantity: 2,
          costSharingPolicy: "shared",
        }),
      ],
    });
    const sharedHub = sharedRes.resolvedDependencies.find(
      (d) => d.targetId === "shared-hub"
    );
    expect(sharedHub?.baselineQuantity).toBe(2); // max(1, 2), NOT sum 3!
  });

  it("detects cycles, max-depth truncation, unknown conditions, unknown sharing, missing and conflicting assertions", () => {
    const res = resolveDependencies({
      rootProductId: "cam",
      maxDepth: 2,
      rawPaths: [
        // Cycle
        {
          hopDepth: 2,
          hasCycle: true,
          nodes: [
            { kind: "Product", id: "cam", name: "Cam", properties: {} },
            { kind: "Product", id: "hub", name: "Hub", properties: {} },
            { kind: "Product", id: "cam", name: "Cam", properties: {} },
          ],
          edges: [],
        },
        // Truncated beyond maxDepth=2
        {
          hopDepth: 3,
          hasCycle: false,
          nodes: [
            { kind: "Product", id: "cam", name: "Cam", properties: {} },
            { kind: "Product", id: "n1", name: "N1", properties: {} },
            { kind: "Product", id: "n2", name: "N2", properties: {} },
            { kind: "Product", id: "n3", name: "N3", properties: {} },
          ],
          edges: [
            {
              dependencyId: "d1",
              assertionId: "a1",
              mandatory: true,
              conditionCode: "always",
              quantity: 1,
              costSharingPolicy: "shared",
              verificationStatus: "illustrative",
              region: "US",
              sourceProductId: "cam",
              targetKind: "Product",
              targetId: "n1",
            },
            {
              dependencyId: "d2",
              assertionId: "a2",
              mandatory: true,
              conditionCode: "always",
              quantity: 1,
              costSharingPolicy: "shared",
              verificationStatus: "illustrative",
              region: "US",
              sourceProductId: "n1",
              targetKind: "Product",
              targetId: "n2",
            },
            {
              dependencyId: "d3",
              assertionId: "a3",
              mandatory: true,
              conditionCode: "always",
              quantity: 1,
              costSharingPolicy: "shared",
              verificationStatus: "illustrative",
              region: "US",
              sourceProductId: "n2",
              targetKind: "Product",
              targetId: "n3",
            },
          ],
        },
        // Unknown condition
        {
          hopDepth: 1,
          hasCycle: false,
          nodes: [
            { kind: "Product", id: "cam", name: "Cam", properties: {} },
            { kind: "Product", id: "u1", name: "U1", properties: {} },
          ],
          edges: [
            {
              dependencyId: "du",
              assertionId: "au",
              mandatory: true,
              conditionCode: "MYSTERY_FLAG",
              quantity: 1,
              costSharingPolicy: "shared",
              verificationStatus: "illustrative",
              region: "US",
              sourceProductId: "cam",
              targetKind: "Product",
              targetId: "u1",
            },
          ],
        },
        // Missing assertion
        {
          hopDepth: 1,
          hasCycle: false,
          nodes: [
            { kind: "Product", id: "cam", name: "Cam", properties: {} },
            { kind: "Product", id: "m1", name: "M1", properties: {} },
          ],
          edges: [
            {
              dependencyId: "dm",
              assertionId: "am-missing",
              mandatory: true,
              conditionCode: "always",
              quantity: 1,
              costSharingPolicy: "shared",
              verificationStatus: "illustrative",
              region: "US",
              sourceProductId: "cam",
              targetKind: "Product",
              targetId: "m1",
            },
          ],
        },
        // Conflicting assertions
        {
          hopDepth: 1,
          hasCycle: false,
          nodes: [
            { kind: "Product", id: "cam", name: "Cam", properties: {} },
            { kind: "Product", id: "c1", name: "C1", properties: {} },
          ],
          edges: [
            {
              dependencyId: "dc",
              assertionId: "ac-req",
              mandatory: true,
              conditionCode: "always",
              quantity: 1,
              costSharingPolicy: "shared",
              verificationStatus: "illustrative",
              region: "US",
              sourceProductId: "cam",
              targetKind: "Product",
              targetId: "c1",
            },
          ],
        },
        // Unknown sharing policy
        {
          hopDepth: 1,
          hasCycle: false,
          nodes: [
            { kind: "Product", id: "cam", name: "Cam", properties: {} },
            { kind: "Product", id: "s1", name: "S1", properties: {} },
          ],
          edges: [
            {
              dependencyId: "ds",
              assertionId: "as1",
              mandatory: true,
              conditionCode: "always",
              quantity: 1,
              costSharingPolicy: "unknown",
              verificationStatus: "illustrative",
              region: "US",
              sourceProductId: "cam",
              targetKind: "Product",
              targetId: "s1",
            },
          ],
        },
      ],
      assertions: [
        makeAssertion({
          assertionId: "a1",
          dependencyId: "d1",
          sourceProductId: "cam",
          targetKind: "Product",
          targetId: "n1",
          targetName: "N1",
        }),
        makeAssertion({
          assertionId: "a2",
          dependencyId: "d2",
          sourceProductId: "n1",
          targetKind: "Product",
          targetId: "n2",
          targetName: "N2",
        }),
        makeAssertion({
          assertionId: "ac-req",
          dependencyId: "dc",
          sourceProductId: "cam",
          targetKind: "Product",
          targetId: "c1",
          targetName: "C1",
          mandatory: true,
          dependencyType: "required",
        }),
        makeAssertion({
          assertionId: "ac-opt",
          dependencyId: "dc-alt",
          sourceProductId: "cam",
          targetKind: "Product",
          targetId: "c1",
          targetName: "C1",
          mandatory: false,
          dependencyType: "optional",
        }),
        makeAssertion({
          assertionId: "as1",
          dependencyId: "ds",
          sourceProductId: "cam",
          targetKind: "Product",
          targetId: "s1",
          targetName: "S1",
          costSharingPolicy: "unknown",
        }),
      ],
    });

    const codes = new Set(res.issues.map((i) => i.code));
    expect(codes).toContain("CYCLE_DETECTED");
    expect(codes).toContain("MAX_DEPTH_TRUNCATED");
    expect(codes).toContain("UNKNOWN_CONDITION");
    expect(codes).toContain("MISSING_DEPENDENCY_ASSERTION");
    expect(codes).toContain("CONFLICTING_DEPENDENCY_ASSERTIONS");
    expect(codes).toContain("UNKNOWN_SHARING_POLICY");
  });
});
