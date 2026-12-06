import cytoscape, { type Core } from "cytoscape";
import { useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import type { GraphViewMode } from "../../api/contracts";
import type {
  CytoEdgeData,
  CytoNodeData,
  CytoscapeElementsBundle,
} from "../../lib/graph-transform";

export interface CytoscapeGraphHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  resetView: () => void;
}

export const CytoscapeGraph = forwardRef<
  CytoscapeGraphHandle,
  {
    elements: CytoscapeElementsBundle;
    view: GraphViewMode;
    isFocusedPath?: boolean;
    onSelectNode: (node: CytoNodeData | null) => void;
    onSelectEdge: (edge: CytoEdgeData | null) => void;
  }
>(function CytoscapeGraph(
  { elements, view, isFocusedPath = false, onSelectNode, onSelectEdge },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<Core | null>(null);

  useImperativeHandle(ref, () => ({
    zoomIn: () => {
      const cy = cyRef.current;
      if (!cy) return;
      cy.zoom({
        level: cy.zoom() * 1.2,
        renderedPosition: {
          x: cy.width() / 2,
          y: cy.height() / 2,
        },
      });
    },
    zoomOut: () => {
      const cy = cyRef.current;
      if (!cy) return;
      cy.zoom({
        level: cy.zoom() / 1.2,
        renderedPosition: {
          x: cy.width() / 2,
          y: cy.height() / 2,
        },
      });
    },
    fit: () => {
      cyRef.current?.fit(undefined, 36);
    },
    resetView: () => {
      const cy = cyRef.current;
      if (!cy) return;
      cy.elements().unselect();
      cy.fit(undefined, 36);
    },
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const showEdgeLabelsByDefault =
      view === "ownership" || isFocusedPath || elements.edges.length <= 10;

    const cy = cytoscape({
      container,
      elements: [...elements.nodes, ...elements.edges],
      layout: {
        name: "breadthfirst",
        directed: true,
        padding: 48,
        spacingFactor: view === "ownership" || isFocusedPath ? 1.65 : 1.55,
        animate: false,
      },
      minZoom: 0.25,
      maxZoom: 2.5,
      wheelSensitivity: 0.2,
      style: [
        {
          selector: "node",
          style: {
            label: "data(label)",
            "font-size": 11,
            "font-weight": 600,
            color: "#172622",
            "text-valign": "bottom",
            "text-margin-y": 6,
            "text-wrap": "wrap",
            "text-max-width": "125px",
            "text-background-color": "#F6F7F4",
            "text-background-opacity": 0.85,
            "text-background-padding": "2px",
            "background-color": "#0D9488",
            "border-width": 2,
            "border-color": "#FFFFFF",
            width: 34,
            height: 34,
          },
        },
        {
          selector: "node[role = 'root']",
          style: {
            "background-color": "#123C35",
            shape: "round-rectangle",
            width: 44,
            height: 44,
            "border-color": "#5EEAD4",
            "border-width": 3,
          },
        },
        {
          selector: "node[role = 'Product']",
          style: {
            "background-color": "#0D9488",
            shape: "round-rectangle",
          },
        },
        {
          selector: "node[role = 'Subscription']",
          style: {
            "background-color": "#1D4ED8",
            shape: "hexagon",
          },
        },
        {
          selector: "node[role = 'CostItem']",
          style: {
            "background-color": "#0284C7",
            shape: "barrel",
          },
        },
        {
          selector: "node[role = 'Requirement']",
          style: {
            "background-color": "#D97706",
            shape: "diamond",
          },
        },
        {
          selector: "node[role = 'Ecosystem'], node[role = 'Protocol']",
          style: {
            "background-color": "#7C3AED",
            shape: "tag",
          },
        },
        {
          selector:
            "node[role = 'DependencyAssertion'], node[role = 'CompatibilityAssertion'], node[role = 'RequirementAssertion']",
          style: {
            "background-color": "#6D28D9",
            shape: "ellipse",
            width: 26,
            height: 26,
          },
        },
        {
          selector:
            "node[role = 'Offer'], node[role = 'Merchant'], node[role = 'PriceObservation']",
          style: {
            "background-color": "#475569",
            shape: "rectangle",
            width: 26,
            height: 26,
          },
        },
        {
          selector: "node[role = 'Source']",
          style: {
            "background-color": "#059669",
            shape: "cut-rectangle",
            width: 30,
            height: 30,
          },
        },
        {
          selector: "node:selected",
          style: {
            "border-color": "#123C35",
            "border-width": 4,
          },
        },
        {
          selector: "edge",
          style: {
            width: 2,
            "line-color": "#94A3B8",
            "target-arrow-color": "#94A3B8",
            "target-arrow-shape": "triangle",
            "curve-style": "bezier",
            label: showEdgeLabelsByDefault ? "data(label)" : "",
            "font-size": 9,
            color: "#465B54",
            "text-background-color": "#F6F7F4",
            "text-background-opacity": 0.92,
            "text-background-padding": "2px",
          },
        },
        {
          selector: "edge[relType = 'REQUIRES']",
          style: {
            "line-color": "#123C35",
            "target-arrow-color": "#123C35",
            width: 3,
          },
        },
        {
          selector: "edge[relType = 'OPTIONAL_ADDON']",
          style: {
            "line-style": "dashed",
            "line-color": "#0D9488",
            "target-arrow-color": "#0D9488",
          },
        },
        {
          selector:
            "edge[relType = 'HAS_REQUIREMENT'], edge[relType = 'HAS_REQUIREMENT_ASSERTION']",
          style: {
            "line-color": "#D97706",
            "target-arrow-color": "#D97706",
          },
        },
        {
          selector: "edge[relType = 'SUPPORTS']",
          style: {
            "line-style": "dotted",
            "line-color": "#7C3AED",
            "target-arrow-color": "#7C3AED",
          },
        },
        {
          selector: "edge[relType = 'SUPPORTED_BY']",
          style: {
            "line-style": "dashed",
            "line-color": "#059669",
            "target-arrow-color": "#059669",
          },
        },
        {
          selector: "edge.hovered, edge:selected",
          style: {
            label: "data(label)",
            width: 4,
            "line-color": "#0D9488",
            "target-arrow-color": "#0D9488",
          },
        },
      ],
    });

    cyRef.current = cy;

    cy.on("mouseover", "edge", (evt) => {
      evt.target.addClass("hovered");
    });

    cy.on("mouseout", "edge", (evt) => {
      evt.target.removeClass("hovered");
    });

    cy.on("tap", "node", (evt) => {
      onSelectEdge(null);
      onSelectNode(evt.target.data() as CytoNodeData);
    });

    cy.on("tap", "edge", (evt) => {
      onSelectNode(null);
      onSelectEdge(evt.target.data() as CytoEdgeData);
    });

    cy.on("tap", (evt) => {
      if (evt.target === cy) {
        onSelectNode(null);
        onSelectEdge(null);
      }
    });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        cy.resize();
      });
      observer.observe(container);
    }

    return () => {
      observer?.disconnect();
      cy.destroy();
      if (cyRef.current === cy) {
        cyRef.current = null;
      }
    };
  }, [elements, view, isFocusedPath, onSelectNode, onSelectEdge]);

  return (
    <div
      ref={containerRef}
      data-testid="cytoscape-canvas"
      className="h-[520px] w-full rounded-xl border border-border bg-canvas"
      aria-label="Interactive product dependency and provenance graph"
    />
  );
});
