# BeforeYouBuy — REST API Contract (M3)

Base URL (default development binding): `http://127.0.0.1:3000`  
Data Notice: All catalog records in M3 carry `dataClassification: "illustrative"` unless verified sources are ingested in a future milestone.

---

## Error Contract

All non-2xx errors return:

```json
{
  "error": {
    "code": "PRODUCT_NOT_FOUND",
    "message": "Product 'missing-id' does not exist.",
    "details": []
  }
}
```

| HTTP Status | Error Codes | Meaning |
|---|---|---|
| `400` | `VALIDATION_ERROR`, `BAD_REQUEST`, `OFFER_PRODUCT_MISMATCH`, `CONFLICTING_SETUP_INPUT`, `MIXED_CATALOG_CONTEXT`, `CAPTURE_TOKEN_INVALID`, `CAPTURED_OFFER_PRODUCT_MISMATCH`, `CAPTURED_OFFER_TAMPERED` | Malformed JSON, invalid horizon (`1..60`), invalid comparison size (`2..5`), invalid `maxDepth` (`1..5`), mixed illustrative/commercial comparison, expired/tampered `captureToken`, or captured offer bound to another product |
| `403` | `FORBIDDEN_HOST`, `FORBIDDEN_ORIGIN` | Non-loopback `Host` header (DNS rebinding guard) or disallowed cross-origin browser `Origin` |
| `404` | `PRODUCT_NOT_FOUND`, `OFFER_NOT_FOUND`, `SETUP_NOT_FOUND`, `INTEGRATION_TARGET_NOT_FOUND` | Requested entity or integration target does not exist in Relate |
| `503` | `DATABASE_UNAVAILABLE` / health `unavailable` | Relate database readiness check failed |
| `500` | `INTERNAL_ERROR` | Unexpected internal error (sanitized; never leaks Relate internals or stack traces) |

> **Important:** An incomplete financial estimate (`status: "incomplete"` or `"currency_mismatch"`) is a valid business outcome and returns **HTTP `200`**.

---

## Endpoints

### `GET /health`
Returns `200` `{ "status": "ok", "database": "ready" }` or `503` `{ "status": "unavailable", "database": "unavailable" }`.

### `GET /api/products`
Query parameters (optional):
- `productType`: `"camera" | "hub" | "accessory" | "storage_device"`
- `category`: string (e.g. `"smart_home_security_camera"`)
- `catalogContext`: `"illustrative" | "commercial"` (defaults to `"illustrative"`)

Returns `{ count, filters, products }`. Each product includes an additive `lowestOfferSummary` (`{ offerId, amountMinor, currency, merchantName, observationId, observedAt, dataClassification } | null`) resolved in a single Relate query using lowest-price + `offerId` tie-breaking on eligible `in_stock` offers.

### `GET /api/products/:productId`
Returns `{ product, offers, requirements, directAndTransitiveMandatoryDependencies, optionalAddons, subscriptions, evidence }`.

### `GET /api/products/:productId/graph?maxDepth=5&view=all`
Query parameters:
- `maxDepth`: integer `1..5` (default `5`)
- `view`: `"all" | "ownership" | "compatibility" | "evidence"` (default `"all"`)

Returns `{ productId, maxDepth, view, dataClassification, nodes, relationships }`, where every relationship's `startElementId` and `endElementId` corresponds to an element in `nodes`. In `evidence` and `all` views, mandatory downstream products' `RequirementAssertion -> Requirement` paths (e.g., `prod-matter-bridge -> ra-mb-ethernet -> req-ethernet-port`) and `SUPPORTED_BY -> Source` nodes are included.

### Static SPA Serving (Production)
When `web/dist/` exists, `GET /*` serves static assets and falls back to `web/dist/index.html` for client-side SPA routes (`/`, `/compare`, `/explore`, `/setup`, `/products/:productId`), while returning structured JSON `404` for `/api/*`, `/health`, and requests with missing file extensions (`/assets/missing.js`).

