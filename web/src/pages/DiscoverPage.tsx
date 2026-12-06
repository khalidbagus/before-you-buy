import { ArrowRight, Check, Plus, Search, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { apiClient } from "../api/client";
import type { ProductListItem } from "../api/contracts";
import { ApiClientError } from "../api/errors";
import {
  EmptyPanel,
  ErrorPanel,
  LoadingPanel,
} from "../components/feedback/StatePanels";
import { ProductIllustration } from "../components/ui/ProductIllustration";
import { DataClassificationBadge } from "../components/ui/StatusBadges";
import { formatMinorCurrency } from "../lib/format-money";
import { useScenario } from "../state/scenario-context";

export function DiscoverPage() {
  const navigate = useNavigate();
  const {
    state,
    setCatalogContext,
    toggleProductSelection,
    setSelectedProductIds,
  } = useScenario();

  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    apiClient
      .listProducts(
        { productType: "camera", catalogContext: state.catalogContext },
        controller.signal
      )
      .then((res) => {
        setProducts(res.products);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof ApiClientError
            ? err.message
            : "Unable to load the security camera catalog."
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [reloadTick, state.catalogContext]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.manufacturer.toLowerCase().includes(q) ||
        p.model.toLowerCase().includes(q)
    );
  }, [products, search]);

  const startDemoComparison = () => {
    setSelectedProductIds(
      state.catalogContext === "commercial"
        ? [
            "prod-comm-ring-indoor-cam-2nd-gen",
            "prod-comm-tapo-c120",
            "prod-comm-eufycam-s330-addon",
          ]
        : ["prod-cloudcam-lite", "prod-localcam-pro"]
    );
    navigate("/compare");
  };

  const selectedSet = new Set(state.selectedProductIds);

  return (
    <div className="space-y-8 pb-24">
      <section className="rounded-2xl border border-border bg-surface p-6 sm:p-8">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-teal">
            Smart Home Security Cameras · Powered by Relate Graph Traversal
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-forest sm:text-3xl">
            The price tag is only the beginning.
          </h1>
          <p className="mt-2 text-base text-muted">
            Discover hidden ownership costs, required hardware, and compatibility
            before you buy.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={startDemoComparison}
              className="inline-flex items-center gap-2 rounded-lg bg-forest px-4 py-2.5 text-sm font-semibold text-white hover:bg-forest-hover"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>
                {state.catalogContext === "commercial"
                  ? "Compare Ring vs Tapo C120 vs eufyCam S330"
                  : "Compare CloudCam Lite vs LocalCam Pro"}
              </span>
            </button>
            <button
              type="button"
              onClick={() =>
                setCatalogContext(
                  state.catalogContext === "commercial"
                    ? "illustrative"
                    : "commercial"
                )
              }
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-canvas px-4 py-2.5 text-sm font-medium text-ink hover:border-teal"
            >
              <span>
                {state.catalogContext === "commercial"
                  ? "Switch to Illustrative Demo"
                  : "Explore Commercial US Cameras"}
              </span>
            </button>
            <Link
              to="/setup"
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-canvas px-4 py-2.5 text-sm font-medium text-ink hover:border-teal"
            >
              <span>Configure My Ecosystem</span>
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="catalog-heading" className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 id="catalog-heading" className="text-lg font-semibold text-ink">
              Security Camera Catalog
            </h2>
            <p className="text-sm text-muted">
              Select 2 to 5 cameras to compare true ownership costs and ecosystem
              compatibility.
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <label htmlFor="camera-search" className="sr-only">
              Search cameras by name, model, or manufacturer
            </label>
            <input
              id="camera-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search cameras, model, maker..."
              className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-sm text-ink placeholder:text-muted"
            />
          </div>
        </div>

        {selectionNotice && (
          <div
            role="status"
            className="rounded-lg border border-caution/40 bg-caution-bg px-4 py-2.5 text-sm text-caution-ink"
          >
            {selectionNotice}
          </div>
        )}

        {loading ? (
          <LoadingPanel label="Loading security camera catalog from Relate..." />
        ) : error ? (
          <ErrorPanel
            title="Catalog unavailable"
            message={error}
            onRetry={() => setReloadTick((t) => t + 1)}
          />
        ) : filtered.length === 0 ? (
          <EmptyPanel
            title="No matching cameras found"
            message="Try clearing your search query to view all available smart home security cameras."
            action={
              <button
                type="button"
                onClick={() => setSearch("")}
                className="rounded-lg border border-border bg-canvas px-4 py-2 text-sm font-medium text-ink hover:border-teal"
              >
                Clear search
              </button>
            }
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((product) => {
              const isSelected = selectedSet.has(product.productId);
              const price = product.lowestOfferSummary;

              return (
                <article
                  key={product.productId}
                  className={`flex flex-col justify-between rounded-xl border bg-surface p-5 transition-colors ${
                    isSelected
                      ? "border-teal ring-1 ring-teal"
                      : "border-border"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <ProductIllustration
                        productType={product.productType}
                        variant={product.variant}
                      />
                      <DataClassificationBadge
                        classification={product.dataClassification}
                      />
                    </div>

                    <h3 className="mt-3 text-base font-semibold text-ink">
                      <Link
                        to={`/products/${product.productId}`}
                        className="hover:text-teal hover:underline"
                      >
                        {product.name}
                      </Link>
                    </h3>
                    <p className="text-xs text-muted">
                      {product.manufacturer} · {product.model}
                      {product.variant ? ` (${product.variant})` : ""}
                    </p>

                    <div className="mt-4 border-t border-border pt-3">
                      <p className="text-xs text-muted">Advertised price</p>
                      {price ? (
                        <p className="mt-0.5 text-xl font-bold tabular-nums text-forest">
                          {formatMinorCurrency(price.amountMinor, price.currency)}
                        </p>
                      ) : (
                        <p className="mt-0.5 text-sm font-medium text-caution-ink">
                          Price unavailable
                        </p>
                      )}
                      {price && (
                        <p className="text-[11px] text-muted">
                          {product.catalogContext === "commercial"
                            ? `Reference price (${price.merchantName}) · availability unverified · excl. required dependencies`
                            : `via ${price.merchantName} · excl. required dependencies`}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const res = toggleProductSelection(product.productId);
                        setSelectionNotice(res.message ?? null);
                      }}
                      aria-pressed={isSelected}
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${
                        isSelected
                          ? "bg-teal-soft text-forest hover:bg-teal-soft/80"
                          : "bg-forest text-white hover:bg-forest-hover"
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Selected</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Compare</span>
                        </>
                      )}
                    </button>

                    <Link
                      to={`/products/${product.productId}`}
                      className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-ink hover:bg-canvas"
                    >
                      Details
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {state.selectedProductIds.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface/95 px-4 py-3 shadow-lg">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <span className="font-semibold text-forest">
                {state.selectedProductIds.length} selected
              </span>{" "}
              <span className="text-muted">
                (2–5 required to compare) · {state.horizonMonths}-month horizon
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedProductIds([]);
                  setSelectionNotice(null);
                }}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted hover:text-ink"
              >
                Clear selection
              </button>
              <Link
                to="/compare"
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold ${
                  state.selectedProductIds.length >= 2
                    ? "bg-forest text-white hover:bg-forest-hover"
                    : "border border-border bg-canvas text-muted"
                }`}
              >
                <span>Open Comparison</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
