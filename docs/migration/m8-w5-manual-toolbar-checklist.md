# M8-W5 Manual Headed-Chrome Verification Checklist (Phase F2 & F3)

Use this checklist in interactive headed Google Chrome to verify the two items that cannot be synthesized in headless Playwright:

## 1. Physical Toolbar Icon Invocation (Gate #24 / Criterion #45)
1. Run `npm run build:extension` (or extract `artifacts/release-candidate/beforeyoubuy-chrome-mv3.zip`).
2. Open `chrome://extensions/`, enable **Developer mode**, click **Load unpacked**, and select `extension/.output/chrome-mv3`.
3. Confirm NO host permissions are listed for `127.0.0.1:3000`.
4. Serve the static website or synthetic fixture (`tests/fixtures/retailers/cloudcam-lite-promo-75.html`) via any static HTTP server (with Fastify stopped).
5. **Click the BeforeYouBuy toolbar icon** directly in Chrome's toolbar.
6. Verify:
   - [ ] Native Chrome Side Panel opens immediately.
   - [ ] Side Panel pill reaches `Powered by Relate WASM` and `Temporary local graph`.
   - [ ] Extracted metadata hydrates `CloudCam Lite` (`$75`).
   - [ ] Clicking **Confirm & Analyze** produces `$402` (`$363` with `Demo Smart Apartment`), and **Explain cost** displays `$402.00`.
   - [ ] Navigating the tab to another URL transitions the Side Panel to `stale_navigation` and clears old analysis/advisor results.

## 2. Live Supported-Retailer Capture Spot-Check (Gate #25 / Criterion #46)
1. Navigate to an official product page for a modeled commercial camera (e.g., Ring Indoor Cam 2nd Gen, TP-Link Tapo C120, or eufyCam S330).
2. Respect any CAPTCHA/bot gate (do not bypass).
3. Click the **BeforeYouBuy** toolbar icon and record:
   - Page URL, timestamp, extracted title/model, price/currency (if structured JSON-LD/DOM provides it), match status, and side-panel output.
