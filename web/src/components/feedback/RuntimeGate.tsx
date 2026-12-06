import type { ReactNode } from "react";
import { useRuntime } from "../../state/runtime-context";
import { ErrorPanel, LoadingPanel } from "./StatePanels";

export function RuntimeGate({ children }: { children: ReactNode }) {
  const { transportMode, stage, error, retry } = useRuntime();

  if (transportMode === "http" || stage === "ready") {
    return <>{children}</>;
  }

  if (stage === "failed") {
    return (
      <div data-testid="runtime-error-gate" className="mx-auto max-w-2xl py-6">
        <ErrorPanel
          title="Browser graph runtime unavailable"
          message={
            error ??
            "The Relate WASM graph engine could not be initialized in this browser session."
          }
          onRetry={() => void retry()}
        />
      </div>
    );
  }

  const stageLabel =
    stage === "recovering"
      ? "Recovering Relate WASM graph runtime..."
      : stage === "preparing_catalog"
        ? "Preparing canonical product graph in browser storage..."
        : "Initializing Relate WASM graph engine...";

  return (
    <div data-testid="runtime-loading-gate" className="mx-auto max-w-3xl py-6">
      <LoadingPanel label={stageLabel} />
    </div>
  );
}
