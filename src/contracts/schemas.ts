import { z } from "zod";

const TIMEZONE_AWARE_ISO_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export const timezoneIsoTimestampSchema = z
  .string()
  .refine(
    (value) =>
      TIMEZONE_AWARE_ISO_REGEX.test(value) && Number.isFinite(Date.parse(value)),
    {
      message:
        "asOf must be a valid timezone-aware ISO-8601 timestamp (e.g. 2026-12-05T00:00:00Z).",
    }
  );

export const catalogContextSchema = z.enum(["illustrative", "commercial"]);

export type UsageProfile = "basic_monitoring" | "recorded_event_history";
export type StoragePreference = "any" | "local" | "cloud";
export type BillingPreference = "monthly" | "annual" | "lowest";

export const usageScenarioSchema = z
  .object({
    installationEnvironment: z.enum(["indoor", "outdoor"]).optional(),
    cloudBackupEnabled: z.boolean().optional(),
    expandedLocalStorage: z.boolean().optional(),
    usageProfile: z.enum(["basic_monitoring", "recorded_event_history"]).optional(),
    storagePreference: z.enum(["any", "local", "cloud"]).optional(),
    billingPreference: z.enum(["monthly", "annual", "lowest"]).optional(),
    customFlags: z.record(z.string(), z.boolean()).optional(),
  })
  .strict();

export const customSetupCapabilitiesSchema = z
  .object({
    wifiBands: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
    ethernetAvailable: z.boolean().optional(),
    ethernetPorts: z.number().int().min(0).max(64).optional(),
    iosVersion: z.string().trim().min(1).max(32).optional(),
    androidVersion: z.string().trim().min(1).max(32).optional(),
    microsdCapacityGb: z.number().nonnegative().max(100_000).optional(),
    explicitlyUnsupported: z
      .array(z.string().trim().min(1).max(64))
      .max(32)
      .optional(),
  })
  .strict();

export const customOwnedProductSchema = z
  .object({
    productId: z.string().trim().min(1).max(128),
    quantity: z.number().int().min(1).max(100),
    firmwareVersion: z.string().trim().min(1).max(64).nullable().optional(),
  })
  .strict();

export const customSetupSchema = z
  .object({
    name: z.string().trim().min(1).max(128).optional(),
    region: z.string().trim().min(2).max(16).optional(),
    currency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    inventoryComplete: z.boolean().optional(),
    ownedProducts: z
      .array(customOwnedProductSchema)
      .max(50)
      .superRefine((items, ctx) => {
        const seen = new Set<string>();
        items.forEach((item, idx) => {
          if (seen.has(item.productId)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [idx, "productId"],
              message: `Duplicate owned productId '${item.productId}' in customSetup.ownedProducts.`,
            });
          }
          seen.add(item.productId);
        });
      })
      .optional(),
    explicitlyAbsentProductIds: z
      .array(z.string().trim().min(1).max(128))
      .max(50)
      .optional(),
    configuredProductIds: z
      .array(z.string().trim().min(1).max(128))
      .max(50)
      .optional(),
    capabilities: customSetupCapabilitiesSchema.optional(),
    ecosystemIds: z.array(z.string().trim().min(1).max(128)).max(20).optional(),
    protocolIds: z.array(z.string().trim().min(1).max(128)).max(20).optional(),
  })
  .strict();

export const integrationRequestSchema = z
  .object({
    targetId: z.string().trim().min(1).max(128),
    targetKind: z.enum(["Ecosystem", "Protocol", "Product"]),
    featureScope: z.string().trim().min(1).max(128),
    mandatory: z.boolean().default(true),
  })
  .strict();

export const compatibilityRequestSchema = z
  .object({
    productId: z.string().trim().min(1).max(128),
    setupId: z.string().trim().min(1).max(128).optional(),
    customSetup: customSetupSchema.optional(),
    integrations: z.array(integrationRequestSchema).max(20).default([]),
    region: z.string().trim().min(2).max(16).optional(),
    asOf: timezoneIsoTimestampSchema.optional(),
    analysisMode: z.enum(["illustrative", "verified"]).optional(),
    usageScenario: usageScenarioSchema.optional(),
    productFirmwareVersion: z.string().trim().min(1).max(64).nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.setupId && data.customSetup) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customSetup"],
        message: "Provide either 'setupId' or 'customSetup', not both.",
      });
    }
  });

export type CompatibilityRequest = z.input<typeof compatibilityRequestSchema>;

export const capturedRootOfferSchema = z
  .object({
    captureToken: z.string().trim().min(1).max(256).optional(),
    boundProductId: z.string().trim().min(1).max(128).optional(),
    amountMinor: z.number().int().min(0).max(100_000_000),
    currency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/, "currency must be a 3-letter uppercase ISO code (e.g. USD)"),
    sellerName: z.string().trim().min(1).max(160).nullable().optional(),
    pageUrl: z.string().trim().min(1).max(1024).nullable().optional(),
    capturedAt: timezoneIsoTimestampSchema.optional(),
    extractionMethod: z.enum(["json_ld", "dom", "manual"]).default("json_ld"),
    userEdited: z.boolean().default(false),
  })
  .strict();

export type CapturedRootOfferInput = z.input<typeof capturedRootOfferSchema>;

