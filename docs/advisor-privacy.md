# Advisor Privacy & Security Guardrails (M7)

## Local-First Default
- By default (`ADVISOR_LLM_MODE=disabled`), **zero external network calls** are made by the advisor. All intent routing, counterfactual computation, and explanation generation run locally in-process against Relate.

## Outbound Data Minimization (When `llm_assisted` Is Enabled)
Before any request is sent to an external LLM endpoint (`src/application/advisor/providers/openai-provider.ts`):
- `sanitizeOutboundAdvisorText()` strips `captureToken` values, API keys (`sk-...`), `Bearer ...` tokens, and raw HTML / `<script>` tags.
- Only the sanitized user question, classified intent, and structured `ExplanationFact` JSON are sent.
- User setup IDs are treated as local preset labels; no browser cookies, local storage dumps, or retailer DOM HTML are ever transmitted.
- Extension `captureToken`s remain strictly local to `CaptureSessionRegistry` on loopback.
