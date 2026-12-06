import { sha256HexSync } from "../../shared/crypto.js";
import {
  buildDeterministicExplanation,
  classifyQuestionIntent,
} from "../../domain/advisor/templates.js";
import {
  SUPPORTED_ADVISOR_INTENTS,
  type AdvisorIntent,
  type AdvisorResponse,
  type ExplanationFact,
} from "../../domain/advisor/types.js";
import { validateAdvisorGrounding } from "../../domain/advisor/validator.js";
import type { CapturedRootOfferInput } from "../../contracts/schemas.js";
import type { CustomUserSetupInput } from "../../domain/setup/types.js";
import { ApplicationError } from "../errors.js";
import type { OwnershipAnalysisResponse } from "../ownership-analysis-service.js";
import type { ProductComparisonResponse } from "../product-comparison-service.js";
import { buildFactBundle } from "./fact-bundle-builder.js";
import type { AdvisorIntelligenceTools } from "./intelligence-tools.js";

export interface AdvisorLlmProvider {
  readonly providerName: string;
  readonly mode: "disabled" | "llm_assisted";
  interpretIntent?(input: {
    question: string;
    hasComparison: boolean;
    hasHypotheticalSetup: boolean;
  }): Promise<AdvisorIntent | null>;
  phraseExplanation?(input: {
    intent: AdvisorIntent;
    question: string;
    facts: ExplanationFact[];
    deterministicDraft: AdvisorResponse;
  }): Promise<{
    headline: string;
    sections: AdvisorResponse["sections"];
    citedFactIds: string[];
    citedSourceIds: string[];
  } | null>;
}

export interface AdvisorExplainInput {
  intent: AdvisorIntent;
  productIds: string[];
  primaryProductId?: string;
  secondaryProductId?: string;
  setupId?: string;
  customSetup?: CustomUserSetupInput;
  hypotheticalSetupId?: string;
  hypotheticalCustomSetup?: CustomUserSetupInput;
  integrations?: Array<{
    targetId: string;
    targetKind: "Ecosystem" | "Protocol" | "Product";
    featureScope: string;
    mandatory: boolean;
  }>;
  horizonMonths: number;
  currency?: string;
  region?: string;
  asOf?: string;
  analysisMode?: "illustrative" | "verified";
  perspective?: "baseline" | "incremental";
  usageScenario?: {
    installationEnvironment?: "indoor" | "outdoor";
    cloudBackupEnabled?: boolean;
    expandedLocalStorage?: boolean;
    usageProfile?: "basic_monitoring" | "recorded_event_history";
    storagePreference?: "any" | "local" | "cloud";
    billingPreference?: "monthly" | "annual" | "lowest";
    customFlags?: Record<string, boolean>;
  };
  capturedRootOffer?: CapturedRootOfferInput;
}

export interface AdvisorAskInput extends Omit<AdvisorExplainInput, "intent"> {
  question: string;
  preferredIntent?: AdvisorIntent;
}

export class AdvisorService {
  constructor(
    private readonly tools: AdvisorIntelligenceTools,
    private readonly provider?: AdvisorLlmProvider
  ) {}

  getCapabilities() {
    const providerMode = this.provider?.mode ?? "disabled";
    return {
      mode: providerMode,
      providerName: this.provider?.providerName ?? "deterministic-disabled",
      llmAssistedAvailable: providerMode === "llm_assisted",
      supportedIntents: [...SUPPORTED_ADVISOR_INTENTS],
      readOnly: true,
    };
  }

  private computeContextSignature(input: {
    productIds: string[];
    setupId?: string;
    hypotheticalSetupId?: string;
    horizonMonths: number;
    perspective: string;
    usageScenario?: AdvisorExplainInput["usageScenario"];
    integrations?: AdvisorExplainInput["integrations"];
    capturedRootOffer?: AdvisorExplainInput["capturedRootOffer"];
  }): string {
    const normalized = JSON.stringify({
      productIds: [...input.productIds].sort(),
      setupId: input.setupId ?? null,
      hypotheticalSetupId: input.hypotheticalSetupId ?? null,
      horizonMonths: input.horizonMonths,
      perspective: input.perspective,
      usageScenario: input.usageScenario ?? null,
      integrations: input.integrations ?? [],
      capturedRootOffer: input.capturedRootOffer
        ? {
            amountMinor: input.capturedRootOffer.amountMinor,
            currency: input.capturedRootOffer.currency,
            hasToken: Boolean(input.capturedRootOffer.captureToken),
          }
        : null,
    });
    return sha256HexSync(normalized).slice(0, 16);
  }

