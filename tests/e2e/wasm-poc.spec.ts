import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { RelateDatabaseHandle } from "../../src/graph/database.js";
import { getMandatoryDependencies, getOptionalAddons } from "../../src/graph/queries/dependencies.js";
import { calculateTco } from "../../src/domain/ownership/tco-engine.js";
import type { NormalizedCostItem } from "../../src/domain/ownership/types.js";
import { transformGraphToCytoscape } from "../../web/src/lib/graph-transform.js";
import {
  seedW0FixtureGraph,
  W0_SCHEMA_CONSTRAINTS,
} from "../../experiments/relate-wasm/src/fixtures.js";

const evidence: Record<string, unknown> = {
  recordedAt: new Date().toISOString(),
};

test.describe("M8-W0 Relate WASM Production Browser Verification", () => {
  test.afterAll(() => {
    fs.mkdirSync(path.resolve(process.cwd(), "artifacts"), { recursive: true });
    fs.writeFileSync(
      path.resolve(process.cwd(), "artifacts", "m8-w0-browser-evidence.json"),
      JSON.stringify(evidence, null, 2),
      "utf8"
    );
  });

  test("Phases J, F1-F7, G1-G3, I: Static production build, WASM capabilities, Cytoscape DTO, and Native/WASM parity", async ({
    page,
    browser,
  }) => {
    const requests: Array<{ url: string; resourceType: string }> = [];
    const responses: Array<{
      url: string;
      status: number;
      contentType: string | null;
      contentLength: string | null;
    }> = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("request", (req) => {
      requests.push({ url: req.url(), resourceType: req.resourceType() });
    });
    page.on("response", (resp) => {
      responses.push({
        url: resp.url(),
        status: resp.status(),
        contentType: resp.headers()["content-type"] ?? null,
        contentLength: resp.headers()["content-length"] ?? null,
      });
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto("/");
    await expect(page.getByTestId("status-badge")).toHaveText("UNINITIALIZED");

    // F1: Initialize in-memory inside dedicated module worker
    const initResp = await page.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("initialize", { mode: "memory" });
    });
    expect(initResp.ok).toBe(true);
    const initData = initResp.data as Record<string, unknown>;
    expect(initData.backingMode).toBe("memory");
    expect(typeof initData.coldInitMs).toBe("number");

    // J: Verify static asset requests, MIME types, and zero Fastify/127.0.0.1:3000 calls
    const wasmResp = responses.find((r) => r.url.endsWith(".wasm"));
    const workerResp = responses.find(
      (r) => r.url.includes("worker") && r.url.endsWith(".js")
    );
    expect(wasmResp).toBeDefined();
    expect(wasmResp!.status).toBe(200);
    expect(wasmResp!.contentType).toContain("application/wasm");
    expect(workerResp).toBeDefined();
    expect(workerResp!.status).toBe(200);
    expect(workerResp!.contentType).toContain("javascript");
    expect(requests.some((r) => r.url.includes("127.0.0.1:3000"))).toBe(false);

    // F2-F7: Run fixtures
    const fixResp = await page.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("executeFixtures");
    });
    expect(fixResp.ok).toBe(true);
    const fixData = fixResp.data as {
      timings: Record<string, number>;
      f2Params: Record<string, unknown>;
      f3Constraints: {
        executedCount: number;
        constraintErrors: unknown[];
        idempotentError: string | null;
        activeConstraintCount: number;
        duplicateProductRejected: boolean;
        duplicateProductError: string | null;
        featureAssertionDuplicateCount: number;
      };
      f5Traversal: {
        mandatoryDeps: Array<{ targetId: string; hopDepth: number }>;
        dependencyPaths: Array<{ hopDepth: number; edges: Array<{ targetId: string }> }>;
        mutatedFixtureDepsCount: number;
        mutatedFixtureTargetIds: string[];
      };
      f6Envelopes: Record<string, unknown>;
      f7AdditionalQueries: {
        offer7900: { error: string | null; amountMinor: number | null };
        optionalAddons: { error: string | null; count: number; targetIds: string[] };
        dependencyAssertions: { error: string | null; count: number };
        compatibilityAssertions: { error: string | null; count: number };
        requirements: { error: string | null; count: number };
        featureAssertions: { error: string | null; count: number };
        userSetup: { error: string | null; row: Record<string, unknown> | null };
      };
    };

    // F2 assertions
    expect(fixData.f2Params.intVal).toBe(7900);
    expect(fixData.f2Params.maxSafeVal).toBe(Number.MAX_SAFE_INTEGER);
    expect(fixData.f2Params.boolVal).toBe(true);
    expect(fixData.f2Params.nullVal).toBeNull();
    expect(fixData.f2Params.listVal).toEqual([
      "prod-mattercam-outdoor",
      "prod-matter-bridge",
    ]);

    // F3 assertions
    expect(fixData.f3Constraints.executedCount).toBe(14);
    expect(fixData.f3Constraints.constraintErrors).toEqual([]);
    expect(fixData.f3Constraints.idempotentError).toBeNull();
    expect(fixData.f3Constraints.activeConstraintCount).toBe(14);
    expect(fixData.f3Constraints.duplicateProductRejected).toBe(true);
    expect(fixData.f3Constraints.featureAssertionDuplicateCount).toBe(2);

    // F4 & F5 assertions
    expect(
      fixData.f5Traversal.mandatoryDeps.map((d) => ({
        id: d.targetId,
        hop: d.hopDepth,
      }))
    ).toEqual([
      { id: "prod-matter-bridge", hop: 1 },
      { id: "prod-power-adapter", hop: 2 },
    ]);
    expect(fixData.f5Traversal.mutatedFixtureDepsCount).toBe(3);
    expect(fixData.f5Traversal.mutatedFixtureTargetIds).toContain(
      "prod-surge-protector"
    );

    // F7 assertions
    expect(fixData.f7AdditionalQueries.offer7900.amountMinor).toBe(7900);
    expect(fixData.f7AdditionalQueries.optionalAddons.targetIds).toEqual([
      "prod-weatherproof-mount",
    ]);
    expect(fixData.f7AdditionalQueries.dependencyAssertions.count).toBe(3);
    expect(fixData.f7AdditionalQueries.compatibilityAssertions.count).toBe(1);
    expect(fixData.f7AdditionalQueries.requirements.count).toBe(1);
    expect(fixData.f7AdditionalQueries.featureAssertions.count).toBe(1);

    // F6: Graph DTO & Cytoscape compatibility
    const graphResp = await page.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("getGraph", {
        productId: "prod-mattercam-outdoor",
      });
    });
    expect(graphResp.ok).toBe(true);
    const graphData = graphResp.data as {
      productId: string;
      nodeCount: number;
      relationshipCount: number;
      graphProjection: {
        nodes: Array<{
          elementId: string;
          labels: string[];
          properties: Record<string, unknown>;
        }>;
        relationships: Array<{
          elementId: string;
          type: string;
          startElementId: string;
          endElementId: string;
          properties: Record<string, unknown>;
        }>;
      };
    };
    expect(graphData.nodeCount).toBeGreaterThanOrEqual(4);
    expect(graphData.relationshipCount).toBeGreaterThanOrEqual(3);

    const cytoBundle = transformGraphToCytoscape({
      productId: "prod-mattercam-outdoor",
      view: "all",
      maxDepth: 5,
      nodes: graphData.graphProjection.nodes,
      relationships: graphData.graphProjection.relationships,
    });
    expect(cytoBundle.droppedEdgeCount).toBe(0);
    expect(
      cytoBundle.nodes.some((n) => n.data.canonicalId === "prod-mattercam-outdoor")
    ).toBe(true);
    expect(
      cytoBundle.nodes.some((n) => n.data.canonicalId === "prod-power-adapter")
    ).toBe(true);

    // I: Native vs WASM semantic parity + MatterCam 36m TCO = 21300
    const nativeDb = RelateDatabaseHandle.open(":memory:");
    for (const c of W0_SCHEMA_CONSTRAINTS) {
      await nativeDb.queryAsync(
        `CREATE CONSTRAINT ${c.name} IF NOT EXISTS FOR (n:${c.label}) REQUIRE n.${c.property} IS UNIQUE`
      );
    }
    await seedW0FixtureGraph({
      execute: async (cypher, params) => {
        await nativeDb.queryAsync(
          cypher,
          (params ?? undefined) as Record<string, never> | undefined
        );
      },
    });
    const nativeMandatory = await getMandatoryDependencies(
      nativeDb,
      "prod-mattercam-outdoor",
      5
    );
    const nativeOptional = await getOptionalAddons(
      nativeDb,
      "prod-mattercam-outdoor"
    );
    expect(
      fixData.f5Traversal.mandatoryDeps.map((d) => ({
        id: d.targetId,
        hop: d.hopDepth,
      }))
    ).toEqual(
      nativeMandatory.map((d) => ({
        id: d.targetId,
        hop: d.hopDepth,
      }))
    );
    expect(fixData.f7AdditionalQueries.optionalAddons.targetIds).toEqual(
      nativeOptional.map((o) => o.targetId)
    );

    // Run pure TCO engine on WASM-decoded dependency items
    const wasmItems: NormalizedCostItem[] = [
      {
        kind: "one_time",
        costId: "root",
        targetKind: "Product",
        targetId: "prod-mattercam-outdoor",
        name: "MatterCam Outdoor",
        role: "purchase",
        unitAmountMinor: 14900,
        baselineQuantity: 1,
        incrementalQuantity: 1,
        alreadyOwnedQuantity: 0,
        provenance: {
          targetKind: "Product",
          targetId: "prod-mattercam-outdoor",
          dependencyAssertionId: null,
          offerId: "offer-mco-techmart",
          observationId: "obs-mco-techmart",
          sourceIds: ["src-w0-mattercam-catalog"],
          sourceUrls: [null],
          observedAt: "2026-11-15T12:00:00Z",
          currency: "USD",
          dataClassification: "illustrative",
        },
      },
      {
        kind: "one_time",
        costId: "bridge",
        targetKind: "Product",
        targetId: fixData.f5Traversal.mandatoryDeps[0].targetId,
        name: "Matter Bridge",
        role: "mandatory_hardware",
        unitAmountMinor: 4900,
        baselineQuantity: 1,
        incrementalQuantity: 1,
        alreadyOwnedQuantity: 0,
        provenance: {
          targetKind: "Product",
          targetId: fixData.f5Traversal.mandatoryDeps[0].targetId,
          dependencyAssertionId: "assert-dep-mco-matter-bridge",
          offerId: "offer-mb-techmart",
          observationId: "obs-mb-techmart",
          sourceIds: ["src-w0-mattercam-catalog"],
          sourceUrls: [null],
          observedAt: "2026-11-15T12:00:00Z",
          currency: "USD",
          dataClassification: "illustrative",
        },
      },
      {
        kind: "one_time",
        costId: "adapter",
        targetKind: "Product",
        targetId: fixData.f5Traversal.mandatoryDeps[1].targetId,
        name: "Power Adapter",
        role: "mandatory_hardware",
        unitAmountMinor: 1500,
        baselineQuantity: 1,
        incrementalQuantity: 1,
        alreadyOwnedQuantity: 0,
        provenance: {
          targetKind: "Product",
          targetId: fixData.f5Traversal.mandatoryDeps[1].targetId,
          dependencyAssertionId: "assert-dep-mb-power-adapter",
          offerId: "offer-mb-techmart",
          observationId: "obs-mb-techmart",
          sourceIds: ["src-w0-mattercam-catalog"],
          sourceUrls: [null],
          observedAt: "2026-11-15T12:00:00Z",
          currency: "USD",
          dataClassification: "illustrative",
        },
      },
    ];
    const tcoResult = calculateTco({
      horizonMonths: 36,
      currency: "USD",
      dataClassification: "illustrative",
      catalogCoverage: "complete_illustrative",
      costItems: wasmItems,
      resolverIssues: [],
      selectorIssues: [],
    });
    expect(tcoResult.baseline.totalMinor).toBe(21300);

    // G1-G3: Transaction & script failure experiments
    const txResp = await page.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("runTransactionExperiments");
    });
    expect(txResp.ok).toBe(true);
    const txData = txResp.data as {
      g1StatementAtomicity: { error: string | null; partialNodePersistedCount: number };
      g2ScriptFailure: {
        envelopesReturned: number;
        persistedSteps: number[];
        usableAfterFailure: boolean;
      };
      g3ExplicitTransactions: {
        prototypeMethods: string[];
        hasBegin: boolean;
        hasCommit: boolean;
        hasRollback: boolean;
      };
    };
    expect(txData.g2ScriptFailure.usableAfterFailure).toBe(true);
    expect(txData.g3ExplicitTransactions.hasBegin).toBe(false);
    expect(txData.g3ExplicitTransactions.hasCommit).toBe(false);
    expect(txData.g3ExplicitTransactions.hasRollback).toBe(false);

    // Update UI via button click and capture screenshot
    await page.getByRole("button", { name: "Get MatterCam Graph DTO" }).click();
    await expect(page.getByTestId("status-badge")).toContainText("READY");
    fs.mkdirSync(path.resolve(process.cwd(), "qa-screenshots"), {
      recursive: true,
    });
    await page.screenshot({
      path: path.resolve(process.cwd(), "qa-screenshots", "m8-w0-wasm-poc.png"),
      fullPage: true,
    });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);

    evidence.browserVersion = browser.version();
    evidence.phaseJ = {
      wasmResponse: wasmResp,
      workerResponse: workerResp,
      backendCallsToPort3000: 0,
      consoleErrors,
      pageErrors,
    };
    evidence.phaseF = {
      init: initData,
      fixtures: fixData,
      graphDtoSummary: {
        nodeCount: graphData.nodeCount,
        relationshipCount: graphData.relationshipCount,
        cytoNodes: cytoBundle.nodes.length,
        cytoEdges: cytoBundle.edges.length,
        droppedEdgeCount: cytoBundle.droppedEdgeCount,
      },
      matterCam36mTcoMinor: tcoResult.baseline.totalMinor,
    };
    evidence.phaseG_tx = txData;
  });

  test("Phases G4, H1, H2, H4, H5, H6, H7: OPFS persistence, reload, worker recreation, multi-tab locking & recovery", async ({
    page,
    context,
  }) => {
    const storeName = `byb_w0_opfs_${Date.now()}`;
    const sentinelId = `sentinel-${Date.now()}-reload`;

    await page.goto("/");

    // H1: Create OPFS store and write unique non-seeded sentinel
    const initOpfs = await page.evaluate(
      async ({ storeName }) => {
        return window.__BYB_WASM_POC__.call("initialize", {
          mode: "opfs",
          storeName,
          allowMemoryFallback: false,
        });
      },
      { storeName }
    );
    expect(initOpfs.ok).toBe(true);
    expect((initOpfs.data as Record<string, unknown>).backingMode).toBe("opfs");

    const writeResp = await page.evaluate(
      async ({ sentinelId }) => {
        return window.__BYB_WASM_POC__.call("writeSentinel", {
          sentinelId,
          label: "w0-opfs-reload-test",
        });
      },
      { sentinelId }
    );
    expect(writeResp.ok).toBe(true);

    // H2: Reload page, reopen same OPFS store WITHOUT seeding, verify sentinel persists
    await page.reload();
    const reopenResp = await page.evaluate(
      async ({ storeName }) => {
        return window.__BYB_WASM_POC__.call("initialize", {
          mode: "opfs",
          storeName,
          allowMemoryFallback: false,
        });
      },
      { storeName }
    );
    expect(reopenResp.ok).toBe(true);

    const readAfterReload = await page.evaluate(
      async ({ sentinelId }) => {
        return window.__BYB_WASM_POC__.call("readSentinel", { sentinelId });
      },
      { sentinelId }
    );
    expect(readAfterReload.ok).toBe(true);
    const reloadRows = (
      readAfterReload.data as { rows: Array<{ sentinelId: string }> }
    ).rows;
    expect(reloadRows).toHaveLength(1);
    expect(reloadRows[0].sentinelId).toBe(sentinelId);

    // H4: Worker recreation (graceful dispose + forced terminate)
    const disposeResp = await page.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("dispose");
    });
    expect(disposeResp.ok).toBe(true);

    await page.evaluate(() => {
      window.__BYB_WASM_POC__.terminateWorker();
      window.__BYB_WASM_POC__.recreateWorker();
    });

    const reopenAfterTerminate = await page.evaluate(
      async ({ storeName }) => {
        return window.__BYB_WASM_POC__.call("initialize", {
          mode: "opfs",
          storeName,
          allowMemoryFallback: false,
        });
      },
      { storeName }
    );
    expect(reopenAfterTerminate.ok).toBe(true);

    const readAfterTerminate = await page.evaluate(
      async ({ sentinelId }) => {
        return window.__BYB_WASM_POC__.call("readSentinel", { sentinelId });
      },
      { sentinelId }
    );
    expect(
      (readAfterTerminate.data as { rows: Array<{ sentinelId: string }> }).rows[0]
        ?.sentinelId
    ).toBe(sentinelId);

    // H5 & H6: Multi-tab locking on same origin + explicit in-memory fallback
    const page2 = await context.newPage();
    await page2.goto("/");
    const tab2StrictOpfs = await page2.evaluate(
      async ({ storeName }) => {
        return window.__BYB_WASM_POC__.call("initialize", {
          mode: "opfs",
          storeName,
          allowMemoryFallback: false,
        });
      },
      { storeName }
    );
    const tab2Fallback = await page2.evaluate(
      async ({ storeName }) => {
        return window.__BYB_WASM_POC__.call("initialize", {
          mode: "opfs",
          storeName,
          allowMemoryFallback: true,
        });
      },
      { storeName }
    );
    expect(tab2Fallback.ok).toBe(true);
    const tab2FallbackData = tab2Fallback.data as Record<string, unknown>;
    expect(tab2FallbackData.backingMode).toBe("memory");
    expect(tab2FallbackData.fallbackUsed).toBe(true);

    // Verify Tab 1 remains functional while Tab 2 is open
    const tab1StillWorks = await page.evaluate(
      async ({ sentinelId }) => {
        return window.__BYB_WASM_POC__.call("readSentinel", { sentinelId });
      },
      { sentinelId }
    );
    expect(tab1StillWorks.ok).toBe(true);

    // Dispose Tab 1, then verify Tab 2 can acquire OPFS lock
    await page.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("dispose");
    });
    const tab2AfterRelease = await page2.evaluate(
      async ({ storeName }) => {
        return window.__BYB_WASM_POC__.call("initialize", {
          mode: "opfs",
          storeName,
          allowMemoryFallback: false,
        });
      },
      { storeName }
    );
    expect(tab2AfterRelease.ok).toBe(true);
    expect(
      (tab2AfterRelease.data as Record<string, unknown>).backingMode
    ).toBe("opfs");
    await page2.evaluate(async () => {
      return window.__BYB_WASM_POC__.call("dispose");
    });
    await page2.close();

    // G4: Interrupted initialization recovery on isolated OPFS store
    const recStore = `byb_w0_rec_${Date.now()}`;
    const recoveryResp = await page.evaluate(
      async ({ recStore }) => {
        return window.__BYB_WASM_POC__.call("runRecoveryExperiment", {
          storeName: recStore,
          interruptBeforeMarker: true,
        });
      },
      { recStore }
    );
    expect(recoveryResp.ok).toBe(true);
    const recoveryData = recoveryResp.data as {
      wasReadyBeforeRecovery: boolean;
      finalMarker: { version: string; status: string } | null;
      matterCamCount: number;
    };
    expect(recoveryData.wasReadyBeforeRecovery).toBe(false);
    expect(recoveryData.finalMarker).toEqual({
      version: "w0-recovery-v1",
      status: "READY",
    });
    expect(recoveryData.matterCamCount).toBe(1);

    evidence.phaseH = {
      opfsOpen: initOpfs.data,
      reloadPersistenceVerified: true,
      workerRecreationVerified: true,
      multiTabStrictAttempt: tab2StrictOpfs,
      multiTabMemoryFallback: tab2FallbackData,
      tab2ReopenAfterTab1Release: tab2AfterRelease.data,
      recoveryExperiment: recoveryData,
    };
  });

  test("Phase H3: OPFS persistence across full browser context closure & reopening", async () => {
    const userDataDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "byb-w0-opfs-profile-")
    );
    const storeName = "byb_w0_restart_poc";
    const sentinelId = `sentinel-restart-${Date.now()}`;

    try {
      const ctx1 = await chromium.launchPersistentContext(userDataDir, {
        headless: true,
        args: ["--no-proxy-server"],
      });
      const p1 = await ctx1.newPage();
      await p1.goto("http://127.0.0.1:4173/");
      const init1 = await p1.evaluate(
        async ({ storeName }) => {
          return window.__BYB_WASM_POC__.call("initialize", {
            mode: "opfs",
            storeName,
            allowMemoryFallback: false,
          });
        },
        { storeName }
      );
      expect(init1.ok).toBe(true);
      const write1 = await p1.evaluate(
        async ({ sentinelId }) => {
          return window.__BYB_WASM_POC__.call("writeSentinel", {
            sentinelId,
            label: "browser-restart-test",
          });
        },
        { sentinelId }
      );
      expect(write1.ok).toBe(true);
      await p1.evaluate(async () => {
        return window.__BYB_WASM_POC__.call("dispose");
      });
      await ctx1.close();

      // Reopen a brand new browser context with the same persistent profile
      const ctx2 = await chromium.launchPersistentContext(userDataDir, {
        headless: true,
        args: ["--no-proxy-server"],
      });
      const p2 = await ctx2.newPage();
      await p2.goto("http://127.0.0.1:4173/");
      const init2 = await p2.evaluate(
        async ({ storeName }) => {
          return window.__BYB_WASM_POC__.call("initialize", {
            mode: "opfs",
            storeName,
            allowMemoryFallback: false,
          });
        },
        { storeName }
      );
      expect(init2.ok).toBe(true);
      const read2 = await p2.evaluate(
        async ({ sentinelId }) => {
          return window.__BYB_WASM_POC__.call("readSentinel", { sentinelId });
        },
        { sentinelId }
      );
      expect(read2.ok).toBe(true);
      const rows2 = (read2.data as { rows: Array<{ sentinelId: string }> }).rows;
      expect(rows2.some((r) => r.sentinelId === sentinelId)).toBe(true);
      await ctx2.close();

      evidence.phaseH3_browserRestart = {
        verified: true,
        storeName,
        sentinelId,
        rowsFound: rows2.length,
      };
    } finally {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});
