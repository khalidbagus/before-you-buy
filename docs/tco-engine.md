# BeforeYouBuy — Deterministic TCO Engine Specification (M3)

## 1. Monetary & Interval Conventions

- **Integer minor currency units:** All monetary values (`amountMinor`, `totalMinor`, `knownSubtotalMinor`) are validated with `Number.isSafeInteger()` and must be non-negative. Floating-point financial arithmetic is never used.
- **No silent currency conversion:** Requested currency defaults to `"USD"`. Any mandatory item priced only in a different currency triggers `CURRENCY_MISMATCH`, prevents cross-currency aggregation, and yields `status: "currency_mismatch"`.
- **Ownership interval `[0, H)`:** For horizon `H` months (`1 <= H <= 60`), charges at month `0` are included and charges occurring at month `H` are excluded.

---

## 2. Calculation Formulas

### One-Time Costs (Root Purchase, Mandatory Hardware, Non-Scheduled Consumables)
$$\text{total}_{\text{one\_time}} = \text{unitAmountMinor} \times \text{quantity}$$

For **incremental** TCO, `UserSetup.ownedProducts` reduces `quantity` only for explicitly matching `Product` IDs:
$$\text{incrementalQuantity} = \max(0, \text{baselineQuantity} - \min(\text{baselineQuantity}, \text{ownedQuantity}))$$

Subscriptions, `CostItem`s, and unconfirmed downstream products are never automatically waived.

### Recurring Subscriptions
Given unit price $S$, billing interval $B \ge 1$ months, and free trial $T \ge 0$ months:
$$\text{numberOfCharges} = \begin{cases} 0 & \text{if } H \le T \\ \left\lceil \frac{H - T}{B} \right\rceil & \text{if } H > T \end{cases}$$
$$\text{total}_{\text{recurring}} = S \times \text{numberOfCharges} \times \text{quantity}$$

Subscription prices are explicitly assumed constant across the selected horizon.

### Scheduled Replacements
Given `firstReplacementMonth` $F \ge 0$ and `replacementIntervalMonths` $I \ge 1$:
- Replacement event months: $\{ F + k \cdot I \mid k \ge 0,\; F + k \cdot I < H \}$.
- Missing $F$ or $I$ emits `MISSING_REPLACEMENT_SCHEDULE` and marks the estimate incomplete.

---

## 3. Dependency Applicability, Quantities & Safety

1. **Path-level condition evaluation before deduplication:** `evaluateCondition(conditionCode, usageScenario)` returns `"applicable"`, `"not_applicable"`, or `"unknown"` deterministically. An inactive parent edge prunes its branch without charging descendants, while alternate active paths to the same descendant are preserved.
2. **Traversal safety:** Bounded at max depth `5` (probed to `6` to emit `MAX_DEPTH_TRUNCATED`). Cycles emit `CYCLE_DETECTED`.
3. **Cost-sharing policies:**
   - `"shared"`: `baselineQuantity = max(effectiveQuantity)` across active paths.
   - `"per_parent"`: sums `effectiveQuantity` across distinct active parent occurrences (with parent quantity propagation).
   - `"unknown"`: emits `UNKNOWN_SHARING_POLICY` and marks the cost unresolved.
4. **Conflicting / missing assertions:** Active non-superseded assertions on the same `(sourceProductId, targetKind, targetId)` with conflicting `mandatory`/`dependencyType` flags emit `CONFLICTING_DEPENDENCY_ASSERTIONS` without silently picking the cheaper option.

---

## 4. Price Selection & Freshness Policy

- **Explicit `offerId`:** Must belong to the requested product (`400 OFFER_PRODUCT_MISMATCH` if owned by another product, `404 OFFER_NOT_FOUND` if nonexistent). Must be `in_stock`, match region/currency, and have a valid latest observation (`observedAt <= asOf`). No silent fallback to another offer.
- **Automatic offer selection:** Picks the lowest `amountMinor` among eligible `in_stock` offers matching region/currency and freshness rules, using `offerId` as tie-breaker.
- **Observation selection:** Excludes future-dated observations (`observedAt > asOf`), selects the newest observation `<= asOf`, and refuses to resurrect older prices if the newest observation is expired or invalid.
- **Freshness policy:** `validUntil` is always enforced when non-null. Verified observations without `validUntil` expire after `PRICE_MAX_AGE_DAYS` (default `30`). Illustrative synthetic fixtures declare an explicit synthetic-data freshness exception unless `validUntil` is set in the past.

---

## 5. Unknown Costs, Completeness & Coverage

- Baseline and incremental estimates carry independent `{ status, totalMinor, knownSubtotalMinor, issues }`.
- `totalMinor` is `null` whenever `status !== "complete"`.
- If a required dependency has a missing price (`MISSING_PRICE`) but the user's `UserSetup` confirms ownership of sufficient units, **baseline** is `"incomplete"` while **incremental** remains `"complete"`.
- Optional additions (`OPTIONAL_ADDON`) are returned separately and never invalidate mandatory TCO.
- Coverage metadata explicitly lists included categories (`root_product_purchase`, `mandatory_hardware_dependencies`, `mandatory_subscriptions`, `mandatory_scheduled_replacements`) and excluded categories (`electricity_and_network_bandwidth`, `sales_tax_and_shipping`, `optional_addons`, `unscheduled_repairs`).
