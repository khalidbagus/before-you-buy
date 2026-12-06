import fs from "node:fs";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { type AdvisorLlmProvider } from "../application/advisor/advisor-service.js";
import { createAdvisorProviderFromEnv } from "../application/advisor/providers/index.js";
import type { GraphRepository } from "../graph/repository.js";
import { createIntelligenceServices } from "../runtime/compose-services.js";
import { apiErrorHandler } from "./errors.js";
import { registerAdvisorRoutes } from "./routes/advisor.js";
import { registerAnalyzeRoute } from "./routes/analyze.js";
import { registerCaptureRoute } from "./routes/capture.js";
import { registerCompareRoute } from "./routes/compare.js";
import { registerCompatibilityRoute } from "./routes/compatibility.js";
import { registerHealthRoute } from "./routes/health.js";
import { registerProductRoutes } from "./routes/products.js";
import { registerSetupOptionsRoute } from "./routes/setup-options.js";
import { registerSetupRoutes } from "./routes/setups.js";

export interface BuildAppOptions {
  repo: GraphRepository;
  priceMaxAgeDays?: number;
  logLevel?: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  staticDir?: string;
  allowedExtensionOrigins?: string[];
  advisorProvider?: AdvisorLlmProvider;
}

const LOOPBACK_HOST_REGEX =
  /^(?:127\.0\.0\.1|localhost|\[::1\]|::1)(?::\d{1,5})?$/i;
const LOOPBACK_ORIGIN_REGEX =
  /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i;
const CHROME_EXT_ORIGIN_REGEX = /^chrome-extension:\/\/[a-p]{32}$/;

function isAllowedOrigin(
  originHeader: string,
  explicitExtOrigins: Set<string> | null
): boolean {
  if (LOOPBACK_ORIGIN_REGEX.test(originHeader)) {
    return true;
  }
  if (explicitExtOrigins !== null) {
    return explicitExtOrigins.has(originHeader);
  }
  // Unpacked local development extension IDs vary across laptops until pinned via ALLOWED_EXTENSION_ORIGINS
  return CHROME_EXT_ORIGIN_REGEX.test(originHeader);
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    logger:
      options.logLevel === "silent"
        ? false
        : { level: options.logLevel ?? "info" },
    bodyLimit: 65_536,
  });

  app.setErrorHandler(apiErrorHandler);

  const {
    analysisService,
    compatibilityService,
    comparisonService,
    captureService,
    advisorService,
  } = createIntelligenceServices(options.repo, {
    priceMaxAgeDays: options.priceMaxAgeDays ?? 30,
    advisorProvider: options.advisorProvider ?? createAdvisorProviderFromEnv(),
  });

  const envOriginsRaw = process.env.ALLOWED_EXTENSION_ORIGINS?.trim();
  const configuredExtOrigins = options.allowedExtensionOrigins
    ? new Set(options.allowedExtensionOrigins)
    : envOriginsRaw
      ? new Set(
          envOriginsRaw
            .split(",")
            .map((v) => v.trim())
            .filter((v) => v.length > 0)
        )
      : null;

  app.addHook("onRequest", async (request, reply) => {
    const hostHeader = request.headers.host;
    if (hostHeader && !LOOPBACK_HOST_REGEX.test(hostHeader)) {
      return reply.status(403).send({
        error: {
          code: "FORBIDDEN_HOST",
          message: "Host header must resolve to a local loopback address.",
          details: [],
        },
      });
    }

    const originHeader = request.headers.origin;
    if (originHeader) {
      if (!isAllowedOrigin(originHeader, configuredExtOrigins)) {
        return reply.status(403).send({
          error: {
            code: "FORBIDDEN_ORIGIN",
            message:
              "Origin is not authorized to access local BeforeYouBuy endpoints.",
            details: [],
          },
        });
      }
      reply.header("Vary", "Origin");
      reply.header("Access-Control-Allow-Origin", originHeader);
      reply.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      reply.header("Access-Control-Allow-Headers", "Content-Type");
    }

    if (request.method === "OPTIONS") {
      return reply.status(204).send();
    }
  });

  registerHealthRoute(app, options.repo);
  registerProductRoutes(app, options.repo);
  registerAnalyzeRoute(app, analysisService);
  registerCompatibilityRoute(app, compatibilityService);
  registerCompareRoute(app, comparisonService);
  registerCaptureRoute(app, captureService);
  registerSetupRoutes(app, options.repo);
  registerSetupOptionsRoute(app, options.repo);
  registerAdvisorRoutes(app, advisorService);

  // Read-only synthetic retailer fixtures for reproducible M6 extraction & Chrome E2E verification
  const fixturesRoot = path.resolve(
    process.cwd(),
    "tests",
    "fixtures",
    "retailers"
  );
  app.get<{ Params: { slug: string } }>(
    "/fixtures/retailers/:slug",
    async (request, reply) => {
      const slug = request.params.slug;
      if (!/^[a-z0-9-]+\.html$/.test(slug)) {
        return reply.status(400).send({
          error: {
            code: "INVALID_FIXTURE_SLUG",
            message: "Invalid retailer fixture slug.",
            details: [],
          },
        });
      }
      const resolvedPath = path.resolve(fixturesRoot, slug);
      if (
        !resolvedPath.startsWith(fixturesRoot + path.sep) ||
        !fs.existsSync(resolvedPath)
      ) {
        return reply.status(404).send({
          error: {
            code: "FIXTURE_NOT_FOUND",
            message: `Retailer fixture '${slug}' not found.`,
            details: [],
          },
        });
      }
      const html = fs.readFileSync(resolvedPath, "utf-8");
      return reply.type("text/html; charset=utf-8").send(html);
    }
  );

  if (
    options.staticDir &&
    fs.existsSync(path.join(options.staticDir, "index.html"))
  ) {
    app.register(fastifyStatic, {
      root: options.staticDir,
      prefix: "/",
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      const rawPath = request.url.split("?")[0] ?? "/";
      const isApiOrHealth =
        rawPath === "/health" ||
        rawPath === "/api" ||
        rawPath.startsWith("/api/");
      const hasFileExtension = path.posix.extname(rawPath) !== "";

      if (
        isApiOrHealth ||
        hasFileExtension ||
        (request.method !== "GET" && request.method !== "HEAD")
      ) {
        return reply.status(404).send({
          error: {
            code: "NOT_FOUND",
            message: `Route ${request.method} ${rawPath} not found.`,
            details: [],
          },
        });
      }

      return reply.sendFile("index.html");
    });
  }

  return app;
}
