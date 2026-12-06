import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  HelpCircle,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type {
  CompatibilityStatus,
  DataClassification,
  EstimateStatus,
  ReadinessStatus,
  RequirementStatus,
} from "../../api/contracts";

export function CompatibilityBadge({ status }: { status: CompatibilityStatus }) {
  if (status === "compatible") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-compat-bg px-2.5 py-0.5 text-xs font-medium text-compat-ink">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Compatible</span>
      </span>
    );
  }
  if (status === "incompatible") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-bg px-2.5 py-0.5 text-xs font-medium text-danger-ink">
        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Incompatible</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-caution-bg px-2.5 py-0.5 text-xs font-medium text-caution-ink">
      <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Unknown</span>
    </span>
  );
}

export function ReadinessBadge({ status }: { status: ReadinessStatus }) {
  if (status === "ready") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-2.5 py-0.5 text-xs font-medium text-forest">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Ready (modeled)</span>
      </span>
    );
  }
  if (status === "not_ready") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-bg px-2.5 py-0.5 text-xs font-medium text-danger-ink">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Not ready</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-caution-bg px-2.5 py-0.5 text-xs font-medium text-caution-ink">
      <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Readiness unknown</span>
    </span>
  );
}

export function RequirementBadge({ status }: { status: RequirementStatus }) {
  if (status === "satisfied") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-compat-bg px-2 py-0.5 text-xs font-medium text-compat-ink">
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Satisfied</span>
      </span>
    );
  }
  if (status === "unsatisfied") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-danger-bg px-2 py-0.5 text-xs font-medium text-danger-ink">
        <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Unsatisfied</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-caution-bg px-2 py-0.5 text-xs font-medium text-caution-ink">
      <HelpCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>Unknown</span>
    </span>
  );
}

export function EstimateStatusBadge({
  status,
  estimateEligibility,
}: {
  status: EstimateStatus;
  estimateEligibility?: "eligible" | "unsupported_feature" | "unknown_feature";
}) {
  if (estimateEligibility === "unsupported_feature") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-danger-bg px-2 py-0.5 text-xs font-medium text-danger-ink">
        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Hardware only — feature unsupported</span>
      </span>
    );
  }
  if (status === "complete") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-teal-soft px-2 py-0.5 text-xs font-medium text-forest">
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Complete estimate</span>
      </span>
    );
  }
  if (status === "currency_mismatch") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-danger-bg px-2 py-0.5 text-xs font-medium text-danger-ink">
        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Currency mismatch</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-caution-bg px-2 py-0.5 text-xs font-medium text-caution-ink">
      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>Incomplete estimate</span>
    </span>
  );
}

export function DataClassificationBadge({
  classification,
}: {
  classification: DataClassification;
}) {
  if (classification === "verified") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-forest">
        <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Verified source</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
      <FlaskConical className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>Illustrative demo</span>
    </span>
  );
}
