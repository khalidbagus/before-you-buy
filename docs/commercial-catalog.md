# Commercial US Camera Catalog & Evidence Ledger

BeforeYouBuy M6.1 introduces a verified commercial US-market catalog slice alongside the existing illustrative demonstration catalog, demonstrating real-world pricing, feature-dependent recurring costs, mandatory hub dependencies, and existing-equipment savings inside the exact same Relate graph architecture.

## Catalog Scope & Non-Fabrication Policy

- **Region & Currency:** United States (`US`), US Dollars (`USD`), stored exclusively as integer minor currency units (`cents`).
- **Verification Snapshot Date:** `2026-12-05T00:00:00Z`.
- **Freshness Policy:** Commercial prices are classified `dataClassification: "verified"` and enforce a strict 30-day freshness window (`verifiedMaxAgeDays = 30`). Commercial analyses never bypass expiration with synthetic illustrative clock rules.
- **Explicit Unknowns Policy:** Unverified third-party promotional discounts, SanDisk dynamic-cart pricing, and eufyCam S330 standalone cloud subscription tiers are explicitly recorded as unknown rather than estimated or fabricated.

## Curated Commercial Models (`catalogContext: "commercial"`)

| Product ID | Name | Model / MPN | Official US MSRP | Primary Official Sources | Key Graph Ownership Finding |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `prod-comm-ring-indoor-cam-2nd-gen` | Ring Indoor Cam (2nd Gen) | Indoor Cam (2nd Gen) | `$59.99` (`5999`) | `ring.com/products/mini-indoor-security-camera-plug-in`, `ring.com/plans` | Live view is `$59.99` total; `recorded_event_history` requires **Ring Home Basic** (`$4.99/mo`, `$239.63` over 36m). Local-only recording is **Unsupported**. |
| `prod-comm-tapo-c120` | TP-Link Tapo C120 | Tapo C120 | `$39.99` (`3999`) | `tapo.com/us/product/smart-camera/tapo-c120/`, `tp-link.com/us/tapocare/` | Live view is `$39.99` total; `recorded_event_history` selects **either** verified local microSD (`Samsung 128GB PRO Endurance MB-MJ128KA/AM` `$76.99` -> `$116.98` total, or `$39.99` if owned) **or** optional **Tapo Care Basic** (`$3.49/mo` -> `$165.63` over 36m) without double-charging. |
| `prod-comm-eufycam-s330-addon` | eufyCam S330 (eufyCam 3) Add-on Camera | T81601W1 | `$219.99` (`21999`) | `eufy.com/products/t81601w1`, `eufy.com/products/t80301d1` | Unconditionally requires **eufy HomeBase 3 (S380 / T80301D1)** (`$149.99` -> `$369.98` baseline). Existing HomeBase 3 owners pay `$219.99` (`$149.99` savings), with 16 GB built-in local storage included (`$0/mo` recurring). Standalone cloud subscription pricing is explicitly `unknown`. |

## Strict Catalog Isolation (`illustrative` vs. `commercial`)

- Every product, offer, subscription, assertion, and `UserSetup` is tagged with `catalogContext: "illustrative" | "commercial"`.
- `GET /api/products` and `GET /api/setup-options` default to `illustrative` when `catalogContext` is omitted, and filter strictly by context when `catalogContext=commercial` is requested.
- `POST /api/compare` rejects mixed illustrative + commercial comparisons with HTTP `400 MIXED_CATALOG_CONTEXT`.
- `npm run seed:catalog` and `npm run verify:catalog` manage and verify the illustrative subgraph (`109` nodes, `218` relationships, `14` constraints); `npm run seed:commercial` and `npm run verify:commercial` manage and verify the commercial subgraph independently.
