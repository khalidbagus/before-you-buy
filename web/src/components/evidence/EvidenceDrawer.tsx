import { ExternalLink, FileText, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { formatIsoDate, isSafeHttpUrl } from "../../lib/format-date";
import { formatMinorCurrency } from "../../lib/format-money";
import { useScenario } from "../../state/scenario-context";
import { DataClassificationBadge } from "../ui/StatusBadges";

export function EvidenceDrawer() {
  const { evidencePayload, closeEvidence } = useScenario();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!evidencePayload) return;
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeEvidence();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [evidencePayload, closeEvidence]);

  if (!evidencePayload) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/40"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeEvidence();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="evidence-drawer-title"
        className="flex h-full w-full max-w-lg flex-col border-l border-border bg-surface shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-teal">
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                Graph Evidence
              </span>
              {evidencePayload.dataClassification && (
                <DataClassificationBadge
                  classification={evidencePayload.dataClassification}
                />
              )}
            </div>
            <h2
              id="evidence-drawer-title"
              className="mt-1 text-lg font-semibold text-ink"
            >
              {evidencePayload.title}
            </h2>
            {evidencePayload.subtitle && (
              <p className="mt-0.5 text-sm text-muted">
                {evidencePayload.subtitle}
              </p>
            )}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={closeEvidence}
            aria-label="Close evidence panel"
            className="rounded-lg border border-border p-1.5 text-muted hover:bg-canvas hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <dl className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-canvas p-4 text-sm sm:grid-cols-2">
            {evidencePayload.assertionId && (
              <div>
                <dt className="text-xs font-medium text-muted">Assertion ID</dt>
                <dd className="mt-0.5 font-mono text-xs text-ink">
                  {evidencePayload.assertionId}
                </dd>
              </div>
            )}
            {evidencePayload.observationId && (
              <div>
                <dt className="text-xs font-medium text-muted">
                  Price Observation ID
                </dt>
                <dd className="mt-0.5 font-mono text-xs text-ink">
                  {evidencePayload.observationId}
                </dd>
              </div>
            )}
            {evidencePayload.amountMinor !== null &&
              evidencePayload.amountMinor !== undefined && (
                <div>
                  <dt className="text-xs font-medium text-muted">
                    Observed Amount
                  </dt>
                  <dd className="mt-0.5 font-semibold tabular-nums text-ink">
                    {formatMinorCurrency(
                      evidencePayload.amountMinor,
                      evidencePayload.currency ?? "USD"
                    )}
                  </dd>
                </div>
              )}
            {evidencePayload.observedAt && (
              <div>
                <dt className="text-xs font-medium text-muted">Observed At</dt>
                <dd className="mt-0.5 text-ink">
                  {formatIsoDate(evidencePayload.observedAt)}
                </dd>
              </div>
            )}
            {evidencePayload.verificationStatus && (
              <div>
                <dt className="text-xs font-medium text-muted">
                  Verification Status
                </dt>
                <dd className="mt-0.5 capitalize text-ink">
                  {evidencePayload.verificationStatus}
                </dd>
              </div>
            )}
            {evidencePayload.scope && (
              <div>
                <dt className="text-xs font-medium text-muted">Scope</dt>
                <dd className="mt-0.5 font-mono text-xs text-ink">
                  {evidencePayload.scope}
                </dd>
              </div>
            )}
          </dl>

          {evidencePayload.notes && (
            <div className="rounded-xl border border-border bg-surface p-4 text-sm text-ink">
              <p className="text-xs font-medium text-muted">Notes</p>
              <p className="mt-1">{evidencePayload.notes}</p>
            </div>
          )}

          <div>
            <h3 className="text-sm font-semibold text-ink">
              Supporting Sources ({evidencePayload.sources.length || (evidencePayload.fallbackSourceIds?.length ?? 0)})
            </h3>

            {evidencePayload.sources.length > 0 ? (
              <ul className="mt-3 space-y-3">
                {evidencePayload.sources.map((src) => {
                  const safeUrl = isSafeHttpUrl(src.url) ? src.url : null;
                  return (
                    <li
                      key={src.sourceId}
                      className="rounded-xl border border-border bg-surface p-4 text-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="font-medium text-ink">{src.title}</p>
                        <DataClassificationBadge
                          classification={src.dataClassification}
                        />
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        Publisher: <span className="text-ink">{src.publisher}</span>{" "}
                        · Type:{" "}
                        <span className="font-mono text-ink">{src.sourceType}</span>
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        Source ID:{" "}
                        <span className="font-mono text-ink">{src.sourceId}</span>{" "}
                        · Retrieved: {formatIsoDate(src.retrievedAt)}
                      </p>
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-teal hover:underline"
                        >
                          <span>Open source document</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ) : (
                        <p className="mt-2 text-xs text-muted">
                          Synthetic demonstration source (no external URL).
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : evidencePayload.fallbackSourceIds &&
              evidencePayload.fallbackSourceIds.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {evidencePayload.fallbackSourceIds.map((id) => (
                  <li
                    key={id}
                    className="rounded-xl border border-border bg-surface p-3 text-xs text-ink"
                  >
                    Source ID: <span className="font-mono">{id}</span> (illustrative catalog source)
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted">
                No supporting Source records were attached to this finding.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
