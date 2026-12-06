import type {
  AdvisorGroundingCheck,
  AdvisorSection,
  ExplanationFact,
} from "./types.js";

function collectAllowedMonetaryStrings(facts: ExplanationFact[]): Set<string> {
  const allowed = new Set<string>();
  const addMinor = (minor: number | null | undefined) => {
    if (minor === null || minor === undefined || !Number.isFinite(minor)) return;
    const abs = Math.abs(minor);
    const exact = (abs / 100).toFixed(2);
    allowed.add(`$${exact}`);
    if (abs % 100 === 0) {
      allowed.add(`$${Math.round(abs / 100)}`);
    }
    // Also allow comma-formatted e.g. $1,200.00
    const [intPart, decPart] = exact.split(".");
    const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    allowed.add(`$${withCommas}.${decPart}`);
    if (abs % 100 === 0) {
      allowed.add(`$${withCommas}`);
    }
  };

  for (const fact of facts) {
    switch (fact.kind) {
      case "cost_total":
        addMinor(fact.totalMinor);
        addMinor(fact.knownSubtotalMinor);
        break;
      case "cost_line":
        addMinor(fact.amountMinor);
        break;
      case "subscription_dependency":
        addMinor(fact.unitAmountMinor);
        break;
      case "comparison_rank":
        addMinor(fact.totalMinor);
        addMinor(fact.deltaFromLowestMinor);
        break;
      case "storage_alternative":
        addMinor(fact.estimatedIncrementalMinor);
        break;
      case "counterfactual_delta":
        addMinor(fact.currentIncrementalMinor);
        addMinor(fact.hypotheticalIncrementalMinor);
        addMinor(fact.savingsMinor);
        break;
      default:
        break;
    }
  }
  return allowed;
}

const DOLLAR_REGEX = /\$\d[\d,]*(?:\.\d{1,2})?/g;

export function validateAdvisorGrounding(params: {
  headline: string;
  sections: AdvisorSection[];
  citedFactIds: string[];
  citedSourceIds: string[];
  facts: ExplanationFact[];
}): AdvisorGroundingCheck {
  const violations: string[] = [];
  const factById = new Map(params.facts.map((f) => [f.factId, f]));
  const allSourceIds = new Set<string>();
  for (const fact of params.facts) {
    for (const src of fact.sourceIds) {
      allSourceIds.add(src);
    }
  }

  for (const factId of params.citedFactIds) {
    if (!factById.has(factId)) {
      violations.push(`Cited factId '${factId}' does not exist in fact bundle.`);
    }
  }
  for (const srcId of params.citedSourceIds) {
    if (!allSourceIds.has(srcId)) {
      violations.push(`Cited sourceId '${srcId}' does not exist in fact bundle.`);
    }
  }

  for (const section of params.sections) {
    for (const factId of section.citedFactIds) {
      if (!factById.has(factId)) {
        violations.push(
          `Section '${section.heading}' cites unknown factId '${factId}'.`
        );
      }
    }
    for (const srcId of section.citedSourceIds) {
      if (!allSourceIds.has(srcId)) {
        violations.push(
          `Section '${section.heading}' cites unknown sourceId '${srcId}'.`
        );
      }
    }
  }

  const allowedMoney = collectAllowedMonetaryStrings(params.facts);
  const texts = [params.headline, ...params.sections.map((s) => s.body)];
  for (const text of texts) {
    const matches = text.match(DOLLAR_REGEX);
    if (!matches) continue;
    for (const token of matches) {
      if (!allowedMoney.has(token)) {
        violations.push(
          `Monetary figure '${token}' in advisor prose is not backed by any fact in the bundle.`
        );
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}