### `GET /api/setups/:setupId`
Returns `{ setup, ownedProducts, capabilities, ecosystems, protocols }`.

### `GET /api/setup-options`
Accepts optional `?catalogContext=illustrative|commercial` (default `"illustrative"`) and returns context-isolated catalog hubs/accessories, ecosystems, protocols, requirements, typed `capabilityInputs`, `supportedIntegrationFeatureScopes`, and `seededSetups`.

### `POST /api/compatibility`
Evaluates technical compatibility, multi-hop inherited requirements, and modeled operational readiness independently of TCO. Accepts `productId`, `setupId` OR `customSetup`, `integrations[]`, `region`, `asOf`, `analysisMode`, `usageScenario`, and `productFirmwareVersion`. Returns HTTP `200` for `compatible`, `incompatible`, `unknown`, and `not_ready`.

### `POST /api/capture`
Controlled non-mutating capture preview and canonical product identity resolution for the M6 browser extension:
- Requires `Content-Type: application/json` (returns `415 UNSUPPORTED_MEDIA_TYPE` otherwise).
- Restricts cross-origin browser access strictly to loopback (`127.0.0.1` / `localhost`) and `chrome-extension://<id>` origins (never wildcard `*`; returns `403 FORBIDDEN_ORIGIN` for other origins).
- Validates bounded `productCaptureCandidateSchema` (`pageUrl`, `capturedAt`, `extractionMethod`, `product`, `offer`, `fieldSources`, `userEditedFields`, `warnings`). Rejects non-HTTP(S) `pageUrl` with `400 INVALID_CAPTURE_URL`.
- Resolves canonical candidates directly from Relate (`repo.listProductIdentityRecords()`) without mutating catalog nodes or assertions. Returns `matchStatus` (`"exact_match" | "possible_match" | "unmatched"`), `matchedProductId`, `matchReasons`, `candidates`, `capturedOffer` (`provenance: "captured_listing"`, `verified: false`), `captureMetadata`, `analysisAvailable`, `warnings`, and `explanation`.

### `GET /fixtures/retailers/:slug`
Read-only HTML endpoint serving curated synthetic retailer fixtures from `tests/fixtures/retailers/` (validated `^[a-z0-9-]+\.html$`, no path traversal) for reproducible extension extraction and end-to-end verification.

### `POST /api/analyze`
Request body:
```json
{
  "productId": "prod-cloudcam-lite",
  "offerId": "offer-ccl-homedirect",
  "setupId": "setup-demo-home",
  "horizonMonths": 36,
  "currency": "USD",
  "region": "US",
  "asOf": "2026-12-05T12:00:00Z",
  "analysisMode": "illustrative",
  "usageScenario": {
    "installationEnvironment": "indoor"
  }
}
```
Required: `productId`, `horizonMonths` (`1..60`).  
Optional `capturedRootOffer`: request-scoped captured root product purchase price override (`amountMinor`, `currency`, `sellerName`, `pageUrl`, `capturedAt`, `extractionMethod`, `userEdited`). Overrides **root purchase price only** without modifying downstream dependencies/subscriptions or writing to Relate, returning `capturedRootOfferApplied` alongside `catalogLowestAmountMinor`.  
Returns baseline & incremental `OwnershipEstimate`s, itemized `costBreakdown`, `applicableDependencyPaths`, `optionalAddons`, `evidence`, `unknownCosts`, `warnings`, `assumptions`, and `coverage`.

### `POST /api/compare`
Request body:
```json
{
  "products": ["prod-cloudcam-lite", "prod-localcam-pro"],
  "setupId": "setup-demo-home",
  "horizonMonths": 36,
  "currency": "USD",
  "asOf": "2026-12-05T12:00:00Z"
}
```
`products` accepts 2–5 items (`string` productId or `{ productId, offerId? }`).  
Uses one shared `asOf` across all products, ranks only `complete` estimates in `baselineRanking` and `incrementalRanking`, exposes ties, and lists unresolved alternatives under `excluded` with `hasUnresolvedAlternatives: true` and `unconditionalLowestProductId: null`.