  private async collectContextAndFacts(input: AdvisorExplainInput): Promise<{
    analyses: OwnershipAnalysisResponse[];
    comparison: ProductComparisonResponse | null;
    facts: ExplanationFact[];
    perspective: "baseline" | "incremental";
    currency: string;
    contextSignature: string;
  }> {
    if (input.productIds.length === 0) {
      throw new ApplicationError(
        400,
        "ADVISOR_NO_PRODUCTS",
        "Provide at least one productId for advisor explanation."
      );
    }

    const perspective = input.perspective ?? "incremental";
    const currency = input.currency ?? "USD";
    const effectiveAsOf = input.asOf ?? new Date().toISOString();

    let comparison: ProductComparisonResponse | null = null;
    let analyses: OwnershipAnalysisResponse[];

    if (input.productIds.length >= 2) {
      comparison = await this.tools.compareProducts({
        products: input.productIds,
        setupId: input.setupId,
        customSetup: input.customSetup,
        integrations: input.integrations,
        includeCompatibility: true,
        horizonMonths: input.horizonMonths,
        currency,
        region: input.region,
        asOf: effectiveAsOf,
        analysisMode: input.analysisMode,
        usageScenario: input.usageScenario,
      });
      analyses = comparison.analyses;
    } else {
      const single = await this.tools.analyzeProduct({
        productId: input.productIds[0],
        setupId: input.setupId,
        customSetup: input.customSetup,
        integrations: input.integrations,
        includeCompatibility: true,
        horizonMonths: input.horizonMonths,
        currency,
        region: input.region,
        asOf: effectiveAsOf,
        analysisMode: input.analysisMode,
        usageScenario: input.usageScenario,
        ...(input.capturedRootOffer
          ? { capturedRootOffer: input.capturedRootOffer }
          : {}),
      });
      analyses = [single];
    }

    let counterfactual: {
      baselineLabel: string;
      hypotheticalLabel: string;
      hypotheticalAnalyses: OwnershipAnalysisResponse[];
    } | null = null;

    if (input.hypotheticalSetupId || input.hypotheticalCustomSetup) {
      const hypotheticalAnalyses: OwnershipAnalysisResponse[] = [];
      for (const productId of input.productIds) {
        const hyp = await this.tools.analyzeProduct({
          productId,
          setupId: input.hypotheticalSetupId,
          customSetup: input.hypotheticalCustomSetup,
          integrations: input.integrations,
          includeCompatibility: true,
          horizonMonths: input.horizonMonths,
          currency,
          region: input.region,
          asOf: effectiveAsOf,
          analysisMode: input.analysisMode,
          usageScenario: input.usageScenario,
          ...(input.productIds.length === 1 && input.capturedRootOffer
            ? { capturedRootOffer: input.capturedRootOffer }
            : {}),
        });
        hypotheticalAnalyses.push(hyp);
      }
      counterfactual = {
        baselineLabel: input.setupId ?? input.customSetup?.name ?? "Current setup",
        hypotheticalLabel:
          input.hypotheticalSetupId ??
          input.hypotheticalCustomSetup?.name ??
          "Hypothetical setup",
        hypotheticalAnalyses,
      };
    }

    const facts = buildFactBundle({
      analyses,
      comparison,
      perspective,
      counterfactual,
    });

    const contextSignature = this.computeContextSignature({
      productIds: input.productIds,
      setupId: input.setupId,
      hypotheticalSetupId: input.hypotheticalSetupId,
      horizonMonths: input.horizonMonths,
      perspective,
      usageScenario: input.usageScenario,
      integrations: input.integrations,
      capturedRootOffer: input.capturedRootOffer,
    });

    return {
      analyses,
      comparison,
      facts,
      perspective,
      currency,
      contextSignature,
    };
  }

  async explain(input: AdvisorExplainInput): Promise<AdvisorResponse> {
    const { analyses, facts, perspective, currency, contextSignature } =
      await this.collectContextAndFacts(input);

    return buildDeterministicExplanation({
      intent: input.intent,
      facts,
      primaryProductId: input.primaryProductId ?? input.productIds[0],
      secondaryProductId: input.secondaryProductId ?? input.productIds[1],
      catalogContext: analyses[0]?.catalogContext ?? "illustrative",
      currency,
      horizonMonths: input.horizonMonths,
      perspective,
      contextSignature,
    });
  }

  private detectRequestedHorizonMonths(question: string): number | null {
    const match = /\b(\d{1,2})\s*(months?|mos?|mo|years?|yrs?|yr)\b/i.exec(
      question
    );
    if (!match) return null;
    const rawNum = Number(match[1]);
    if (!Number.isSafeInteger(rawNum) || rawNum <= 0) return null;
    const unit = match[2].toLowerCase();
    return unit.startsWith("y") ? rawNum * 12 : rawNum;
  }

