# Feature-Based Ownership Intelligence & Alternative Fulfillment Paths

In M6.1, dependency applicability and total ownership cost adapt deterministically based on the user's desired camera feature goal (`usageProfile`) and storage preference (`storagePreference`).

## Input Parameters (`usageScenario`)

- `usageProfile`:
  - `"basic_monitoring"`: Live viewing, real-time notifications, and built-in hardware features only.
  - `"recorded_event_history"`: Saving, reviewing, and replaying recorded motion/event video clips (default for commercial analyses).
- `storagePreference`:
  - `"any"`: Evaluates eligible local and cloud fulfillment paths over `horizonMonths` and selects the lower-cost path deterministically without double-charging.
  - `"local"`: Requires local on-device or local-hub storage.
  - `"cloud"`: Requires cloud-hosted recorded video history.

## Deterministic Condition Evaluation (`evaluateCondition`)

| Condition Code | `basic_monitoring` | `recorded_event_history` + `local` | `recorded_event_history` + `cloud` | `recorded_event_history` + `any` |
| :--- | :--- | :--- | :--- | :--- |
| `HUB_REQUIRED` | Applicable | Applicable | Applicable | Applicable |
| `RECORDED_EVENT_HISTORY_CLOUD_ONLY` | Not applicable | Not applicable (`featureFulfillment = unsupported`) | Applicable | Applicable |
| `RECORDED_EVENT_HISTORY_LOCAL` | Not applicable | Applicable | Not applicable | Applicable (path arbitrator runs) |
| `RECORDED_EVENT_HISTORY_CLOUD` | Not applicable | Not applicable | Applicable | Applicable (path arbitrator runs) |

## Alternative Fulfillment Path Arbitration (No Double-Charging)

When a camera supports mutually exclusive local and cloud recording paths (for example, `TP-Link Tapo C120` with microSD card vs. `Tapo Care Basic`) and `storagePreference === "any"`:

1. Both candidate costs are evaluated over the requested `horizonMonths`, respecting user-owned equipment (`setup-comm-existing-microsd` reduces the microSD incremental cost to `$0`).
2. `OwnershipAnalysisService` retains only the lower incremental cost path (with deterministic tie-break toward local storage) and excludes the losing alternative prior to `calculateTco`.
3. `assumptions[]` explicitly records which storage path was selected and why the alternative path was excluded.

## Separate `featureFulfillment` Status (`supported | unsupported | unknown`)

Financial estimates and feature fulfillment are reported independently:

- **`supported`**: The camera supports the requested feature goal and storage preference (e.g., Tapo C120 local or cloud; Ring recorded cloud; eufyCam S330 local via HomeBase 3).
- **`unsupported`**: Hardware lacks capability for the requested mode (e.g., Ring Indoor Cam (2nd Gen) under `recorded_event_history` + `local`), emitting `FEATURE_UNSUPPORTED` rather than fabricating a local path.
- **`unknown`**: Verified pricing or capability data is not modeled (e.g., eufyCam S330 under `recorded_event_history` + `cloud`), emitting `FEATURE_UNKNOWN`.
