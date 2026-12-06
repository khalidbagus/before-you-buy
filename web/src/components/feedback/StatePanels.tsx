import { AlertCircle, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

export function LoadingPanel({ label = "Loading analysis..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-xl border border-border bg-surface p-6"
    >
      <div className="flex items-center gap-3 text-sm font-medium text-muted">
        <RefreshCw className="h-4 w-4 animate-spin text-teal" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="h-24 rounded-lg bg-canvas" />
        <div className="h-24 rounded-lg bg-canvas" />
      </div>
    </div>
  );
}

export function ErrorPanel({
  title = "Unable to load data",
  message,
  onRetry,
  action,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  action?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-danger/30 bg-danger-bg/50 p-6 text-ink"
    >
      <div className="flex items-start gap-3">
        <AlertCircle
          className="mt-0.5 h-5 w-5 shrink-0 text-danger"
          aria-hidden="true"
        />
        <div className="flex-1">
          <h2 className="text-base font-semibold text-danger-ink">{title}</h2>
          <p className="mt-1 text-sm text-ink">{message}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-3.5 py-2 text-sm font-medium text-white hover:bg-forest-hover"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
            {action}
          </div>
        </div>
      </div>
    </div>
  );
}

export function EmptyPanel({
  title,
  message,
  action,
}: {
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface p-8 text-center">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted">{message}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
