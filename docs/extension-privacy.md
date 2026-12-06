# Extension Privacy & Security Architecture

## Minimal Production Manifest Permissions

Generated production manifest (`extension/.output/chrome-mv3/manifest.json`):

```json
{
  "manifest_version": 3,
  "name": "BeforeYouBuy — Ownership & Compatibility Companion",
  "version": "0.1.0",
  "permissions": ["activeTab", "scripting", "sidePanel", "storage"],
  "host_permissions": ["http://127.0.0.1:3000/*"],
  "action": {
    "default_title": "BeforeYouBuy — Analyze this product"
  },
  "background": {
    "service_worker": "background.js"
  },
  "side_panel": {
    "default_path": "sidepanel.html"
  }
}
```

### Permission Justification

- **`activeTab`:** Grants temporary access ONLY to the current active tab when the user clicks the BeforeYouBuy toolbar icon. Never grants passive access across arbitrary websites (`all_urls` is NOT requested).
- **`scripting`:** Injects `extract.js` strictly on-demand inside `browser.action.onClicked`; zero persistent `content_scripts` run automatically on page loads.
- **`sidePanel`:** Displays the companion UI cleanly in Chrome's Side Panel.
- **`storage`:** Stores transient capture candidates in `chrome.storage.session` between the worker and side panel; cleared on session exit and invalidated on tab navigation/switching.
- **`host_permissions` (`http://127.0.0.1:3000/*`):** Restricts network requests strictly to the local BeforeYouBuy Fastify API.

### Excluded Permissions

No `all_urls`, `tabs`, `history`, `cookies`, `webRequest`, or `clipboardRead` permissions are requested.

## Active-Tab Lifecycle & Restricted Pages

- On `chrome://`, Chrome Web Store (`chromewebstore.google.com` / `chrome.google.com/webstore`), or non-HTTP(S) URLs, capture fails closed cleanly with an explanation.
- When `browser.tabs.onUpdated` (navigation) or `browser.tabs.onActivated` (tab switch) occurs, `background.ts` marks any previous capture `stale_navigation` and prompts the user to click the toolbar icon again. Clicking inside an already-open side panel never silently expands host permissions.

## Data Minimization & Local Backend Hardening

- Only normalized product identifiers and offer price fields are extracted (never page HTML, carts, accounts, cookies, or payment details).
- HTTP(S) URLs strip fragments and tracking query parameters (`utm_*`, `fbclid`, `gclid`, etc.).
- Fastify rejects non-loopback / non-`chrome-extension://` `Origin` headers with `403 FORBIDDEN_ORIGIN`, avoids wildcard `*` CORS, enforces `Content-Type: application/json` (`415`), validates Zod bounds, and performs zero catalog writes from `POST /api/capture`.

## Publication & Scope Status

This extension is built strictly for local Developer Mode unpacked inspection and has **not** been submitted to or published on the Chrome Web Store.
