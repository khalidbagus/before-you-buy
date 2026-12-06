# Product Capture Pipeline (`extension/src/capture/`)

## Extraction Precedence

1. **Schema.org JSON-LD (`<script type="application/ld+json">`):**
   - Bounded to max `10` scripts, max `100,000` characters per script, max depth `16`.
   - Parses with strict `JSON.parse` (no `eval()`). Malformed JSON emits `MALFORMED_JSON_LD` and degrades cleanly to DOM fallback.
   - Handles single `Product` objects, top-level JSON arrays, `@graph` collections with internal `@id` references, `Brand`/`Organization` objects, nested or multiple `Offer`s, `ProductGroup` variants, and `AggregateOffer`.
2. **Conservative DOM Fallback (`dom-fallback.ts`):**
   - Extracts `[data-product-title]` / `h1` / `og:title`, `product:brand` / `[data-brand]`, `product:model` / `[data-model]`, and `[data-product-price]` / `[data-testid="product-price"]` / `[itemprop="price"]`.
   - Explicitly skips `<del>`, `<s>`, `<strike>`, `<aside>`, `.was-price`, `.installment`, `.shipping`, and `.related` containers so promotional strikethroughs, monthly payment text, shipping charges, and cross-sell mounts are not mistaken for product prices.

## Monetary Normalization & Ambiguity

- `normalize-price.ts` parses decimal strings using integer digit scaling rather than floating-point multiplication, preventing IEEE-754 rounding drift.
- Rejects negative numbers, unsafe integers (`> 100_000_000`), ambiguous ranges (`$79 - $99`), and unconfirmed currencies.
- When `ProductGroup`, `AggregateOffer`, or multiple merchant offers are detected, `extract-product.ts` flags ambiguity and withholds an auto-selected price until the user explicitly selects a variant or offer in the side panel review card.

## Provenance Distinction & Security Hardening (M6.1)

- Each candidate tracks `extractionMethod` (`"json_ld" | "dom" | "manual"`), per-field `fieldSources`, and `userEditedFields`. User confirmation triggers read-only resolution against Relate (`POST /api/capture`) and never promotes captured values into curated catalog facts.
- **Server-Side Offer Binding:** `POST /api/capture` returns a short-lived `captureToken` bound to `allowedProductIds`, `amountMinor`, and `currency`. `POST /api/analyze` rejects cross-product overrides (`400 CAPTURED_OFFER_PRODUCT_MISMATCH`) or modified amounts (`400 CAPTURED_OFFER_TAMPERED`).
- **Stale Edit Invalidation & Ambiguity Blocking:** Editing product identity fields strips stale hidden `mpn`/`gtin`/`sku` metadata and clears prior results until re-confirmed. `Confirm & Analyze` stays disabled on ambiguous `ProductGroup` / `AggregateOffer` captures until a variant or offer is explicitly chosen.
- **Origin/Host Policy & CLI Requests:** The Fastify local API validates loopback `Host` headers (`127.0.0.1`, `localhost`, `[::1]`, returning `403 FORBIDDEN_HOST` otherwise) and restricts browser `Origin` headers to loopback origins and `chrome-extension://<id>` (optionally constrained via `ALLOWED_EXTENSION_ORIGINS`). Direct local CLI/Node requests that omit an `Origin` header remain permitted over loopback when bound to a valid loopback `Host`.

## Manual Chrome Toolbar / `activeTab` Checklist (Native Browser Gesture)

While Chromium E2E verifies that `chrome.scripting.executeScript` is denied on `http://localhost:3000/*` without a native toolbar gesture (outside `host_permissions: ["http://127.0.0.1:3000/*"]`), OS-level toolbar button invocation can also be verified manually in Chrome Desktop:
1. Build with `npm run build && npm run build:extension` and start `npm start`.
2. Open `chrome://extensions`, enable Developer mode, and load `extension/.output/chrome-mv3`.
3. Pin **BeforeYouBuy** in the Chrome toolbar and open `http://localhost:3000/fixtures/retailers/ring-indoor-cam-2nd-gen.html` (or a live supported page).
4. Click the native **BeforeYouBuy** toolbar icon to trigger `chrome.action.onClicked`, open the native Side Panel, and grant temporary `activeTab` access for that tab.
5. Confirm the Side Panel displays the extracted fields, blocks confirmation until any variant picker is resolved, and collapses into a compact summary card after clicking **Confirm & Analyze**.
