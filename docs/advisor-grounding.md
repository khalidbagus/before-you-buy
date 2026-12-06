# Advisor Grounding & Fact Validation (M7)

## Grounding Guarantees
Every advisor response passes through `validateAdvisorGrounding` (`src/domain/advisor/validator.ts`) before being returned:
1. **Fact-ID Integrity:** Every `factId` in `citedFactIds` and `sections[].citedFactIds` must exist in the current `ExplanationFact[]` bundle.
2. **Source-ID Integrity:** Every `sourceId` in `citedSourceIds` and `sections[].citedSourceIds` must exist in the current fact bundle's Relate `Source` provenance.
3. **Monetary Figure Verification:** Every dollar amount (`$X.YY` or `$X`) appearing in `headline` or `sections[].body` must match a monetary amount present in the `ExplanationFact[]` bundle.

## Automatic Deterministic Fallback
If an optional LLM provider:
- invents a price not present in the fact bundle,
- cites an unknown `factId` or `sourceId`,
- succumbs to a prompt injection attempting to alter costs, or
- fails / times out / returns malformed JSON,

`AdvisorService.ask()` discards the LLM output and returns the deterministic graph-grounded explanation with `mode: "deterministic"` and `fallbackUsed: true`.
