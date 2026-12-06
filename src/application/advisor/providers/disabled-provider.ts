import type { AdvisorLlmProvider } from "../advisor-service.js";

export class DisabledAdvisorProvider implements AdvisorLlmProvider {
  readonly providerName = "deterministic-disabled";
  readonly mode = "disabled" as const;
}