  async ask(input: AdvisorAskInput): Promise<AdvisorResponse> {
    const requestedHorizon = this.detectRequestedHorizonMonths(input.question);
    if (
      requestedHorizon !== null &&
      requestedHorizon !== input.horizonMonths
    ) {
      const perspective =
        input.perspective ?? (input.setupId || input.customSetup ? "incremental" : "baseline");
      const contextSignature = this.computeContextSignature({
        productIds: input.productIds,
        setupId: input.setupId,
        hypotheticalSetupId: input.hypotheticalSetupId,
        horizonMonths: input.horizonMonths,
        perspective,
        usageScenario: input.usageScenario,
        integrations: input.integrations,
      });
      return {
        intent: "unsupported_out_of_scope",
        status: "unsupported",
        mode: "deterministic",
        fallbackUsed: false,
        catalogContext: input.productIds.some((id) => id.startsWith("prod-comm-"))
          ? "commercial"
          : "illustrative",
        headline: `Your question asks about a ${requestedHorizon}-month horizon, but the active scenario is calculated over ${input.horizonMonths} months.`,
        sections: [
          {
            heading: "Scenario Horizon Mismatch",
            body: `Switch the analysis horizon to ${requestedHorizon} months (supported: 12, 36, or 60 months) to evaluate ${requestedHorizon}-month ownership costs without misrepresenting the ${input.horizonMonths}-month calculation.`,
            citedFactIds: [],
            citedSourceIds: [],
          },
        ],
        citedFactIds: [],
        citedSourceIds: [],
        facts: [],
        groundingCheck: {
          passed: true,
          violations: [],
        },
        contextSignature,
        followUpSuggestions: [
          {
            label: "Explain current horizon",
            intent: "explain_cost_drivers",
            question: `What drives the total ownership cost over ${input.horizonMonths} months?`,
          },
        ],
      };
    }

    const hasComparison = input.productIds.length >= 2;
    const hasHypotheticalSetup = Boolean(
      input.hypotheticalSetupId || input.hypotheticalCustomSetup
    );

    let intent: AdvisorIntent =
      input.preferredIntent ??
      classifyQuestionIntent({
        question: input.question,
        hasComparison,
        hasHypotheticalSetup,
      });

    if (
      !input.preferredIntent &&
      this.provider?.mode === "llm_assisted" &&
      this.provider.interpretIntent
    ) {
      try {
        const llmIntent = await this.provider.interpretIntent({
          question: input.question,
          hasComparison,
          hasHypotheticalSetup,
        });
        if (llmIntent) {
          intent = llmIntent;
        }
      } catch {
        // Keep deterministic intent classification on provider failure
      }
    }

    const { analyses, facts, perspective, currency, contextSignature } =
      await this.collectContextAndFacts({
        ...input,
        intent,
      });

    const deterministic = buildDeterministicExplanation({
      intent,
      question: input.question,
      facts,
      primaryProductId: input.primaryProductId ?? input.productIds[0],
      secondaryProductId: input.secondaryProductId ?? input.productIds[1],
      catalogContext: analyses[0]?.catalogContext ?? "illustrative",
      currency,
      horizonMonths: input.horizonMonths,
      perspective,
      contextSignature,
    });

    if (
      deterministic.status === "unsupported" ||
      this.provider?.mode !== "llm_assisted" ||
      !this.provider.phraseExplanation
    ) {
      return deterministic;
    }

    try {
      const phrased = await this.provider.phraseExplanation({
        intent,
        question: input.question,
        facts,
        deterministicDraft: deterministic,
      });
      if (!phrased) {
        return { ...deterministic, fallbackUsed: true };
      }

      const groundingCheck = validateAdvisorGrounding({
        headline: phrased.headline,
        sections: phrased.sections,
        citedFactIds: phrased.citedFactIds,
        citedSourceIds: phrased.citedSourceIds,
        facts,
      });

      if (!groundingCheck.passed) {
        return {
          ...deterministic,
          fallbackUsed: true,
        };
      }

      return {
        ...deterministic,
        mode: "llm_assisted",
        fallbackUsed: false,
        headline: phrased.headline,
        sections: phrased.sections,
        citedFactIds: phrased.citedFactIds,
        citedSourceIds: phrased.citedSourceIds,
        groundingCheck,
      };
    } catch {
      return {
        ...deterministic,
        fallbackUsed: true,
      };
    }
  }
}
