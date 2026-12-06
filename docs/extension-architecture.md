# BeforeYouBuy Chrome Extension Architecture (`extension/`)

## Overview

The BeforeYouBuy browser extension is a Chrome **Manifest V3** companion built with **WXT** (`wxt@0.21.5`) and **React 19** (`@wxt-dev/module-react@1.2.2`). It brings Relate-powered Total Cost of Ownership and compatibility analysis directly into the user's Chrome Side Panel without duplicating any cost math or compatibility logic inside the extension.

## WXT Entrypoints & Source Layout

```text
extension/
├── wxt.config.ts               # Minimal MV3 manifest (activeTab, scripting, sidePanel, storage)
├── tsconfig.json               # Extends .wxt/tsconfig.json with react-jsx + strict TS
├── public/icons/               # 16px, 48px, 128px PNG icons
├── entrypoints/
│   ├── background.ts           # MV3 service worker (action.onClicked, sidePanel.open, activeTab stale guard)
│   ├── extract.ts              # Unlisted on-demand capture script injected ONLY via chrome.scripting.executeScript
│   └── sidepanel/
│       ├── index.html
│       ├── main.tsx
│       ├── styles.css
│       └── App.tsx             # Review -> Match Confirmation -> Relate TCO & Compatibility -> Deep Links
└── src/
    ├── api/client.ts           # Fixed http://127.0.0.1:3000 REST client with AbortController
    ├── state/session.ts        # CaptureSessionState stored in chrome.storage.session
    └── capture/
        ├── normalize-price.ts  # Exact decimal string scaling -> safe integer minor units
        ├── json-ld.ts          # Bounded Schema.org JSON-LD & @graph parser (no eval)
        ├── dom-fallback.ts     # Conservative fallback skipping <del>, installments & shipping
        └── extract-product.ts  # Page capture pipeline & URL sanitizer
```

## Invocation & Message Lifecycle

1. User navigates to a product page and clicks the **BeforeYouBuy** toolbar action (`chrome.action.onClicked`).
2. `background.ts` opens the Chrome Side Panel (`browser.sidePanel.open({ windowId })`) immediately inside the user gesture callback.
3. If the URL is restricted (`chrome://`, Chrome Web Store, non-HTTP(S)), `background.ts` stores `status: "restricted"` in `chrome.storage.session` and displays recovery instructions.
4. On valid HTTP(S) tabs, `background.ts` injects `extract.js` on-demand via `browser.scripting.executeScript({ target: { tabId }, files: ["extract.js"] })`.
5. `extract.ts` runs `extractProductFromDocument(document, window.location.href)` cleanly and sends `{ type: "BYB_EXTRACTION_RESULT", payload }` back to `background.ts`, which writes `chrome.storage.session`.
6. Side panel reads `CaptureSessionState`, renders editable **Capture Review** fields, and transmits nothing until the user explicitly clicks **Confirm & Analyze**.
7. If the user switches tabs (`tabs.onActivated`) or navigates (`tabs.onUpdated`), `background.ts` marks the session `stale_navigation` and prompts the user to click the toolbar icon again.
8. Extension `session` & selected example setup remain scoped cleanly to the extension origin and do not overwrite web-app `sessionStorage`.
