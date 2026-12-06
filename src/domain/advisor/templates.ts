import type { CatalogContext } from "../../graph/types/graph.js";
import type {
  AdvisorFollowUpSuggestion,
  AdvisorIntent,
  AdvisorResponse,
  AdvisorSection,
  ComparisonRankFact,
  CostLineFact,
  CostTotalFact,
  CounterfactualDeltaFact,
  ExplanationFact,
  FeatureFulfillmentFact,
  HardwareDependencyFact,
  IntegrationFindingFact,
  RequirementFindingFact,
  StorageAlternativeFact,
  SubscriptionDependencyFact,
  UnknownOrWarningFact,
} from "./types.js";
import { validateAdvisorGrounding } from "./validator.js";

export function formatMinorUsdLike(minor: number, currency: string): string {
  const value = (minor / 100).toFixed(2);
  if (currency === "USD") {
    return `$${value}`;
  }
  return `${currency} ${value}`;
}

export function classifyQuestionIntent(params: {
  question: string;
  hasComparison: boolean;
  hasHypotheticalSetup: boolean;
}): AdvisorIntent {
  const q = params.question.toLowerCase().trim();
  if (!q) {
    return params.hasComparison ? "why_is_this_cheapest" : "explain_cost_drivers";
  }

  // Reject clear out-of-scope or non-product trivia
  if (
    /\b(weather|forecast|stock|crypto|bitcoin|recipe|joke|poem|president|capital of|translate)\b/.test(
      q
    ) &&
    !/\b(camera|hub|subscription|cost|price|microsd|homebase|ring|tapo|eufy|cloudcam|localcam|mattercam|compatible|setup)\b/.test(
      q
    )
  ) {
    return "unsupported_out_of_scope";
  }

  if (
    params.hasHypotheticalSetup ||
    /\b(what if|already own|already had|if i own|if i had|switch setup|counterfactual)\b/.test(
      q
    )
  ) {
    return "counterfactual_setup_change";
  }

  if (
    /\b(why.*cheapest|why.*lowest|best value|winner|rank|cheaper than|ranked)\b/.test(
      q
    )
  ) {
    return "why_is_this_cheapest";
  }

  if (
    params.hasComparison &&
    /\b(compare|versus|vs\.?|difference between)\b/.test(q)
  ) {
    return "compare_two_products";
  }

  if (
    /\b(local|microsd|sd card|cloud|recording|storage|feature|unsupported)\b/.test(
      q
    )
  ) {
    return "explain_feature_limitation";
  }

  if (
    /\b(compatib|ready|readiness|ethernet|wi-?fi|alexa|google|homekit|apple|matter|zigbee|smartthings|requirement)\b/.test(
      q
    )
  ) {
    return "explain_compatibility_or_readiness";
  }

  if (
    /\b(hub|bridge|homebase|hardware|dependency|subscription|plan|recurring|monthly|annual)\b/.test(
      q
    )
  ) {
    return "explain_hardware_or_subscription_dependency";
  }

  if (
    /\b(unknown|missing|evidence|source|verify|verified|trust|confidence|warning)\b/.test(
      q
    )
  ) {
    return "explain_unknowns_and_evidence";
  }

  if (/\b(cost|price|tco|total|expensive|spend|pay|driver|breakdown)\b/.test(q)) {
    return "explain_cost_drivers";
  }

  return "unsupported_out_of_scope";
}

function formatCostLineSummary(l: CostLineFact): string {
  const amt =
    l.amountMinor !== null
      ? formatMinorUsdLike(l.amountMinor, l.currency)
      : "unknown";
  if (l.role === "subscription" && l.unitAmountMinor != null && l.billingIntervalMonths) {
    const unit = formatMinorUsdLike(l.unitAmountMinor, l.currency);
    const interval = l.billingIntervalMonths === 1 ? "mo" : `${l.billingIntervalMonths} mo`;
    const charges = l.chargeCount ?? l.quantity;
    const qtyPrefix = l.quantity > 1 ? `${l.quantity} x ` : "";
    return `${l.name} (${l.role}): ${qtyPrefix}${unit}/${interval} x ${charges} charges = ${amt}`;
  }
  const avoided = l.avoidedByOwnedEquipment ? " [avoided by owned equipment]" : "";
  return `${l.name} (${l.role}): ${amt}${avoided}`;
}

function uniqueSources(facts: ExplanationFact[]): string[] {
  return [...new Set(facts.flatMap((f) => f.sourceIds))];
}

