import { Bot, ExternalLink, RefreshCw, Send, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { apiClient } from "../../api/client";
import type {
  AdvisorIntentDto,
  AdvisorRequestBaseDto,
  AdvisorResponseDto,
  CatalogContext,
} from "../../api/contracts";
import { useScenario } from "../../state/scenario-context";

interface AdvisorPanelProps {
  productIds: string[];
  catalogContext: CatalogContext;
  seededSetups: Array<{ setupId: string; name: string }>;
  title?: string;
}

export function AdvisorPanel({
  productIds,
  catalogContext,
  seededSetups,
  title = "Ask BeforeYouBuy (Graph-Grounded Advisor)",
}: AdvisorPanelProps) {
  const { state, openEvidence } = useScenario();
  const [question, setQuestion] = useState("");
  const [hypotheticalSetupId, setHypotheticalSetupId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<AdvisorResponseDto | null>(null);
  const [answeredContextKey, setAnsweredContextKey] = useState<string | null>(null);

  const isComparison = productIds.length >= 2;

  const currentContextKey = useMemo(
    () =>
      JSON.stringify({
        productIds: [...productIds].sort(),
        setupMode: state.setupMode,
        setupId: state.selectedSetupId,
        customSetup: state.setupMode === "custom" ? state.customSetup : null,
        horizonMonths: state.horizonMonths,
        perspective: state.costPerspective,
        usageProfile: state.usageProfile,
        storagePreference: state.storagePreference,
        integrations: state.integrations,
        hypotheticalSetupId,
      }),
    [
      productIds,
      state.setupMode,
      state.selectedSetupId,
      state.customSetup,
      state.horizonMonths,
      state.costPerspective,
      state.usageProfile,
      state.storagePreference,
      state.integrations,
      hypotheticalSetupId,
    ]
  );

  const isStale =
    answer !== null &&
    answeredContextKey !== null &&
    answeredContextKey !== currentContextKey;

  useEffect(() => {
    setHypotheticalSetupId("");
  }, [catalogContext]);

  const basePayload: AdvisorRequestBaseDto = useMemo(
    () => ({
      productIds,
      ...(state.setupMode === "seeded" && state.selectedSetupId
        ? { setupId: state.selectedSetupId }
        : state.setupMode === "custom"
          ? { customSetup: state.customSetup }
          : {}),
      ...(hypotheticalSetupId ? { hypotheticalSetupId } : {}),
      integrations: state.integrations,
      horizonMonths: state.horizonMonths,
      currency: state.currency,
      perspective: state.costPerspective,
      usageScenario: {
        usageProfile: state.usageProfile,
        storagePreference: state.storagePreference,
      },
    }),
    [
      productIds,
      state.setupMode,
      state.selectedSetupId,
      state.customSetup,
      hypotheticalSetupId,
      state.integrations,
      state.horizonMonths,
      state.currency,
      state.costPerspective,
      state.usageProfile,
      state.storagePreference,
    ]
  );

  async function runIntent(intent: AdvisorIntentDto) {
    if (productIds.length === 0) return;
    setLoading(true);
    setError(null);
    const snapshotKey = currentContextKey;
    try {
      const res = await apiClient.explainWithAdvisor({
        ...basePayload,
        intent,
      });
      setAnswer(res);
      setAnsweredContextKey(snapshotKey);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to fetch advisor explanation."
      );
    } finally {
      setLoading(false);
    }
  }

  async function runAsk(q: string) {
    const trimmed = q.trim();
    if (!trimmed || productIds.length === 0) return;
    setLoading(true);
    setError(null);
    const snapshotKey = currentContextKey;
    try {
      const res = await apiClient.askAdvisor({
        ...basePayload,
        question: trimmed,
      });
      setAnswer(res);
      setAnsweredContextKey(snapshotKey);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to answer question."
      );
    } finally {
      setLoading(false);
    }
  }

  const quickIntents: Array<{ intent: AdvisorIntentDto; label: string }> = isComparison
    ? [
        { intent: "why_is_this_cheapest", label: "Why is #1 cheapest?" },
        { intent: "compare_two_products", label: "Compare top 2" },
        { intent: "explain_feature_limitation", label: "Local vs cloud limits" },
        { intent: "explain_compatibility_or_readiness", label: "Compatibility & readiness" },
        { intent: "explain_unknowns_and_evidence", label: "Unknowns & citations" },
      ]
    : [
        { intent: "explain_cost_drivers", label: "Explain cost drivers" },
        { intent: "explain_hardware_or_subscription_dependency", label: "Required hardware & plans" },
        { intent: "explain_feature_limitation", label: "Storage support" },
        { intent: "explain_compatibility_or_readiness", label: "Setup readiness" },
        { intent: "explain_unknowns_and_evidence", label: "Unknowns & citations" },
      ];

  return (
    <section
      data-testid="advisor-panel"
      aria-label="Graph-grounded purchase advisor"
      className="rounded-xl border border-border bg-surface p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-teal-soft text-forest">
            <Bot className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-ink">{title}</h2>
            <p className="text-xs text-muted">
              Every figure and claim is verified against Relate graph facts and source IDs.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {answer && (
            <span
              data-testid="advisor-mode-badge"
              className="inline-flex items-center gap-1 rounded-full border border-border bg-canvas px-2.5 py-0.5 text-[11px] font-medium text-muted"
            >
              <Sparkles className="h-3 w-3 text-teal" aria-hidden="true" />
              {answer.mode === "llm_assisted"
                ? "LLM-assisted (fact-checked)"
                : answer.fallbackUsed
                  ? "Deterministic (fallback)"
                  : "Deterministic graph"}
            </span>
          )}
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-900">
            Read-only
          </span>
        </div>
      </div>

      {/* Quick intent chips */}
      <div className="mt-4 flex flex-wrap gap-2">
        {quickIntents.map((item) => (
          <button
            key={item.intent}
            type="button"
            data-testid={`advisor-intent-${item.intent}`}
            disabled={loading || productIds.length === 0}
            onClick={() => runIntent(item.intent)}
            className="rounded-lg border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-teal hover:bg-teal-soft/50 disabled:opacity-50"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Counterfactual preview + Question form */}
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runAsk(question);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            data-testid="advisor-question-input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={
              isComparison
                ? "Ask e.g. 'Why is Tapo cheapest?' or 'What if I already owned HomeBase 3?'"
                : "Ask e.g. 'What drives this cost?' or 'What if I already owned HomeBase 3?'"
            }
            className="w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-teal focus:outline-none"
          />
          <button
            type="submit"
            data-testid="advisor-ask-submit"
            disabled={loading || !question.trim() || productIds.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-4 py-2 text-xs font-semibold text-white hover:bg-teal disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ask</span>
          </button>
        </form>

        {seededSetups.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="advisor-counterfactual" className="text-xs font-medium text-muted whitespace-nowrap">
              What if setup:
            </label>
            <select
              id="advisor-counterfactual"
              data-testid="advisor-counterfactual-select"
              value={hypotheticalSetupId}
              onChange={(e) => {
                const nextId = e.target.value;
                setHypotheticalSetupId(nextId);
              }}
              className="rounded-lg border border-border bg-canvas px-2.5 py-2 text-xs text-ink focus:border-teal focus:outline-none"
            >
              <option value="">None (current setup)</option>
              {seededSetups.map((s) => (
                <option key={s.setupId} value={s.setupId}>
                  {s.name}
                </option>
              ))}
            </select>
            {hypotheticalSetupId && (
              <button
                type="button"
                data-testid="advisor-run-counterfactual"
                disabled={loading}
                onClick={() => runIntent("counterfactual_setup_change")}
                className="whitespace-nowrap rounded-lg border border-teal bg-teal-soft px-3 py-2 text-xs font-semibold text-forest hover:bg-teal hover:text-white disabled:opacity-50"
              >
                Preview
              </button>
            )}
          </div>
        )}
      </div>

      {isStale && (
        <div
          data-testid="advisor-stale-banner"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
        >
          <span>
            Your scenario, setup, or horizon changed after this answer was generated.
          </span>
          <button
            type="button"
            onClick={() =>
              question.trim() ? runAsk(question) : runIntent(answer.intent)
            }
            className="inline-flex items-center gap-1 rounded-md bg-amber-900 px-2.5 py-1 font-semibold text-white hover:bg-amber-800"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Refresh answer
          </button>
        </div>
      )}

      {loading && (
        <p className="mt-4 text-xs text-muted">
          Querying Relate graph facts and verifying citations...
        </p>
      )}

      {error && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
          {error}
        </div>
      )}

      {answer && !loading && (
        <div data-testid="advisor-answer" className="mt-4 space-y-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p
              data-testid="advisor-answer-headline"
              className="text-sm font-semibold text-ink"
            >
              {answer.headline}
            </p>
            <span className="text-[11px] text-muted">
              {answer.citedFactIds.length} facts · {answer.citedSourceIds.length} sources
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {answer.sections.map((sec, idx) => (
              <div
                key={`${sec.heading}-${idx}`}
                className="rounded-lg border border-border bg-canvas p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-forest">{sec.heading}</h3>
                  {sec.deepLink && (
                    <Link
                      to={sec.deepLink.to}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-teal hover:underline"
                    >
                      <span>{sec.deepLink.label}</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  )}
                </div>
                <p className="mt-1.5 leading-relaxed text-ink">{sec.body}</p>
                {sec.citedSourceIds.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {sec.citedSourceIds.map((srcId) => (
                      <button
                        key={srcId}
                        type="button"
                        onClick={() =>
                          openEvidence({
                            title: sec.heading,
                            subtitle: `Source: ${srcId}`,
                            sources: [],
                            fallbackSourceIds: [srcId],
                            notes: sec.body,
                          })
                        }
                        className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-mono text-muted border border-border hover:border-teal hover:text-ink"
                      >
                        {srcId}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {answer.followUpSuggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-medium text-muted">Follow-ups:</span>
              {answer.followUpSuggestions.map((sug) => (
                <button
                  key={sug.label}
                  type="button"
                  onClick={() => {
                    setQuestion(sug.question);
                    runIntent(sug.intent);
                  }}
                  className="rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] text-muted hover:border-teal hover:text-ink"
                >
                  {sug.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
