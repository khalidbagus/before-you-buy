import {
  Compass,
  GitBranch,
  Menu,
  Scale,
  Settings2,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { NavLink } from "react-router";
import { formatSetupDisplayName } from "../../lib/labels";
import { useRuntime } from "../../state/runtime-context";
import { useScenario } from "../../state/scenario-context";
import { EvidenceDrawer } from "../evidence/EvidenceDrawer";

export function BrandLogo() {
  return (
    <svg
      viewBox="0 0 32 32"
      className="h-8 w-8 shrink-0"
      fill="none"
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" fill="#123C35" />
      <line
        x1="9"
        y1="21"
        x2="15"
        y2="11"
        stroke="#0D9488"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <line
        x1="15"
        y1="11"
        x2="23"
        y2="15"
        stroke="#0D9488"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="9" cy="21" r="3" fill="#FFFFFF" />
      <circle cx="15" cy="11" r="3.2" fill="#5EEAD4" />
      <circle cx="23" cy="15" r="4.5" fill="#0D9488" />
      <path
        d="M21 15l1.3 1.4 2.5-2.7"
        stroke="#FFFFFF"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { state, setCatalogContext } = useScenario();
  const runtime = useRuntime();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { to: "/", label: "Discover", icon: Compass, end: true },
    {
      to: "/compare",
      label: "Compare",
      icon: Scale,
      badge: state.selectedProductIds.length,
    },
    { to: "/explore", label: "Graph Explorer", icon: GitBranch },
    { to: "/setup", label: "My Ecosystem", icon: Settings2 },
  ];

  const setupSummary = formatSetupDisplayName(
    state.selectedSetupId,
    state.setupMode,
    state.customSetup.name
  );

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <div
        data-testid="catalog-disclosure-banner"
        className={`border-b border-border px-4 py-1.5 text-center text-xs ${
          state.catalogContext === "commercial"
            ? "bg-emerald-950 text-emerald-50"
            : "bg-forest text-white"
        }`}
      >
        {state.catalogContext === "commercial"
          ? "Commercial US snapshot (USD) — manufacturer/retailer prices observed Dec 5, 2026; coverage limited to curated models."
          : "Illustrative catalog — products, prices and compatibility claims are demonstration data."}
      </div>

      <header className="sticky top-0 z-30 border-b border-border bg-surface">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <NavLink to="/" className="flex items-center gap-2.5">
            <BrandLogo />
            <div>
              <span className="block text-base font-bold leading-tight text-forest">
                BeforeYouBuy
              </span>
              <span className="block text-[11px] text-muted">
                Know what you&apos;re really buying.
              </span>
            </div>
          </NavLink>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 md:flex"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-teal-soft text-forest"
                        : "text-muted hover:bg-canvas hover:text-ink"
                    }`
                  }
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <span className="rounded-full bg-forest px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                      {item.badge}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <div
              className="inline-flex rounded-lg border border-border bg-canvas p-0.5"
              role="group"
              aria-label="Catalog context"
            >
              <button
                type="button"
                data-testid="catalog-switcher-illustrative"
                aria-pressed={state.catalogContext === "illustrative"}
                onClick={() => setCatalogContext("illustrative")}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold ${
                  state.catalogContext === "illustrative"
                    ? "bg-forest text-white"
                    : "text-muted hover:text-ink"
                }`}
              >
                Illustrative Demo
              </button>
              <button
                type="button"
                data-testid="catalog-switcher-commercial"
                aria-pressed={state.catalogContext === "commercial"}
                onClick={() => setCatalogContext("commercial")}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold ${
                  state.catalogContext === "commercial"
                    ? "bg-forest text-white"
                    : "text-muted hover:text-ink"
                }`}
              >
                Commercial (US)
              </button>
            </div>
            <NavLink
              to="/setup"
              title={`${setupSummary} · ${state.horizonMonths}m`}
              className="max-w-[200px] truncate whitespace-nowrap rounded-lg border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-muted hover:border-teal hover:text-ink"
            >
              {setupSummary} · {state.horizonMonths}m
            </NavLink>
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            className="inline-flex items-center justify-center rounded-lg border border-border p-2 text-ink md:hidden"
          >
            {mobileOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>

        {mobileOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-border bg-surface px-4 py-3 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium ${
                        isActive
                          ? "bg-teal-soft text-forest"
                          : "text-muted hover:bg-canvas hover:text-ink"
                      }`
                    }
                  >
                    <span className="inline-flex items-center gap-2">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {item.label}
                    </span>
                    {item.badge !== undefined && (
                      <span className="rounded-full bg-forest px-2 py-0.5 text-xs font-semibold tabular-nums text-white">
                        {item.badge}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {runtime.transportMode === "worker" &&
          runtime.stage === "ready" &&
          runtime.status?.fallbackUsed &&
          runtime.status.storageMode === "memory" && (
            <div
              data-testid="memory-fallback-banner"
              role="status"
              className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950"
            >
              <strong>Temporary in-memory graph active:</strong> Persistent browser
              storage (OPFS) is unavailable or locked by another tab (
              {runtime.status.fallbackReason ?? "lock active"}). Data works
              normally for this tab and resets when closed.
            </div>
          )}
        {children}
      </main>

      <footer className="border-t border-border bg-surface px-4 py-4 text-xs text-muted sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <span>
            BeforeYouBuy — Graph-powered ownership &amp; compatibility intelligence
            via Relate by Neo4j.
          </span>
          <div className="flex flex-wrap items-center gap-3">
            {runtime.transportMode === "worker" && (
              <span
                data-testid="runtime-status-pill"
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-2.5 py-0.5 text-[11px] font-medium text-ink"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    runtime.stage === "ready"
                      ? runtime.status?.storageMode === "opfs"
                        ? "bg-emerald-600"
                        : "bg-amber-500"
                      : runtime.stage === "failed"
                        ? "bg-red-600"
                        : "bg-teal"
                  }`}
                />
                <span>
                  Powered by Relate WASM{" "}
                  {runtime.status?.engineVersion ?? "1.5.0"} ·{" "}
                  {runtime.stage === "ready"
                    ? runtime.status?.storageMode === "opfs"
                      ? "Persistent OPFS"
                      : "Temporary memory"
                    : runtime.stage === "failed"
                      ? "Runtime unavailable"
                      : "Initializing"}
                  {runtime.catalogStats
                    ? ` · ${runtime.catalogStats.productCount} products`
                    : ""}
                  {runtime.status?.schemaVersion
                    ? ` · Schema ${runtime.status.schemaVersion}`
                    : ""}
                </span>
              </span>
            )}
            <span>
              {state.catalogContext === "commercial"
                ? "Commercial US catalog v1.0.0 · Verified integer-minor-unit pricing"
                : "Illustrative catalog v1.1.0 · Deterministic integer-minor-unit pricing"}
            </span>
          </div>
        </div>
      </footer>

      <EvidenceDrawer />
    </div>
  );
}
