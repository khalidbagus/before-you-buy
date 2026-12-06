import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { Database, RelateError } from "@relate/relate";
import { DEMO_DEPENDENCIES, DEMO_PRODUCTS } from "../src/poc/config.js";

function runTsScript(args: string[]) {
  return spawnSync(process.execPath, ["--import", "tsx", ...args], {
    encoding: "utf8",
  });
}

function seedMemoryGraph(db: Database): void {
  const conn = db.connect();
  conn.query(
    "CREATE CONSTRAINT product_canonical_id_unique IF NOT EXISTS FOR (p:Product) REQUIRE p.canonicalId IS UNIQUE"
  );
  for (const product of DEMO_PRODUCTS) {
    conn.query(
      `CREATE (:Product {
        canonicalId: $canonicalId,
        name: $name,
        category: $category,
        demoData: $demoData,
        dataLabel: $dataLabel
      })`,
      {
        canonicalId: product.canonicalId,
        name: product.name,
        category: product.category,
        demoData: product.demoData,
        dataLabel: product.dataLabel,
      }
    );
  }
  for (const dep of DEMO_DEPENDENCIES) {
    conn.query(
      `MATCH (src:Product {canonicalId: $fromId}), (dst:Product {canonicalId: $toId})
       CREATE (src)-[:REQUIRES {
         dependencyId: $dependencyId,
         mandatory: $mandatory,
         conditionCode: $conditionCode,
         demoData: $demoData
       }]->(dst)`,
      {
        fromId: dep.fromId,
        toId: dep.toId,
        dependencyId: dep.dependencyId,
        mandatory: dep.mandatory,
        conditionCode: dep.conditionCode,
        demoData: dep.demoData,
      }
    );
  }
}

