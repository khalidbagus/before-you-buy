import {
  FileText,
  Filter,
  GitBranch,
  Maximize2,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { apiClient } from "../api/client";
import type {
  GraphViewMode,
  OwnershipAnalysisResponseDto,
  ProductDetailResponse,
  ProductGraphResponseDto,
  ProductListItem,
  SourceDto,
} from "../api/contracts";
import { ApiClientError } from "../api/errors";
import { ErrorPanel, LoadingPanel } from "../components/feedback/StatePanels";
import { DataClassificationBadge } from "../components/ui/StatusBadges";
import {
  CytoscapeGraph,
  type CytoscapeGraphHandle,
} from "../features/graph/CytoscapeGraph";
import { formatMinorCurrency } from "../lib/format-money";
import {
  type CytoEdgeData,
  type CytoNodeData,
  traceConnectedGraphPath,
  transformGraphToCytoscape,
} from "../lib/graph-transform";
import { useScenario } from "../state/scenario-context";

const VIEW_MODES: Array<{
  mode: GraphViewMode;
  label: string;
}> = [
  { mode: "ownership", label: "Ownership" },
  { mode: "compatibility", label: "Compatibility" },
  { mode: "evidence", label: "Evidence" },
];

const LEGEND_ITEMS: Array<{ label: string; swatchClass: string }> = [
  { label: "Root Product", swatchClass: "bg-[#123C35]" },
  { label: "Related Product", swatchClass: "bg-[#0D9488]" },
  { label: "Subscription / Cost", swatchClass: "bg-[#1D4ED8]" },
  { label: "Requirement", swatchClass: "bg-[#D97706]" },
  { label: "Ecosystem / Protocol", swatchClass: "bg-[#7C3AED]" },
  { label: "Assertion Node", swatchClass: "bg-[#6D28D9]" },
  { label: "Offer / Merchant / Price", swatchClass: "bg-[#475569]" },
  { label: "Source Citation", swatchClass: "bg-[#059669]" },
];

export function GraphExplorerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { state, openEvidence, getSetupRequestSlice } = useScenario();
  const graphRef = useRef<CytoscapeGraphHandle | null>(null);

  const initialProductId =
    searchParams.get("productId") ||
    state.selectedProductIds[0] ||
    "prod-mattercam-outdoor";

  const [selectedProductId, setSelectedProductId] = useState(initialProductId);
  const [viewMode, setViewMode] = useState<GraphViewMode>("ownership");
  const [maxDepth, setMaxDepth] = useState<number>(5);
  const [focusedElementId, setFocusedElementId] = useState<string | null>(null);

  const [catalogProducts, setCatalogProducts] = useState<ProductListItem[]>([]);
  const [graphData, setGraphData] = useState<ProductGraphResponseDto | null>(
    null
  );
  const [productDetail, setProductDetail] =
    useState<ProductDetailResponse | null>(null);
  const [analysis, setAnalysis] =
    useState<OwnershipAnalysisResponseDto | null>(null);

  const [selectedNode, setSelectedNode] = useState<CytoNodeData | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<CytoEdgeData | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const setupSlice = getSetupRequestSlice();
  const setupSliceKey = JSON.stringify(setupSlice);

  const urlProductId = searchParams.get("productId");
  useEffect(() => {
    if (urlProductId && urlProductId !== selectedProductId) {
      setSelectedProductId(urlProductId);
    }
  }, [urlProductId, selectedProductId]);

  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .listProducts({ catalogContext: state.catalogContext }, controller.signal)
      .then((res) => setCatalogProducts(res.products))
      .catch(() => {});
    return () => controller.abort();
  }, [state.catalogContext]);

  useEffect(() => {
    if (!selectedProductId) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setSelectedNode(null);
    setSelectedEdge(null);
    setFocusedElementId(null);

    const parsedSetup = JSON.parse(setupSliceKey) as ReturnType<
      typeof getSetupRequestSlice
    >;

    Promise.all([
      apiClient.getProductGraph(
        selectedProductId,
        { maxDepth, view: viewMode },
        controller.signal
      ),
      apiClient.getProduct(selectedProductId, controller.signal),
      apiClient.analyzeProduct(
        {
          productId: selectedProductId,
          ...parsedSetup,
          integrations: state.integrations,
          includeCompatibility: false,
          horizonMonths: state.horizonMonths,
          currency: state.currency,
          ...(state.catalogContext === "commercial"
            ? {
                analysisMode: "verified" as const,
                usageScenario: {
                  usageProfile: state.usageProfile,
                  storagePreference: state.storagePreference,
                },
              }
            : {}),
        },
        controller.signal
      ),
    ])
      .then(([gRes, dRes, aRes]) => {
        setGraphData(gRes);
        setProductDetail(dRes);
        setAnalysis(aRes);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to load Relate graph data."
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [
    selectedProductId,
    maxDepth,
    viewMode,
    state.horizonMonths,
    state.currency,
    state.integrations,
    setupSliceKey,
    reloadTick,
  ]);

  const focusedPath = useMemo(() => {
    if (!graphData || !focusedElementId) return null;
    return traceConnectedGraphPath(graphData, focusedElementId);
  }, [graphData, focusedElementId]);

  const cytoBundle = useMemo(() => {
    if (!graphData) {
      return { nodes: [], edges: [], droppedEdgeCount: 0 };
    }
    const activeDependencyIds =
      analysis?.applicableDependencyPaths.flatMap((p) => p.dependencyIds) ?? [];
    const applicableNodeCanonicalIds =
      analysis?.applicableDependencyPaths.flatMap((p) => p.nodeIds) ?? [];

    const nodePricesByCanonicalId: Record<string, string> = {};
    if (analysis) {
      for (const line of analysis.costBreakdown) {
        if (line.status === "resolved" && line.unitAmountMinor !== null) {
          const formatted = formatMinorCurrency(
            line.unitAmountMinor,
            analysis.currency
          );
          nodePricesByCanonicalId[line.targetId] =
            line.billingIntervalMonths !== null
              ? `${formatted}/mo`
              : formatted;
        }
      }
    }

    return transformGraphToCytoscape(graphData, {
      view: viewMode,
      activeDependencyIds,
      applicableNodeCanonicalIds,
      nodePricesByCanonicalId,
      focusedPath,
    });
  }, [graphData, analysis, viewMode, focusedPath]);

  const nodeLabelByElementId = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of cytoBundle.nodes) {
      map.set(n.data.id, `${n.data.label.replace(/\n/g, " ")} (${n.data.canonicalId})`);
    }
    return map;
  }, [cytoBundle]);

  const hasInspectorSelection = selectedNode !== null || selectedEdge !== null;

  function handleSelectProduct(nextId: string) {
    setSelectedProductId(nextId);
    setSearchParams({ productId: nextId }, { replace: true });
  }

  function resolveEvidenceForNode(node: CytoNodeData): SourceDto[] {
    const collected: SourceDto[] = [];
    const seen = new Set<string>();

    if (node.role === "Source") {
      const props = node.properties;
      collected.push({
        sourceId: String(props.sourceId ?? node.canonicalId),
        url: typeof props.url === "string" ? props.url : null,
        publisher: String(props.publisher ?? "Catalog fixture"),
        sourceType: String(props.sourceType ?? "illustrative"),
        title: String(props.title ?? node.label),
        publishedAt:
          typeof props.publishedAt === "string" ? props.publishedAt : null,
        retrievedAt: String(props.retrievedAt ?? new Date().toISOString()),
        contentHash:
          typeof props.contentHash === "string" ? props.contentHash : null,
        dataClassification:
          props.dataClassification === "verified" ? "verified" : "illustrative",
      });
      return collected;
    }

    if (graphData) {
      const neighborSourceElementIds = new Set<string>();
      for (const rel of graphData.relationships) {
        if (rel.startElementId === node.id && rel.type === "SUPPORTED_BY") {
          neighborSourceElementIds.add(rel.endElementId);
        }
      }
      for (const gNode of graphData.nodes) {
        if (
          neighborSourceElementIds.has(gNode.elementId) &&
          gNode.labels.includes("Source")
        ) {
          const p = gNode.properties;
          const sid = String(p.sourceId ?? gNode.elementId);
          if (!seen.has(sid)) {
            seen.add(sid);
            collected.push({
              sourceId: sid,
              url: typeof p.url === "string" ? p.url : null,
              publisher: String(p.publisher ?? "Catalog fixture"),
              sourceType: String(p.sourceType ?? "illustrative"),
              title: String(p.title ?? sid),
              publishedAt:
                typeof p.publishedAt === "string" ? p.publishedAt : null,
              retrievedAt: String(p.retrievedAt ?? new Date().toISOString()),
              contentHash:
                typeof p.contentHash === "string" ? p.contentHash : null,
              dataClassification:
                p.dataClassification === "verified"
                  ? "verified"
                  : "illustrative",
            });
          }
        }
      }
    }

    if (productDetail) {
      for (const de of productDetail.evidence.dependencyEvidence) {
        if (
          de.assertion.assertionId === node.canonicalId ||
          de.targetId === node.canonicalId
        ) {
          for (const s of de.sources) {
            if (!seen.has(s.sourceId)) {
              seen.add(s.sourceId);
              collected.push(s);
            }
          }
        }
      }
      for (const ce of productDetail.evidence.compatibilityEvidence) {
        if (
          ce.assertion.assertionId === node.canonicalId ||
          ce.targetId === node.canonicalId
        ) {
          for (const s of ce.sources) {
            if (!seen.has(s.sourceId)) {
              seen.add(s.sourceId);
              collected.push(s);
            }
          }
        }
      }
      for (const pe of productDetail.evidence.priceEvidence) {
        if (
          pe.observation.observationId === node.canonicalId ||
          pe.subjectId === node.canonicalId
        ) {
          for (const s of pe.sources) {
            if (!seen.has(s.sourceId)) {
              seen.add(s.sourceId);
              collected.push(s);
            }
          }
        }
      }
    }

    return collected;
  }

  return (
    <div className="space-y-6 pb-16">
      {/* Header & Controls */}
      <section className="rounded-xl border border-border bg-surface p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <GitBranch className="h-5 w-5 text-teal" aria-hidden="true" />
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                Relate Graph Explorer
              </h1>
              {graphData && (
                <DataClassificationBadge
                  classification={graphData.dataClassification}
                />
              )}
            </div>
            <p className="mt-1 max-w-2xl text-sm text-ink-muted">
              Inspect multi-hop dependencies, ecosystem support, technical
              requirements, and source provenance inside Relate. Click any node
              below or use &ldquo;Trace Path&rdquo; to focus an evidence chain.
            </p>
          </div>
          <Link
            to={`/products/${encodeURIComponent(selectedProductId)}`}
            className="rounded-lg border border-border bg-canvas px-3 py-2 text-xs font-semibold text-ink hover:bg-border/30"
          >
            View Product Detail &rarr;
          </Link>
        </div>

        <div className="mt-5 grid gap-4 border-t border-border pt-5 lg:grid-cols-12">
          {/* Product Selector */}
          <div className="lg:col-span-4">
            <label
              htmlFor="explore-product-select"
              className="block text-xs font-semibold uppercase tracking-wide text-ink-muted"
            >
              Root Product
            </label>
            <select
              id="explore-product-select"
              value={selectedProductId}
              onChange={(e) => handleSelectProduct(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-teal focus:outline-none"
            >
              {catalogProducts.length === 0 ? (
                <option value={selectedProductId}>{selectedProductId}</option>
              ) : (
                catalogProducts.map((p) => (
                  <option key={p.productId} value={p.productId}>
                    {p.name} ({p.productType})
                  </option>
                ))
              )}
            </select>
          </div>

          {/* View Mode */}
          <div className="lg:col-span-5">
            <span className="block text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Graph View
            </span>
            <div
              className="mt-1.5 inline-flex flex-wrap rounded-lg border border-border bg-canvas p-1"
              role="group"
              aria-label="Graph view mode"
            >
              {VIEW_MODES.map((vm) => (
                <button
                  key={vm.mode}
                  type="button"
                  aria-pressed={viewMode === vm.mode}
                  onClick={() => setViewMode(vm.mode)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    viewMode === vm.mode
                      ? "bg-forest text-white"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {vm.label}
                </button>
              ))}
            </div>
          </div>

          {/* Max Depth */}
          <div className="lg:col-span-3">
            <span className="block text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Traversal Depth ({maxDepth} hops)
            </span>
            <div
              className="mt-1.5 inline-flex rounded-lg border border-border bg-canvas p-1"
              role="group"
              aria-label="Max traversal depth"
            >
              {[1, 2, 3, 4, 5].map((depth) => (
                <button
                  key={depth}
                  type="button"
                  aria-pressed={maxDepth === depth}
                  onClick={() => setMaxDepth(depth)}
                  className={`rounded-md px-2.5 py-1.5 font-mono text-xs font-semibold ${
                    maxDepth === depth
                      ? "bg-forest text-white"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {depth}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {loading && !graphData ? (
        <LoadingPanel label="Querying Relate graph traversal..." />
      ) : error ? (
        <ErrorPanel
          title="Unable to load graph"
          message={error}
          onRetry={() => setReloadTick((n) => n + 1)}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Canvas Column (Full width when no node selected) */}
          <div
            className={
              hasInspectorSelection ? "space-y-4 lg:col-span-8" : "space-y-4 lg:col-span-12"
            }
          >
            <div className="rounded-xl border border-border bg-surface p-4 shadow-xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <span>
                    Showing{" "}
                    <strong className="font-mono text-ink">
                      {cytoBundle.nodes.length}
                    </strong>{" "}
                    nodes &middot;{" "}
                    <strong className="font-mono text-ink">
                      {cytoBundle.edges.length}
                    </strong>{" "}
                    relationships
                  </span>
                  {viewMode !== "ownership" && !focusedPath && (
                    <span className="rounded bg-canvas px-2 py-0.5 text-[11px] text-ink-muted">
                      Hover or click any edge to read its label
                    </span>
                  )}
                  {focusedPath && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-teal-soft px-2.5 py-0.5 font-semibold text-forest">
                      <Filter className="h-3 w-3" aria-hidden="true" />
                      Focused connected path
                      <button
                        type="button"
                        onClick={() => setFocusedElementId(null)}
                        aria-label="Clear focused path"
                        className="ml-1 rounded-full p-0.5 hover:bg-teal/15"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => graphRef.current?.zoomIn()}
                    aria-label="Zoom in"
                    className="rounded-lg border border-border bg-canvas p-1.5 text-ink hover:bg-border/30"
                  >
                    <ZoomIn className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => graphRef.current?.zoomOut()}
                    aria-label="Zoom out"
                    className="rounded-lg border border-border bg-canvas p-1.5 text-ink hover:bg-border/30"
                  >
                    <ZoomOut className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => graphRef.current?.fit()}
                    aria-label="Fit graph"
                    className="rounded-lg border border-border bg-canvas p-1.5 text-ink hover:bg-border/30"
                  >
                    <Maximize2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      graphRef.current?.resetView();
                      setSelectedNode(null);
                      setSelectedEdge(null);
                      setFocusedElementId(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-border/30"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Reset View
                  </button>
                </div>
              </div>

              <CytoscapeGraph
                ref={graphRef}
                elements={cytoBundle}
                view={viewMode}
                isFocusedPath={focusedPath !== null}
                onSelectNode={(node) => {
                  setSelectedNode(node);
                  setSelectedEdge(null);
                }}
                onSelectEdge={(edge) => {
                  setSelectedEdge(edge);
                  setSelectedNode(null);
                }}
              />

              {/* Legend */}
              <div className="mt-3 flex flex-wrap gap-3 border-t border-border pt-3">
                {LEGEND_ITEMS.map((item) => (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted"
                  >
                    <span
                      className={`h-3 w-3 rounded-sm ${item.swatchClass}`}
                      aria-hidden="true"
                    />
                    {item.label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Inspector Column (shown side-by-side when a node or edge is selected) */}
          {hasInspectorSelection && (
            <aside className="lg:col-span-4">
              <div className="rounded-xl border border-border bg-surface p-5 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold uppercase tracking-wide text-ink-muted">
                    Inspector
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNode(null);
                      setSelectedEdge(null);
                    }}
                    aria-label="Close inspector"
                    className="rounded p-1 text-ink-muted hover:bg-canvas hover:text-ink"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {selectedNode && (
                  <div className="mt-4 space-y-4">
                    <div>
                      <span className="inline-flex rounded bg-teal-soft px-2 py-0.5 text-xs font-semibold text-forest">
                        {selectedNode.primaryLabel}
                      </span>
                      <h3 className="mt-1.5 text-lg font-bold text-ink">
                        {selectedNode.label.replace(/\n/g, " ")}
                      </h3>
                      <p className="font-mono text-xs text-ink-muted">
                        {selectedNode.canonicalId}
                      </p>
                      <p className="mt-1 text-xs text-ink-muted">
                        Scope:{" "}
                        <strong className="text-ink">
                          {selectedNode.applicableToScenario
                            ? "Scenario-applicable dependency"
                            : "Catalog graph relationship"}
                        </strong>
                      </p>
                    </div>

                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setFocusedElementId(
                            focusedElementId === selectedNode.id
                              ? null
                              : selectedNode.id
                          )
                        }
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-teal bg-teal-soft px-3 py-2 text-xs font-semibold text-forest hover:bg-teal/15"
                      >
                        <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                        {focusedElementId === selectedNode.id
                          ? "Show Full Subgraph"
                          : "Focus Connected Path"}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const sources = resolveEvidenceForNode(selectedNode);
                          openEvidence({
                            title: selectedNode.label.replace(/\n/g, " "),
                            subtitle: `${selectedNode.primaryLabel} · ${selectedNode.canonicalId}`,
                            assertionId:
                              typeof selectedNode.properties.assertionId ===
                              "string"
                                ? selectedNode.properties.assertionId
                                : null,
                            observationId:
                              typeof selectedNode.properties.observationId ===
                              "string"
                                ? selectedNode.properties.observationId
                                : null,
                            verificationStatus:
                              typeof selectedNode.properties
                                .verificationStatus === "string"
                                ? selectedNode.properties.verificationStatus
                                : null,
                            scope:
                              typeof selectedNode.properties.scope === "string"
                                ? selectedNode.properties.scope
                                : null,
                            observedAt:
                              typeof selectedNode.properties.recordedAt ===
                              "string"
                                ? selectedNode.properties.recordedAt
                                : typeof selectedNode.properties.observedAt ===
                                    "string"
                                  ? selectedNode.properties.observedAt
                                  : null,
                            dataClassification:
                              selectedNode.properties.dataClassification ===
                              "verified"
                                ? "verified"
                                : "illustrative",
                            sources,
                            notes:
                              typeof selectedNode.properties.notes === "string"
                                ? selectedNode.properties.notes
                                : undefined,
                          });
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-forest px-3 py-2 text-xs font-semibold text-white hover:bg-forest-hover"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        View Source Evidence
                      </button>
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                        Graph Properties
                      </h4>
                      <dl className="mt-2 divide-y divide-border rounded-lg border border-border bg-canvas text-xs">
                        {Object.entries(selectedNode.properties).map(
                          ([key, val]) => (
                            <div
                              key={key}
                              className="flex justify-between gap-2 px-3 py-1.5"
                            >
                              <dt className="font-mono text-ink-muted">
                                {key}
                              </dt>
                              <dd className="max-w-[180px] truncate text-right font-mono text-ink">
                                {val === null ? "null" : String(val)}
                              </dd>
                            </div>
                          )
                        )}
                      </dl>
                    </div>
                  </div>
                )}

                {selectedEdge && (
                  <div className="mt-4 space-y-4">
                    <div>
                      <span className="inline-flex rounded bg-amber-soft px-2 py-0.5 text-xs font-semibold text-amber">
                        Relationship
                      </span>
                      <h3 className="mt-1.5 font-mono text-base font-bold text-ink">
                        {selectedEdge.relType}
                      </h3>
                      <p className="mt-1 text-xs text-ink-muted">
                        {nodeLabelByElementId.get(selectedEdge.source) ??
                          selectedEdge.source}{" "}
                        &rarr;{" "}
                        {nodeLabelByElementId.get(selectedEdge.target) ??
                          selectedEdge.target}
                      </p>
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                        Relationship Properties
                      </h4>
                      {Object.keys(selectedEdge.properties).length === 0 ? (
                        <p className="mt-2 text-xs text-ink-muted">
                          No additional properties on this relationship.
                        </p>
                      ) : (
                        <dl className="mt-2 divide-y divide-border rounded-lg border border-border bg-canvas text-xs">
                          {Object.entries(selectedEdge.properties).map(
                            ([key, val]) => (
                              <div
                                key={key}
                                className="flex justify-between gap-2 px-3 py-1.5"
                              >
                                <dt className="font-mono text-ink-muted">
                                  {key}
                                </dt>
                                <dd className="max-w-[180px] truncate text-right font-mono text-ink">
                                  {val === null ? "null" : String(val)}
                                </dd>
                              </div>
                            )
                          )}
                        </dl>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </aside>
          )}

          {/* Accessible Structured Table */}
          <section
            aria-label="Structured graph nodes and relationships table"
            className="lg:col-span-12 rounded-xl border border-border bg-surface p-6 shadow-xs space-y-6"
          >
            <div>
              <h2 className="text-lg font-bold text-ink">
                Structured Graph Nodes ({cytoBundle.nodes.length})
              </h2>
              <p className="text-xs text-ink-muted">
                Keyboard-accessible table mirroring every node in the active
                Relate view. Use &ldquo;Trace Path&rdquo; to focus the actual
                connected graph path back to the root product.
              </p>
              <div className="mt-3 max-h-80 overflow-y-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-border bg-canvas text-ink-muted">
                    <tr>
                      <th className="px-4 py-2 font-semibold">Canonical ID</th>
                      <th className="px-4 py-2 font-semibold">Label</th>
                      <th className="px-4 py-2 font-semibold">Type</th>
                      <th className="px-4 py-2 font-semibold">Scope</th>
                      <th className="px-4 py-2 text-right font-semibold">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {cytoBundle.nodes.map((n) => (
                      <tr key={n.data.id} className="hover:bg-canvas/60">
                        <td className="px-4 py-2 font-mono text-ink">
                          {n.data.canonicalId}
                        </td>
                        <td className="px-4 py-2 font-medium text-ink">
                          {n.data.label.replace(/\n/g, " ")}
                        </td>
                        <td className="px-4 py-2 text-ink-muted">
                          {n.data.primaryLabel}
                        </td>
                        <td className="px-4 py-2 text-ink-muted">
                          {n.data.applicableToScenario
                            ? "Scenario dependency"
                            : "Catalog node"}
                        </td>
                        <td className="px-4 py-2 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setFocusedElementId(n.data.id);
                              setSelectedNode(n.data);
                              setSelectedEdge(null);
                            }}
                            className="rounded border border-teal/40 bg-teal-soft px-2 py-1 text-[11px] font-semibold text-forest hover:bg-teal/15"
                          >
                            Trace Path
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedNode(n.data);
                              setSelectedEdge(null);
                            }}
                            className="rounded border border-border bg-surface px-2 py-1 text-[11px] font-semibold text-teal hover:bg-teal-soft"
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-bold text-ink">
                Relationships ({cytoBundle.edges.length})
              </h3>
              <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-border bg-canvas text-ink-muted">
                    <tr>
                      <th className="px-4 py-2 font-semibold">Type</th>
                      <th className="px-4 py-2 font-semibold">Source Node</th>
                      <th className="px-4 py-2 font-semibold">Target Node</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {cytoBundle.edges.map((e) => (
                      <tr key={e.data.id} className="hover:bg-canvas/60">
                        <td className="px-4 py-2 font-mono font-semibold text-teal">
                          {e.data.relType}
                        </td>
                        <td className="px-4 py-2 text-ink">
                          {nodeLabelByElementId.get(e.data.source) ??
                            e.data.source}
                        </td>
                        <td className="px-4 py-2 text-ink">
                          {nodeLabelByElementId.get(e.data.target) ??
                            e.data.target}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
