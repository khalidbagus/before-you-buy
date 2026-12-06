import type { AdvisorLlmProvider } from "../advisor-service.js";
import { DisabledAdvisorProvider } from "./disabled-provider.js";
import { OpenAiAdvisorProvider } from "./openai-provider.js";

export function createAdvisorProviderFromEnv(): AdvisorLlmProvider {
  const mode = process.env.ADVISOR_LLM_MODE?.trim().toLowerCase();
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (mode === "llm_assisted" && apiKey && apiKey.length > 0) {
    return new OpenAiAdvisorProvider({
      apiKey,
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
    });
  }
  return new DisabledAdvisorProvider();
}