describe("Relate M1 Proof of Concept", () => {
  const tempDirs: string[] = [];

  afterAll(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces uniqueness constraint on :Product(canonicalId)", () => {
    const db = Database.open(":memory:");
    seedMemoryGraph(db);
    const conn = db.connect();

    const constraints = conn.query("SHOW CONSTRAINTS");
    expect(constraints.rows.length).toBeGreaterThanOrEqual(1);
    expect(constraints.rows[0]?.name).toBe("product_canonical_id_unique");

    let caught: unknown = null;
    try {
      conn.query(
        `CREATE (:Product {
          canonicalId: $canonicalId,
          name: 'Duplicate Camera',
          category: 'smart_camera',
          demoData: true
        })`,
        { canonicalId: "demo-cloudcam-lite" }
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(RelateError);
    expect((caught as RelateError).code).toBe(
      "Neo.ClientError.Schema.ConstraintValidationFailed"
    );
  });

  it("performs bounded multi-hop traversal and excludes optional dependencies", () => {
    const db = Database.open(":memory:");
    seedMemoryGraph(db);
    const conn = db.connect();

    const mandatory = conn.query(
      `MATCH p = (root:Product {canonicalId: $rootId})-[:REQUIRES*1..5]->(dep:Product)
       WHERE ALL(rel IN relationships(p) WHERE rel.mandatory = true)
       RETURN dep.canonicalId AS canonicalId, dep.name AS name, length(p) AS hopDepth
       ORDER BY hopDepth ASC`,
      { rootId: "demo-cloudcam-lite" }
    );

    expect(mandatory.rows).toEqual([
      {
        canonicalId: "demo-proprietary-hub",
        name: "Proprietary Hub",
        hopDepth: 1,
      },
      {
        canonicalId: "demo-power-adapter",
        name: "Power Adapter",
        hopDepth: 2,
      },
    ]);

    const unfiltered = conn.query(
      `MATCH p = (root:Product {canonicalId: $rootId})-[:REQUIRES*1..5]->(dep:Product)
       RETURN dep.canonicalId AS canonicalId
       ORDER BY canonicalId ASC`,
      { rootId: "demo-cloudcam-lite" }
    );

    expect(unfiltered.rows.map((r) => r.canonicalId)).toEqual([
      "demo-power-adapter",
      "demo-proprietary-hub",
      "demo-wall-mount",
    ]);
  });

  it("supports queryAsync() for non-blocking Cypher execution", async () => {
    const db = Database.open(":memory:");
    seedMemoryGraph(db);
    const conn = db.connect();

    const res = await conn.queryAsync(
      `MATCH (p:Product {canonicalId: $id}) RETURN p.name AS name`,
      { id: "demo-power-adapter" }
    );
    expect(res.single().name).toBe("Power Adapter");
  });

  it("persists nodes, relationships, constraints, and multi-hop traversal across separate processes", () => {
    const testDbDir = path.resolve(process.cwd(), "data/test-persistence-db");
    tempDirs.push(testDbDir);
    fs.rmSync(testDbDir, { recursive: true, force: true });

    const seedRun = runTsScript(["src/poc/seed.ts", testDbDir]);
    expect(seedRun.status).toBe(0);
    const seedJson = JSON.parse(seedRun.stdout) as {
      step: string;
      status: string;
      pid: number;
      seededProducts: number;
      seededDependencies: number;
    };
    expect(seedJson.step).toBe("seed");
    expect(seedJson.status).toBe("ok");
    expect(seedJson.seededProducts).toBe(4);
    expect(seedJson.seededDependencies).toBe(3);

    const verifyRun = runTsScript(["src/poc/verify.ts", testDbDir]);
    expect(verifyRun.status).toBe(0);
    const verifyJson = JSON.parse(verifyRun.stdout) as {
      step: string;
      status: string;
      pid: number;
      mandatoryTraversal: Array<{ canonicalId: string; hopDepth: number }>;
      unfilteredTraversalCount: number;
      constraintEnforced: boolean;
    };
    expect(verifyJson.step).toBe("verify");
    expect(verifyJson.status).toBe("ok");
    expect(verifyJson.pid).not.toBe(seedJson.pid);
    expect(verifyJson.mandatoryTraversal).toHaveLength(2);
    expect(verifyJson.unfilteredTraversalCount).toBe(3);
    expect(verifyJson.constraintEnforced).toBe(true);
  });

  it("enforces single-writer lock while allowing concurrent readOnly directory readers", () => {
    const lockDbDir = path.resolve(process.cwd(), "data/test-locking-db");
    tempDirs.push(lockDbDir);
    fs.rmSync(lockDbDir, { recursive: true, force: true });

    const seedRun = runTsScript(["src/poc/seed.ts", lockDbDir]);
    expect(seedRun.status).toBe(0);

    // Run lock + readOnly verification inside an isolated child process so all
    // native directory locks are released on child exit before temp cleanup.
    const probeScript = `
      import { Database, RelateError } from "@relate/relate";
      const dbPath = process.argv[1];
      const writer = Database.open(dbPath);
      let secondWriterError = null;
      try {
        Database.open(dbPath);
      } catch (err) {
        secondWriterError = {
          isRelateError: err instanceof RelateError,
          code: err?.code ?? null,
          message: err?.message ?? String(err),
        };
      }
      const reader = Database.open(dbPath, { readOnly: true });
      const readCount = reader.connect().query("MATCH (p:Product) RETURN count(p) AS c").single().c;
      let readOnlyWriteError = null;
      try {
        reader.connect().query("CREATE (:Product {canonicalId: 'ro-fail', name: 'Fail'})");
      } catch (err) {
        readOnlyWriteError = {
          isRelateError: err instanceof RelateError,
          code: err?.code ?? null,
          message: err?.message ?? String(err),
        };
      }
      console.log(JSON.stringify({ secondWriterError, readCount, readOnlyWriteError }));
    `;

    const probeRun = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", probeScript, lockDbDir],
      {
        encoding: "utf8",
      }
    );
    if (probeRun.status !== 0) {
      throw new Error(`Probe failed (status=${probeRun.status}): ${probeRun.stderr}`);
    }
    const probe = JSON.parse(probeRun.stdout) as {
      secondWriterError: { isRelateError: boolean; code: string | null; message: string } | null;
      readCount: number;
      readOnlyWriteError: { isRelateError: boolean; code: string | null; message: string } | null;
    };

    expect(probe.secondWriterError).not.toBeNull();
    expect(probe.secondWriterError?.isRelateError).toBe(true);
    expect(probe.readCount).toBe(4);
    expect(probe.readOnlyWriteError).not.toBeNull();
    expect(probe.readOnlyWriteError?.isRelateError).toBe(true);
  });
});
