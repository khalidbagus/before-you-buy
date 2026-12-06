import { describe, expect, it } from "vitest";
import {
  decodeMandatoryDependencies,
  decodeRenderedGraph,
  decodeWasmDependencyPaths,
  parseWireEnvelope,
} from "../../experiments/relate-wasm/src/decoder.js";

describe("M8-W0 WASM Protocol & Decoder", () => {
  it("parses wire envelope and preserves integer minor units", () => {
    const raw = JSON.stringify({
      columns: ["amountMinor", "ok"],
      rows: [{ amountMinor: 7900, ok: true }],
      stats: { nodes_created: 0 },
      error: null,
    });
    const env = parseWireEnvelope(raw);
    expect(env.error).toBeNull();
    expect(env.rows[0].amountMinor).toBe(7900);
    expect(Number.isSafeInteger(env.rows[0].amountMinor)).toBe(true);
  });

  it("decodes mandatory dependencies with hopDepth and chain steps", () => {
    const env = parseWireEnvelope(
      JSON.stringify({
        columns: ["target", "hopDepth", "rels"],
        rows: [
          {
            target: {
              labels: ["Product"],
              properties: { productId: "prod-matter-bridge", name: "Matter Bridge" },
            },
            hopDepth: 1,
            rels: [
              {
                type: "REQUIRES",
                properties: {
                  dependencyId: "dep-mco-matter-bridge",
                  assertionId: "assert-dep-mco-matter-bridge",
                  mandatory: true,
                  conditionCode: "always",
                  quantity: 1,
                  costSharingPolicy: "shared_across_consumers",
                  verificationStatus: "illustrative",
                  region: "US",
                },
              },
            ],
          },
          {
            target: {
              labels: ["Product"],
              properties: { productId: "prod-power-adapter", name: "Power Adapter" },
            },
            hopDepth: 2,
            rels: [
              {
                type: "REQUIRES",
                properties: {
                  dependencyId: "dep-mco-matter-bridge",
                  assertionId: "assert-dep-mco-matter-bridge",
                  mandatory: true,
                  conditionCode: "always",
                  quantity: 1,
                  costSharingPolicy: "shared_across_consumers",
                  verificationStatus: "illustrative",
                  region: "US",
                },
              },
              {
                type: "REQUIRES",
                properties: {
                  dependencyId: "dep-mb-power-adapter",
                  assertionId: "assert-dep-mb-power-adapter",
                  mandatory: true,
                  conditionCode: "always",
                  quantity: 1,
                  costSharingPolicy: "shared_across_consumers",
                  verificationStatus: "illustrative",
                  region: "US",
                },
              },
            ],
          },
        ],
        error: null,
      })
    );

    const decoded = decodeMandatoryDependencies(env);
    expect(decoded).toHaveLength(2);
    expect(decoded[0]).toMatchObject({
      targetKind: "Product",
      targetId: "prod-matter-bridge",
      hopDepth: 1,
    });
    expect(decoded[1]).toMatchObject({
      targetKind: "Product",
      targetId: "prod-power-adapter",
      hopDepth: 2,
    });
    expect(decoded[1].chain).toHaveLength(2);
  });

  it("decodes path values and rendered graph DTO without dangling edges", () => {
    const pathEnv = parseWireEnvelope(
      JSON.stringify({
        columns: ["p"],
        rows: [
          {
            p: [
              { labels: ["Product"], properties: { productId: "prod-mattercam-outdoor", name: "MatterCam Outdoor" } },
              {
                type: "REQUIRES",
                properties: {
                  dependencyId: "dep-mco-matter-bridge",
                  assertionId: "assert-dep-mco-matter-bridge",
                  mandatory: true,
                  conditionCode: "always",
                  quantity: 1,
                  costSharingPolicy: "shared_across_consumers",
                  verificationStatus: "illustrative",
                  region: "US",
                },
              },
              { labels: ["Product"], properties: { productId: "prod-matter-bridge", name: "Matter Bridge" } },
            ],
          },
        ],
        error: null,
      })
    );

    const paths = decodeWasmDependencyPaths(pathEnv);
    expect(paths).toHaveLength(1);
    expect(paths[0].hopDepth).toBe(1);
    expect(paths[0].edges[0].sourceProductId).toBe("prod-mattercam-outdoor");
    expect(paths[0].edges[0].targetId).toBe("prod-matter-bridge");

    const graph = decodeRenderedGraph([
      {
        graph: {
          nodes: [
            { elementId: "n1", labels: ["Product"], properties: { productId: "prod-mattercam-outdoor" } },
            { elementId: "n2", labels: ["Product"], properties: { productId: "prod-matter-bridge" } },
          ],
          relationships: [
            { elementId: "r1", type: "REQUIRES", startElementId: "n1", endElementId: "n2", properties: {} },
            { elementId: "r_dangling", type: "REQUIRES", startElementId: "n1", endElementId: "n_missing", properties: {} },
          ],
        },
      },
    ]);
    expect(graph.nodes).toHaveLength(2);
    expect(graph.relationships).toHaveLength(1);
    expect(graph.relationships[0].elementId).toBe("r1");
  });
});
