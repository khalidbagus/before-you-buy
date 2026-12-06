# BeforeYouBuy Advisor Architecture (M7)

## Overview
"Ask BeforeYouBuy" is a **read-only, graph-grounded purchase advisor** built on top of Relate by Neo4j and the deterministic M3/M4/M6.2 ownership & compatibility engines.

## Layers
1. **Read-Only Intelligence Tools (`src/application/advisor/intelligence-tools.ts`)**
   - Wraps `OwnershipAnalysisService`, `ProductComparisonService`, and read-only `GraphRepository` queries.
   - Exposes zero write or mutation methods on Relate.
2. **Typed Fact Bundle Builder (`src/application/advisor/fact-bundle-builder.ts`)**
   - Converts deterministic analysis, comparison, feature-fulfillment, compatibility, and counterfactual setup results into a discriminated union of `ExplanationFact` records (`cost_total`, `cost_line`, `hardware_dependency`, `subscription_dependency`, `feature_fulfillment`, `requirement_finding`, `integration_finding`, `comparison_rank`, `storage_alternative`, `counterfactual_delta`, `unknown_or_warning`).
3. **Deterministic Templates & Intent Router (`src/domain/advisor/templates.ts`)**
   - Classifies natural-language questions into typed `AdvisorIntent`s (including `unsupported_out_of_scope`) and synthesizes structured sections strictly from `ExplanationFact[]`.
4. **Optional LLM-Assisted Provider (`src/application/advisor/providers/`)**
   - Disabled by default (`ADVISOR_LLM_MODE=disabled`).
   - When explicitly enabled (`ADVISOR_LLM_MODE=llm_assisted` + `OPENAI_API_KEY`), runs a bounded 2-stage pipeline (intent interpretation -> explanation phrasing referencing validated `factIds`), followed by strict post-validation and automatic deterministic fallback.
5. **REST Endpoints (`src/api/routes/advisor.ts`)**
   - `GET /api/advisor/capabilities`
   - `POST /api/advisor/explain`
   - `POST /api/advisor/ask`
