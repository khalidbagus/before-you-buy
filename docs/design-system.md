# BeforeYouBuy Design System

## Design Philosophy

BeforeYouBuy uses a **calm, surface-first Swiss-editorial aesthetic** designed to highlight financial clarity, dependency transparency, and graph provenance without decorative clutter or exaggerated marketing claims.

## Color Tokens (`web/src/styles/globals.css`)

| Token | Hex | Usage |
| --- | --- | --- |
| `--color-canvas` | `#F6F7F4` | App background canvas |
| `--color-surface` | `#FFFFFF` | Card, modal, table, and header surfaces |
| `--color-border` | `#DCE4DF` | Crisp 1px structural dividers and card frames |
| `--color-ink` | `#172622` | Primary headings and body copy |
| `--color-ink-muted` / `--color-muted` | `#465B54` | Secondary labels and metadata (>= 4.5:1 on white/canvas) |
| `--color-forest` | `#123C35` | Primary action buttons and deep accent headings |
| `--color-forest-hover` | `#0E2F2A` | Primary button hover state |
| `--color-teal` | `#0D9488` | Interactive accents, active links, graph root edges |
| `--color-teal-hover` | `#0F766E` | Teal button hover state |
| `--color-teal-soft` | `#E6F6F4` | Selected product states and info tints |
| `--color-emerald` / `--color-compat-ink` | `#166534` | `Compatible`, `Ready`, `Satisfied`, and savings indicators |
| `--color-emerald-soft` / `--color-compat-bg` | `#DCFCE7` | Positive status badge surfaces |
| `--color-amber` / `--color-caution-ink` | `#92400E` | `Unknown`, `Incomplete`, `Partially Satisfied`, caution notices |
| `--color-amber-soft` / `--color-caution-bg` | `#FEF3C7` | Caution badge surfaces and synthetic disclosure banner |
| `--color-rose` / `--color-danger-ink` | `#B91C1C` / `#991B1B` | `Incompatible`, `Not Ready`, `Unsatisfied`, explicit absent actions |
| `--color-danger-bg` | `#FEE2E2` | Negative status badge surfaces |

## Typography & Numeric Presentation

- **UI Font:** `"Inter", "Segoe UI", system-ui, -apple-system, sans-serif`
- **Tabular Numerals:** Currency headlines, cost breakdowns, and comparison totals use `tabular-nums` / `font-mono` so columns align vertically.

## Accessibility & Responsiveness

- **Focus Rings:** Global `:focus-visible` rule with `2px solid #0D9488` and `2px` offset.
- **Dialog Management:** `EvidenceDrawer` sets `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, focuses its Close control on open, closes on `Escape` or backdrop click, and restores focus to its trigger element on close.
- **Reduced Motion:** Global `@media (prefers-reduced-motion: reduce)` suppresses motion transitions.
- **Mobile First Integrity:** Tested at `390x844` and `1440x900` viewports with zero horizontal overflow (`scrollWidth <= innerWidth + 1`).

## Trust & Honesty Conventions

- Persistent top banner disclosing **Synthetic Illustrative Catalog (v1.1.0)** across every page (and unverified capture status in the Chrome extension side panel).
- Consumer-friendly financial insight headlines and comparison rankings use formatted minor-unit currency (`$129`, `$367`) derived strictly from structured backend fields—never raw `"minor units"` strings or arbitrary labels.
- Mobile-first Compare view (`390x844` and `375x667`) prioritizes ownership horizon, setup summary, **What this means for your purchase**, and side-by-side result cards above collapsible advanced settings.
- Zero ungrounded product rankings ("Best camera" is never shown); rankings mirror backend structured fields, including ties and unresolved exclusions.
- Source URLs validated with `isSafeHttpUrl`; `null` URLs render explicit synthetic-fixture provenance text rather than fake dead links.