export const productCaptureCandidateSchema = z
  .object({
    pageUrl: z.string().trim().min(1).max(1024),
    capturedAt: timezoneIsoTimestampSchema,
    extractionMethod: z.enum(["json_ld", "dom", "manual"]),
    product: z
      .object({
        name: z.string().trim().min(1).max(240).nullable().default(null),
        brand: z.string().trim().min(1).max(128).nullable().default(null),
        manufacturer: z.string().trim().min(1).max(128).nullable().default(null),
        model: z.string().trim().min(1).max(128).nullable().default(null),
        mpn: z.string().trim().min(1).max(128).nullable().default(null),
        gtin: z.string().trim().min(1).max(64).nullable().default(null),
        sku: z.string().trim().min(1).max(128).nullable().default(null),
        variant: z.string().trim().min(1).max(128).nullable().default(null),
      })
      .strict(),
    offer: z
      .object({
        amountMinor: z.number().int().min(0).max(100_000_000).nullable().default(null),
        currency: z
          .string()
          .trim()
          .regex(/^[A-Z]{3}$/)
          .nullable()
          .default(null),
        rawPriceText: z.string().trim().max(64).nullable().optional(),
        availability: z.string().trim().max(64).nullable().default(null),
        sellerName: z.string().trim().max(160).nullable().default(null),
        offerUrl: z.string().trim().max(1024).nullable().default(null),
      })
      .strict(),
    fieldSources: z
      .object({
        name: z.enum(["json_ld", "dom", "manual"]).optional(),
        brand: z.enum(["json_ld", "dom", "manual"]).optional(),
        model: z.enum(["json_ld", "dom", "manual"]).optional(),
        price: z.enum(["json_ld", "dom", "manual"]).optional(),
      })
      .optional(),
    userEditedFields: z.array(z.string().trim().max(64)).max(20).optional(),
    warnings: z.array(z.string().trim().max(128)).max(20).default([]),
  })
  .strict();

export type ProductCaptureCandidateRequest = z.input<typeof productCaptureCandidateSchema>;

export const analyzeProductRequestSchema = z
  .object({
    productId: z.string().trim().min(1).max(128),
    offerId: z.string().trim().min(1).max(128).optional(),
    capturedRootOffer: capturedRootOfferSchema.optional(),
    setupId: z.string().trim().min(1).max(128).optional(),
    customSetup: customSetupSchema.optional(),
    integrations: z.array(integrationRequestSchema).max(20).optional(),
    includeCompatibility: z.boolean().default(true),
    horizonMonths: z.number().int().min(1).max(60),
    currency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/, "currency must be a 3-letter uppercase ISO code (e.g. USD)")
      .default("USD"),
    region: z.string().trim().min(2).max(16).optional(),
    asOf: timezoneIsoTimestampSchema.optional(),
    analysisMode: z.enum(["illustrative", "verified"]).optional(),
    usageScenario: usageScenarioSchema.optional(),
    productFirmwareVersion: z.string().trim().min(1).max(64).nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.setupId && data.customSetup) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customSetup"],
        message: "Provide either 'setupId' or 'customSetup', not both.",
      });
    }
  });

export type AnalyzeProductRequest = z.input<typeof analyzeProductRequestSchema>;

export const compareProductItemSchema = z
  .object({
    productId: z.string().trim().min(1).max(128),
    offerId: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const compareProductsRequestSchema = z
  .object({
    products: z
      .array(z.union([z.string().trim().min(1).max(128), compareProductItemSchema]))
      .min(2)
      .max(5),
    setupId: z.string().trim().min(1).max(128).optional(),
    customSetup: customSetupSchema.optional(),
    integrations: z.array(integrationRequestSchema).max(20).optional(),
    includeCompatibility: z.boolean().default(true),
    horizonMonths: z.number().int().min(1).max(60),
    currency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/, "currency must be a 3-letter uppercase ISO code (e.g. USD)")
      .default("USD"),
    region: z.string().trim().min(2).max(16).optional(),
    asOf: timezoneIsoTimestampSchema.optional(),
    analysisMode: z.enum(["illustrative", "verified"]).optional(),
    usageScenario: usageScenarioSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.setupId && data.customSetup) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customSetup"],
        message: "Provide either 'setupId' or 'customSetup', not both.",
      });
    }
  });

export type CompareProductsRequest = z.input<typeof compareProductsRequestSchema>;

export const listProductsQuerySchema = z
  .object({
    productType: z.enum(["camera", "hub", "accessory", "storage_device"]).optional(),
    category: z.string().trim().min(1).max(128).optional(),
    catalogContext: catalogContextSchema.optional(),
  })
  .strict();

export const catalogContextQuerySchema = z
  .object({
    catalogContext: catalogContextSchema.optional(),
  })
  .strict();

export const productIdParamSchema = z
  .object({
    productId: z.string().trim().min(1).max(128),
  })
  .strict();

export const setupIdParamSchema = z
  .object({
    setupId: z.string().trim().min(1).max(128),
  })
  .strict();

export const productGraphQuerySchema = z
  .object({
    maxDepth: z.coerce.number().int().min(1).max(5).default(5),
    view: z.enum(["all", "ownership", "compatibility", "evidence"]).default("all"),
  })
  .strict();
