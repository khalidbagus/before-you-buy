# Commercial US Demo Walkthrough (Web & Extension)

Follow this quick walkthrough to demonstrate M6.1 commercial ownership intelligence end-to-end.

## 1. Seed & Verify Both Catalogs

```bash
npm run seed:catalog
npm run verify:catalog
npm run seed:commercial
npm run verify:commercial
npm run build
npm run build:extension
npm start
```

## 2. Web Application Walkthrough (`http://127.0.0.1:3000`)

1. **Discover & Switch Catalog:** Click **`Commercial (US)`** in the header switcher. Confirm the top disclosure switches to **"Commercial US snapshot (USD)"** and lists the 3 commercial cameras (**Ring Indoor Cam (2nd Gen)**, **TP-Link Tapo C120**, **eufyCam S330 Add-on Camera**).
2. **Feature-Based Comparison (`/compare`):** Click **"Compare Ring vs Tapo C120 vs eufyCam S330"**:
   - Switch to **Live viewing only**: Ring = `$59.99`, Tapo C120 = `$39.99`, eufyCam S330 Add-on = `$369.98` (requires HomeBase 3).
   - Switch to **Review recorded events** + **Local storage**: Ring reports **Unsupported**, Tapo C120 = `$116.98` (includes Samsung 128GB PRO Endurance microSDXC), eufyCam S330 = `$369.98` (16 GB HomeBase 3 storage included).
   - Switch to **Cloud storage**: Ring = `$239.63` (36m Ring Home Basic), Tapo C120 = `$165.63` (36m Tapo Care Basic, zero microSD double-charge), eufyCam S330 reports **Unknown**.
3. **Existing Equipment Savings (`/setup?catalog=commercial`):** Select **"Existing eufy HomeBase 3 Owner"**, then view `/products/prod-comm-eufycam-s330-addon?catalog=commercial`. Baseline shows `$369.98` while Personal shows `$219.99` (`$149.99` saved), while HomeBase 3 router Ethernet readiness still applies.
4. **Graph Explorer & Evidence (`/explore?productId=prod-comm-eufycam-s330-addon&catalog=commercial`):** Inspect Relate traversal edges and open any Evidence drawer to verify clickable `https://` official manufacturer links.

## 3. Chrome Extension Side Panel Walkthrough

1. Load unpacked `extension/.output/chrome-mv3` in `chrome://extensions/`.
2. Open sanitized local commercial snapshots (`http://127.0.0.1:3000/fixtures/retailers/ring-indoor-cam-2nd-gen.html`, `tapo-c120.html`, `eufycam-s330-addon.html`) or supported retail pages.
3. Click the BeforeYouBuy toolbar icon, review the captured metadata, and click **Confirm & Analyze** to view the collapsed summary card, feature-goal switcher, HomeBase 3 setup savings, and deep links back into the commercial web view.
