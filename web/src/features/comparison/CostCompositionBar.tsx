import type { CostBreakdownLineDto } from "../../api/contracts";
import { formatMinorCurrency } from "../../lib/format-money";

interface CategoryBucket {
  key: string;
  label: string;
  colorClass: string;
  amountMinor: number;
}

export function CostCompositionBar({
  breakdown,
  perspective,
  currency,
}: {
  breakdown: CostBreakdownLineDto[];
  perspective: "baseline" | "incremental";
  currency: string;
}) {
  const totals = {
    purchase: 0,
    hardware: 0,
    subscription: 0,
    other: 0,
  };

  for (const line of breakdown) {
    const val =
      perspective === "baseline"
        ? line.baselineAmountMinor
        : line.incrementalAmountMinor;
    if (typeof val !== "number" || val <= 0) continue;

    if (line.kind === "purchase") totals.purchase += val;
    else if (line.kind === "mandatory_hardware") totals.hardware += val;
    else if (line.kind === "subscription") totals.subscription += val;
    else totals.other += val;
  }

  const grandTotal =
    totals.purchase + totals.hardware + totals.subscription + totals.other;

  const buckets: CategoryBucket[] = [
    {
      key: "purchase",
      label: "Camera purchase",
      colorClass: "bg-forest",
      amountMinor: totals.purchase,
    },
    {
      key: "hardware",
      label: "Required hardware",
      colorClass: "bg-teal",
      amountMinor: totals.hardware,
    },
    {
      key: "subscription",
      label: "Subscriptions",
      colorClass: "bg-sky-700",
      amountMinor: totals.subscription,
    },
    {
      key: "other",
      label: "Replacements & consumables",
      colorClass: "bg-caution",
      amountMinor: totals.other,
    },
  ].filter((b) => b.amountMinor > 0);

  if (grandTotal <= 0) {
    return (
      <p className="text-xs text-muted">
        No resolved monetary composition available for this scenario.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div
        className="flex h-3 w-full overflow-hidden rounded-full bg-canvas"
        role="img"
        aria-label={`Cost composition: ${buckets
          .map((b) => `${b.label} ${formatMinorCurrency(b.amountMinor, currency)}`)
          .join(", ")}`}
      >
        {buckets.map((bucket) => {
          const pct = Math.max(2, (bucket.amountMinor / grandTotal) * 100);
          return (
            <div
              key={bucket.key}
              className={bucket.colorClass}
              style={{ width: `${pct}%` }}
              title={`${bucket.label}: ${formatMinorCurrency(bucket.amountMinor, currency)}`}
            />
          );
        })}
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {buckets.map((bucket) => (
          <li key={bucket.key} className="inline-flex items-center gap-1.5">
            <span
              className={`h-2.5 w-2.5 rounded-sm ${bucket.colorClass}`}
              aria-hidden="true"
            />
            <span>{bucket.label}:</span>
            <span className="font-medium tabular-nums text-ink">
              {formatMinorCurrency(bucket.amountMinor, currency)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
