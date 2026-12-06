# BeforeYouBuy — User Ecosystem & Setup Model (M4)

## 1. Setup Input Modes

Endpoints (`/api/compatibility`, `/api/analyze`, `/api/compare`) accept **either**:
1. `setupId`: references a persisted `UserSetup` node (`setup-demo-home`, `setup-no-hub-home`).
2. `customSetup`: request-scoped, unauthenticated custom environment JSON.

Supplying both `setupId` and `customSetup` is rejected with HTTP `400` (`VALIDATION_ERROR` / `CONFLICTING_SETUP_INPUT`).

## 2. Open-World Semantics

- **Omitted capabilities stay `"unknown"`:** Reporting `wifiBands: ["5 GHz"]` without mentioning `"2.4 GHz"` yields `"unknown"`, not `"unsatisfied"`.
- **Explicit absence:** Use `capabilities.explicitlyUnsupported` (e.g. `["wifi_band:2.4 GHz"]`), `ethernetAvailable: false`, `ethernetPorts: 0`, or `explicitlyAbsentProductIds` to establish confirmed absence.
- **Inventory completeness:** `inventoryComplete: false` (default) treats missing hub IDs as `"unknown"` ownership; `inventoryComplete: true` treats unlisted products as confirmed absent (`"not_ready"`).

## 3. Shared Context Across TCO & Compatibility

`buildSharedAnalysisContext` normalizes the setup once and evaluates dependency paths once so `OwnershipAnalysisService` and `CompatibilityAnalysisService` always agree on owned hardware quantities (`prod-proprietary-hub`), condition verdicts, and `asOf`.

## 4. Requested Integrations

```json
{
  "targetId": "eco-google-home",
  "targetKind": "Ecosystem",
  "featureScope": "voice_and_live_view",
  "mandatory": true
}
```

Mandatory integrations block overall compatibility and readiness if `"incompatible"` or `"unknown"`; optional integrations (`mandatory: false`) report findings without blocking readiness.