function defaultFollowUps(hasComparison: boolean): AdvisorFollowUpSuggestion[] {
  if (hasComparison) {
    return [
      {
        label: "Why is the top pick cheapest?",
        intent: "why_is_this_cheapest",
        question: "Why is the top-ranked camera cheapest over this horizon?",
      },
      {
        label: "Local vs cloud storage limits",
        intent: "explain_feature_limitation",
        question: "Which cameras support local recording vs cloud-only?",
      },
      {
        label: "Compatibility & readiness",
        intent: "explain_compatibility_or_readiness",
        question: "Are these cameras compatible and ready for my setup?",
      },
    ];
  }
  return [
    {
      label: "Main cost drivers",
      intent: "explain_cost_drivers",
      question: "What drives the total ownership cost of this camera?",
    },
    {
      label: "Required hardware & plans",
      intent: "explain_hardware_or_subscription_dependency",
      question: "What hardware or subscriptions are required?",
    },
    {
      label: "Evidence & unknowns",
      intent: "explain_unknowns_and_evidence",
      question: "What is verified and what unknowns exist?",
    },
  ];
}

export function buildDeterministicExplanation(params: {
  intent: AdvisorIntent;
  question?: string;
  facts: ExplanationFact[];
  primaryProductId?: string;
  secondaryProductId?: string;
  catalogContext: CatalogContext;
  currency: string;
  horizonMonths: number;
  perspective: "baseline" | "incremental";
  contextSignature: string;
}): AdvisorResponse {
  const {
    intent,
    facts,
    primaryProductId,
    secondaryProductId,
    catalogContext,
    currency,
    horizonMonths,
    perspective,
    contextSignature,
  } = params;

  const hasComparison = facts.some((f) => f.kind === "comparison_rank");
  const followUpSuggestions = defaultFollowUps(hasComparison);

  const finalize = (
    status: "answered" | "unsupported",
    headline: string,
    sections: AdvisorSection[]
  ): AdvisorResponse => {
    const citedFactIds = [...new Set(sections.flatMap((s) => s.citedFactIds))];
    const citedSourceIds = [...new Set(sections.flatMap((s) => s.citedSourceIds))];
    const groundingCheck = validateAdvisorGrounding({
      headline,
      sections,
      citedFactIds,
      citedSourceIds,
      facts,
    });
    return {
      intent,
      mode: "deterministic",
      fallbackUsed: false,
      status,
      catalogContext,
      headline,
      sections,
      citedFactIds,
      citedSourceIds,
      facts,
      followUpSuggestions,
      groundingCheck,
      contextSignature,
    };
  };

  if (intent === "unsupported_out_of_scope") {
    return finalize(
      "unsupported",
      "I can only answer questions grounded in BeforeYouBuy's Relate product graph, cost breakdowns, compatibility checks, and evidence sources.",
      [
        {
          heading: "Supported Advisor Scope",
          body: "Ask about total cost of ownership, feature-eligible ranking, required hubs or subscriptions, local vs. cloud recording support, setup readiness, counterfactual 'what if I already owned X' previews, or evidence sources.",
          citedFactIds: [],
          citedSourceIds: [],
        },
      ]
    );
  }

  const rankFacts = facts.filter(
    (f): f is ComparisonRankFact => f.kind === "comparison_rank"
  );
  const costTotalFacts = facts.filter(
    (f): f is CostTotalFact =>
      f.kind === "cost_total" && f.perspective === perspective
  );
  const costLineFacts = facts.filter(
    (f): f is CostLineFact => f.kind === "cost_line"
  );
  const hwFacts = facts.filter(
    (f): f is HardwareDependencyFact => f.kind === "hardware_dependency"
  );
  const subFacts = facts.filter(
    (f): f is SubscriptionDependencyFact => f.kind === "subscription_dependency"
  );
  const featureFacts = facts.filter(
    (f): f is FeatureFulfillmentFact => f.kind === "feature_fulfillment"
  );
  const reqFacts = facts.filter(
    (f): f is RequirementFindingFact => f.kind === "requirement_finding"
  );
  const integFacts = facts.filter(
    (f): f is IntegrationFindingFact => f.kind === "integration_finding"
  );
  const altFacts = facts.filter(
    (f): f is StorageAlternativeFact => f.kind === "storage_alternative"
  );
  const cfFacts = facts.filter(
    (f): f is CounterfactualDeltaFact => f.kind === "counterfactual_delta"
  );
  const warnFacts = facts.filter(
    (f): f is UnknownOrWarningFact => f.kind === "unknown_or_warning"
  );

  const sections: AdvisorSection[] = [];

  if (intent === "why_is_this_cheapest") {
    const eligible = rankFacts
      .filter((r) => r.eligible && r.totalMinor !== null)
      .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
    const excluded = rankFacts.filter((r) => !r.eligible);

    if (eligible.length === 0) {
      return finalize(
        "answered",
        `No compared product has a complete feature-eligible ${perspective} estimate over ${horizonMonths} months.`,
        [
          {
            heading: "Excluded or Unresolved Alternatives",
            body:
              excluded.length > 0
                ? excluded
                    .map((e) => `${e.productName}: ${e.exclusionReason ?? "excluded"}`)
                    .join(" ")
                : "No eligible products were found in the current comparison.",
            citedFactIds: excluded.map((e) => e.factId),
            citedSourceIds: uniqueSources(excluded),
          },
        ]
      );
    }

    const winner = eligible[0];
    const winnerTotal = formatMinorUsdLike(winner.totalMinor!, currency);
    const runnerUp = eligible[1];
    const runnerUpNote = runnerUp
      ? ` Next eligible option is ${runnerUp.productName} at ${formatMinorUsdLike(
          runnerUp.totalMinor!,
          currency
        )} (+${formatMinorUsdLike(
          (runnerUp.totalMinor ?? 0) - (winner.totalMinor ?? 0),
          currency
        )}).`
      : "";

    const winnerLines = costLineFacts.filter(
      (l) => l.productId === winner.productId && !l.avoidedByOwnedEquipment
    );
    const winnerAlts = altFacts.filter((a) => a.productId === winner.productId);

    sections.push({
      heading: "Feature-Eligible Cost Winner",
      body: `${winner.productName} ranks #1 for ${perspective} ownership at ${winnerTotal} over ${horizonMonths} months.${runnerUpNote}`,
      citedFactIds: [winner, ...(runnerUp ? [runnerUp] : [])].map((f) => f.factId),
      citedSourceIds: uniqueSources([winner, ...(runnerUp ? [runnerUp] : [])]),
      deepLink: {
        label: `Inspect ${winner.productName}`,
        to: `/products/${winner.productId}?catalog=${catalogContext}`,
      },
    });

    if (winnerLines.length > 0) {
      sections.push({
        heading: `What Goes Into ${winner.productName}'s Cost`,
        body: winnerLines
          .map(formatCostLineSummary)
          .join("; ") + ".",
        citedFactIds: winnerLines.map((l) => l.factId),
        citedSourceIds: uniqueSources(winnerLines),
      });
    }

    if (excluded.length > 0) {
      sections.push({
        heading: "Why Other Cameras Were Excluded",
        body: excluded
          .map((e) => `${e.productName}: ${e.exclusionReason ?? "excluded"}`)
          .join(" "),
        citedFactIds: excluded.map((e) => e.factId),
        citedSourceIds: uniqueSources(excluded),
      });
    }

    if (winnerAlts.length > 1) {
      sections.push({
        heading: "Storage Path Selection",
        body: winnerAlts
          .map(
            (a) =>
              `${a.label}: ${formatMinorUsdLike(a.estimatedIncrementalMinor, a.currency)}${
                a.selected ? " (selected)" : " (alternative)"
              }`
          )
          .join("; ") + ".",
        citedFactIds: winnerAlts.map((a) => a.factId),
        citedSourceIds: uniqueSources(winnerAlts),
      });
    }

    return finalize(
      "answered",
      `${winner.productName} is the lowest feature-eligible ${perspective} choice at ${winnerTotal} over ${horizonMonths} months.`,
      sections
    );
  }

  if (intent === "compare_two_products") {
    const leftId = primaryProductId ?? rankFacts[0]?.productId;
    const rightId =
      secondaryProductId ??
      rankFacts.find((r) => r.productId !== leftId)?.productId;
    const leftRank = rankFacts.find((r) => r.productId === leftId);
    const rightRank = rankFacts.find((r) => r.productId === rightId);
    const leftTotal = costTotalFacts.find((t) => t.productId === leftId);
    const rightTotal = costTotalFacts.find((t) => t.productId === rightId);

    const headlineLeft = leftRank?.productName ?? leftTotal?.productName ?? leftId ?? "Product A";
    const headlineRight =
      rightRank?.productName ?? rightTotal?.productName ?? rightId ?? "Product B";

    const bothComplete =
      leftTotal?.totalMinor !== null &&
      leftTotal?.totalMinor !== undefined &&
      rightTotal?.totalMinor !== null &&
      rightTotal?.totalMinor !== undefined;

    const headline = bothComplete
      ? `${headlineLeft} (${formatMinorUsdLike(
          leftTotal!.totalMinor!,
          currency
        )}) vs. ${headlineRight} (${formatMinorUsdLike(
          rightTotal!.totalMinor!,
          currency
        )}) over ${horizonMonths} months.`
      : `Comparison between ${headlineLeft} and ${headlineRight} over ${horizonMonths} months.`;

    const usedFacts = [leftRank, rightRank, leftTotal, rightTotal].filter(
      (f): f is ComparisonRankFact | CostTotalFact => Boolean(f)
    );
    sections.push({
      heading: "Side-by-Side Ownership Summary",
      body: [leftTotal, rightTotal]
        .filter((f): f is CostTotalFact => Boolean(f))
        .map((t) =>
          t.totalMinor !== null
            ? `${t.productName}: ${formatMinorUsdLike(t.totalMinor, t.currency)} (${t.status})`
            : `${t.productName}: ${formatMinorUsdLike(t.knownSubtotalMinor, t.currency)} known subtotal (${t.status})`
        )
        .join(" vs. "),
      citedFactIds: usedFacts.map((f) => f.factId),
      citedSourceIds: uniqueSources(usedFacts),
    });

    const pairFeatures = featureFacts.filter(
      (f) => f.productId === leftId || f.productId === rightId
    );
    if (pairFeatures.length > 0) {
      sections.push({
        heading: "Feature & Storage Differences",
        body: pairFeatures
          .map((f) => `${f.productName} [${f.status}]: ${f.summary}`)
          .join(" "),
        citedFactIds: pairFeatures.map((f) => f.factId),
        citedSourceIds: uniqueSources(pairFeatures),
      });
    }

    return finalize("answered", headline, sections);
  }

  if (intent === "counterfactual_setup_change") {
    if (cfFacts.length === 0) {
      return finalize(
        "answered",
        "Select a hypothetical setup (for example, already owning a required hub or microSD card) to preview exact ownership savings and readiness changes.",
        [
          {
            heading: "No Hypothetical Setup Selected",
            body: "No counterfactual setup delta was supplied in this request.",
            citedFactIds: [],
            citedSourceIds: [],
          },
        ]
      );
    }

    const withSavings = cfFacts.filter(
      (c) => c.savingsMinor !== null && c.savingsMinor > 0
    );
    const headline =
      withSavings.length > 0
        ? `Switching to '${cfFacts[0].hypotheticalSetupLabel}' saves ${formatMinorUsdLike(
            withSavings[0].savingsMinor!,
            currency
          )} on ${withSavings[0].productName}.`
        : `Previewed '${cfFacts[0].hypotheticalSetupLabel}' across ${cfFacts.length} product(s).`;

    sections.push({
      heading: "Counterfactual Setup Impact",
      body: cfFacts
        .map((c) => {
          const cur =
            c.currentIncrementalMinor !== null
              ? formatMinorUsdLike(c.currentIncrementalMinor, c.currency)
              : "unresolved";
          const hyp =
            c.hypotheticalIncrementalMinor !== null
              ? formatMinorUsdLike(c.hypotheticalIncrementalMinor, c.currency)
              : "unresolved";
          const sav =
            c.savingsMinor !== null && c.savingsMinor > 0
              ? ` (saves ${formatMinorUsdLike(c.savingsMinor, c.currency)})`
              : "";
          const readyNote =
            c.currentReadinessStatus && c.hypotheticalReadinessStatus
              ? ` Readiness: ${c.currentReadinessStatus} -> ${c.hypotheticalReadinessStatus}.`
              : "";
          return `${c.productName}: ${cur} -> ${hyp}${sav}.${readyNote}`;
        })
        .join(" "),
      citedFactIds: cfFacts.map((c) => c.factId),
      citedSourceIds: uniqueSources(cfFacts),
    });

    return finalize("answered", headline, sections);
  }

  // Single-product or focused multi-product intents
  const targetId = primaryProductId ?? costTotalFacts[0]?.productId;
  const scopedTotals = targetId
    ? costTotalFacts.filter((f) => f.productId === targetId)
    : costTotalFacts;
  const scopedLines = targetId
    ? costLineFacts.filter((f) => f.productId === targetId)
    : costLineFacts;
  const scopedHw = targetId
    ? hwFacts.filter((f) => f.productId === targetId)
    : hwFacts;
  const scopedSub = targetId
    ? subFacts.filter((f) => f.productId === targetId)
    : subFacts;
  const scopedFeatures = targetId
    ? featureFacts.filter((f) => f.productId === targetId)
    : featureFacts;
  const scopedReqs = targetId
    ? reqFacts.filter((f) => f.productId === targetId)
    : reqFacts;
  const scopedIntegs = targetId
    ? integFacts.filter((f) => f.productId === targetId)
    : integFacts;
  const scopedAlts = targetId
    ? altFacts.filter((f) => f.productId === targetId)
    : altFacts;
  const scopedWarns = targetId
    ? warnFacts.filter((f) => f.productId === targetId)
    : warnFacts;

  if (intent === "explain_cost_drivers") {
    const top = scopedTotals[0];
    const headline = top
      ? top.totalMinor !== null
        ? `${top.productName} has a ${perspective} ownership total of ${formatMinorUsdLike(
            top.totalMinor,
            top.currency
          )} over ${horizonMonths} months.`
        : `${top.productName} has ${formatMinorUsdLike(
            top.knownSubtotalMinor,
            top.currency
          )} in known ${perspective} costs plus unresolved items.`
      : "Ownership cost breakdown from the Relate graph.";

    if (scopedLines.length > 0) {
      sections.push({
        heading: "Itemized Cost Drivers",
        body: scopedLines
          .map(formatCostLineSummary)
          .join("; ") + ".",
        citedFactIds: [
          ...(top ? [top.factId] : []),
          ...scopedLines.map((l) => l.factId),
        ],
        citedSourceIds: uniqueSources([...(top ? [top] : []), ...scopedLines]),
      });
    }
    if (scopedAlts.length > 0) {
      sections.push({
        heading: "Storage Alternatives Evaluated",
        body: scopedAlts
          .map(
            (a) =>
              `${a.label}: ${formatMinorUsdLike(a.estimatedIncrementalMinor, a.currency)}${
                a.selected ? " (selected)" : ""
              }`
          )
          .join("; ") + ".",
        citedFactIds: scopedAlts.map((a) => a.factId),
        citedSourceIds: uniqueSources(scopedAlts),
      });
    }
    return finalize("answered", headline, sections);
  }

  if (intent === "explain_hardware_or_subscription_dependency") {
    const depFacts: ExplanationFact[] = [...scopedHw, ...scopedSub];
    const headline =
      depFacts.length > 0
        ? `Found ${scopedHw.length} hardware dependency(ies) and ${scopedSub.length} subscription dependency(ies) in Relate.`
        : "No mandatory hardware or subscription dependencies are modeled for this selection.";

    if (scopedHw.length > 0) {
      sections.push({
        heading: "Hardware Dependencies",
        body: scopedHw
          .map(
            (h) =>
              `${h.targetName} (${h.mandatory ? "mandatory" : "optional"}, hop ${h.hopDepth}): status=${h.status}, owned ${h.ownedQuantity}/${h.requiredQuantity}.`
          )
          .join(" "),
        citedFactIds: scopedHw.map((h) => h.factId),
        citedSourceIds: uniqueSources(scopedHw),
      });
    }
    if (scopedSub.length > 0) {
      sections.push({
        heading: "Subscription Dependencies",
        body: scopedSub
          .map((s) => {
            const unit =
              s.unitAmountMinor !== null
                ? formatMinorUsdLike(s.unitAmountMinor, s.currency)
                : "unknown";
            const interval = s.billingIntervalMonths
              ? s.billingIntervalMonths === 1
                ? "mo"
                : `${s.billingIntervalMonths} mo`
              : "";
            const totalPart =
              s.chargeCount != null && s.totalMinor != null
                ? ` x ${s.chargeCount} charges = ${formatMinorUsdLike(
                    s.totalMinor,
                    s.currency
                  )} over ${s.horizonMonths ?? horizonMonths} mo`
                : "";
            return `${s.name} (${s.mandatory ? "mandatory" : "conditional: " + s.conditionCode}): ${unit}${interval ? `/${interval}` : ""}${totalPart}.`;
          })
          .join(" "),
        citedFactIds: scopedSub.map((s) => s.factId),
        citedSourceIds: uniqueSources(scopedSub),
      });
    }
    if (sections.length === 0) {
      sections.push({
        heading: "Standalone Operation",
        body: "No external hub or mandatory subscription edges were traversed in the Relate graph.",
        citedFactIds: [],
        citedSourceIds: [],
      });
    }
    return finalize("answered", headline, sections);
  }

  if (intent === "explain_feature_limitation") {
    const headline =
      scopedFeatures.length > 0
        ? scopedFeatures.map((f) => `${f.productName}: ${f.status}`).join(" · ")
        : "Feature fulfillment details are evaluated for commercial products and explicit usage profiles.";
    if (scopedFeatures.length > 0) {
      sections.push({
        heading: "Feature & Storage Fulfillment",
        body: scopedFeatures
          .map((f) => `${f.productName} [${f.status}]: ${f.summary}`)
          .join(" "),
        citedFactIds: scopedFeatures.map((f) => f.factId),
        citedSourceIds: uniqueSources(scopedFeatures),
      });
    }
    if (scopedAlts.length > 0) {
      sections.push({
        heading: "Evaluated Storage Paths",
        body: scopedAlts
          .map(
            (a) =>
              `${a.label}: ${formatMinorUsdLike(a.estimatedIncrementalMinor, a.currency)}${
                a.selected ? " (selected)" : ""
              }`
          )
          .join("; ") + ".",
        citedFactIds: scopedAlts.map((a) => a.factId),
        citedSourceIds: uniqueSources(scopedAlts),
      });
    }
    return finalize("answered", headline, sections);
  }

  if (intent === "explain_compatibility_or_readiness") {
    const compatFacts: ExplanationFact[] = [...scopedReqs, ...scopedIntegs];
    const headline =
      compatFacts.length > 0
        ? `Evaluated ${scopedReqs.length} technical requirement(s) and ${scopedIntegs.length} requested integration(s).`
        : "No technical requirement blockers or integration requests were found in the current context.";
    if (scopedReqs.length > 0) {
      sections.push({
        heading: "Technical Requirements & Setup Readiness",
        body: scopedReqs
          .map(
            (r) =>
              `${r.subjectProductName} requires ${r.label}: ${r.status} (${r.reasonCode}).`
          )
          .join(" "),
        citedFactIds: scopedReqs.map((r) => r.factId),
        citedSourceIds: uniqueSources(scopedReqs),
      });
    }
    if (scopedIntegs.length > 0) {
      sections.push({
        heading: "Requested Integrations",
        body: scopedIntegs
          .map((i) => `${i.targetName} (${i.featureScope}): ${i.status} — ${i.explanation}`)
          .join(" "),
        citedFactIds: scopedIntegs.map((i) => i.factId),
        citedSourceIds: uniqueSources(scopedIntegs),
      });
    }
    if (sections.length === 0) {
      sections.push({
        heading: "Compatibility Status",
        body: "Enable compatibility evaluation or add an integration target to inspect ecosystem assertions.",
        citedFactIds: [],
        citedSourceIds: [],
      });
    }
    return finalize("answered", headline, sections);
  }

  // explain_unknowns_and_evidence
  const allCitedSources = uniqueSources(facts);
  const headline =
    scopedWarns.length > 0
      ? `Found ${scopedWarns.length} disclosure(s) or warning(s) backed by ${allCitedSources.length} source(s).`
      : `All modeled facts in this view are backed by ${allCitedSources.length} graph source(s) with no active warnings.`;

  if (scopedWarns.length > 0) {
    sections.push({
      heading: "Disclosures & Unresolved Items",
      body: scopedWarns.map((w) => `[${w.code}] ${w.message}`).join(" "),
      citedFactIds: scopedWarns.map((w) => w.factId),
      citedSourceIds: uniqueSources(scopedWarns),
    });
  }
  sections.push({
    heading: "Evidence Provenance",
    body:
      allCitedSources.length > 0
        ? `Conclusions cite Relate source IDs: ${allCitedSources.join(", ")}.`
        : "No external source IDs were attached to the current facts.",
    citedFactIds: facts.slice(0, 5).map((f) => f.factId),
    citedSourceIds: allCitedSources,
  });

  return finalize("answered", headline, sections);
}
