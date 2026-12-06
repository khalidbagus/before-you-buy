import { describe, expect, it } from "vitest";
import { RelateDatabaseHandle } from "../../src/graph/database.js";
import {
  assertSafeMonetaryMinor,
  GraphQueryError,
  type GraphNodeValue,
  type GraphPathValue,
  type GraphRelationshipValue,
} from "../../src/graph/executor.js";
import {
  normalizeWasmQueryResult,
  parseWasmWireEnvelope,
} from "../../src/graph/wasm/wasm-wire-adapter.js";

describe("M8-W1 Production WASM Wire Adapter", () => {
  it("normalizes scalars, null, nested lists, and nested maps without misclassifying lists as paths", () => {
    const wire = JSON.stringify({
      columns: ["num", "nil", "arr", "nested", "map"],
      rows: [
        {
          num: 7900,
          nil: null,
          arr: [1, "two", [3, 4]],
          nested: [
            { kind: "node", id: 1, labels: ["Product"], properties: { productId: "p1" } },
            { kind: "node", id: 2, labels: ["Product"], properties: { productId: "p2" } },
          ],
          map: { a: { b: [10, 20] }, ok: true },
        },
      ],
      error: null,
    });

    const res = normalizeWasmQueryResult(wire);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].num).toBe(7900);
    expect(res.rows[0].nil).toBeNull();
    expect(res.rows[0].arr).toEqual([1, "two", [3, 4]]);
    expect(res.rows[0].map).toEqual({ a: { b: [10, 20] }, ok: true });
    // Even-length array of nodes is NOT a path, but nodes inside are still normalized
    const nestedNodes = res.rows[0].nested as GraphNodeValue[];
    expect(nestedNodes[0].elementId).toBe("n:1");
    expect(nestedNodes[1].elementId).toBe("n:2");
  });

  it("avoids node/relationship ID collisions and preserves parallel rels and reverse direction", () => {
    const wire = JSON.stringify({
      columns: ["p", "r1", "r2", "q"],
      rows: [
        {
          // Node id=1 and Rel id=1 intentionally share numeric ID 1
          p: { kind: "node", id: 1, labels: ["Product"], properties: { productId: "p1" } },
          q: { kind: "node", id: 2, labels: ["Product"], properties: { productId: "p2" } },
          r1: {
            kind: "relationship",
            id: 1,
            type: "REQUIRES",
            start_node: 2,
            end_node: 1,
            properties: { dependencyId: "d1" },
          },
          r2: {
            kind: "relationship",
            id: 2,
            type: "REQUIRES",
            start_node: 2,
            end_node: 1,
            properties: { dependencyId: "d2" },
          },
        },
      ],
      error: null,
    });

    const res = normalizeWasmQueryResult(wire);
    const r1 = res.rows[0].r1 as GraphRelationshipValue;
    const r2 = res.rows[0].r2 as GraphRelationshipValue;
    expect(r1.elementId).toBe("r:1");
    expect(r2.elementId).toBe("r:2");
    expect(r1.startElementId).toBe("n:2");
    expect(r1.endElementId).toBe("n:1");

    const graph = res.graph();
    expect(graph.nodes).toHaveLength(2);
    expect(graph.relationships).toHaveLength(2);
  });

  it("normalizes ordered paths and renderResult().graph.rels", () => {
    const wire = JSON.stringify({
      columns: ["p"],
      rows: [
        {
          p: [
            { kind: "node", id: 5, labels: ["Product"], properties: { productId: "a" } },
            {
              kind: "relationship",
              id: 23,
              type: "REQUIRES",
              start_node: 5,
              end_node: 6,
              properties: { dependencyId: "d1" },
            },
            { kind: "node", id: 6, labels: ["Product"], properties: { productId: "b" } },
          ],
        },
      ],
      error: null,
    });

    const renderStub = () =>
      JSON.stringify({
        graph: {
          nodes: [
            { kind: "node", id: 5, labels: ["Product"], properties: { productId: "a" } },
            { kind: "node", id: 6, labels: ["Product"], properties: { productId: "b" } },
          ],
          rels: [
            {
              kind: "relationship",
              id: 23,
              type: "REQUIRES",
              start_node: 5,
              end_node: 6,
              properties: { dependencyId: "d1" },
            },
          ],
        },
      });

    const res = normalizeWasmQueryResult(wire, renderStub);
    const path = res.rows[0].p as GraphPathValue;
    expect(path).toHaveLength(3);
    expect((path[1] as GraphRelationshipValue).startElementId).toBe("n:5");
    expect((path[1] as GraphRelationshipValue).endElementId).toBe("n:6");

    const g = res.graph();
    expect(g.nodes).toHaveLength(2);
    expect(g.relationships).toHaveLength(1);
    expect(g.relationships[0].elementId).toBe("r:23");
  });

  it("throws GraphQueryError on engine errors, malformed envelopes, and unsafe monetary values", () => {
    expect(() =>
      parseWasmWireEnvelope(
        JSON.stringify({ columns: [], rows: [], error: "syntax error" })
      )
    ).toThrowError(GraphQueryError);

    expect(() => parseWasmWireEnvelope("{not valid json")).toThrowError(
      GraphQueryError
    );

    expect(() => assertSafeMonetaryMinor("7900")).toThrowError(GraphQueryError);
    expect(() => assertSafeMonetaryMinor(79.5)).toThrowError(GraphQueryError);
    expect(() => assertSafeMonetaryMinor(-100)).toThrowError(GraphQueryError);
    expect(() => assertSafeMonetaryMinor(Number.MAX_SAFE_INTEGER + 1)).toThrowError(
      GraphQueryError
    );
    expect(assertSafeMonetaryMinor(7900)).toBe(7900);

    const badPriceWire = JSON.stringify({
      columns: ["po"],
      rows: [
        {
          po: {
            kind: "node",
            id: 10,
            labels: ["PriceObservation"],
            properties: { observationId: "obs-bad", amountMinor: "7900" },
          },
        },
      ],
      error: null,
    });
    expect(() => normalizeWasmQueryResult(badPriceWire)).toThrowError(
      GraphQueryError
    );
  });

  it("verifies RelateDatabaseHandle satisfies GraphQueryExecutor", async () => {
    const db = RelateDatabaseHandle.open(":memory:");
    const res = await db.queryAsync("RETURN 7900 AS amountMinor");
    expect(res.rows[0].amountMinor).toBe(7900);
  });
});
