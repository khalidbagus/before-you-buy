import { z } from "zod";
import {
  capturedRootOfferSchema,
  customSetupSchema,
  integrationRequestSchema,
  timezoneIsoTimestampSchema,
  usageScenarioSchema,
} from "./schemas.js";

export const advisorIntentSchema = z.enum([
  "why_is_this_cheapest",
  "compare_two_products",
  "explain_cost_drivers",
  "explain_hardware_or_subscription_dependency",
  "explain_feature_limitation",
  "explain_compatibility_or_readiness",
  "counterfactual_setup_change",
  "explain_unknowns_and_evidence",
  "unsupported_out_of_scope",
]);

const advisorBaseSchema = z
  .object({
    productIds: z.array(z.string().trim().min(1).max(128)).min(1).max(10),
    primaryProductId: z.string().trim().min(1).max(128).optional(),
    secondaryProductId: z.string().trim().min(1).max(128).optional(),
    setupId: z.string().trim().min(1).max(128).optional(),
    customSetup: customSetupSchema.optional(),
    hypotheticalSetupId: z.string().trim().min(1).max(128).optional(),
    hypotheticalCustomSetup: customSetupSchema.optional(),
    integrations: z.array(integrationRequestSchema).max(20).optional(),
    horizonMonths: z.number().int().min(1).max(60).default(36),
    currency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/)
      .default("USD"),
    region: z.string().trim().min(2).max(16).optional(),
    asOf: timezoneIsoTimestampSchema.optional(),
    analysisMode: z.enum(["illustrative", "verified"]).optional(),
    perspective: z.enum(["baseline", "incremental"]).default("incremental"),
    usageScenario: usageScenarioSchema.optional(),
    capturedRootOffer: capturedRootOfferSchema.optional(),
  })
  .strict();

export const advisorExplainRequestSchema = advisorBaseSchema.extend({
  intent: advisorIntentSchema,
});

export const advisorAskRequestSchema = advisorBaseSchema.extend({
  question: z.string().trim().min(1).max(500),
  preferredIntent: advisorIntentSchema.optional(),
});
