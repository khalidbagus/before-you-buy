import { IntelligenceClientError } from "../../../src/runtime/worker-intelligence-client";
import {
  ensureWorkerRuntimeInitialized,
  getSingletonWorkerClient,
  getTransportMode,
  reportWorkerFatalFailure,
} from "../state/runtime-context";
import type {
  AdvisorCapabilitiesDto,
  AdvisorIntentDto,
  AdvisorRequestBaseDto,
  AdvisorResponseDto,
  AnalyzeProductRequestDto,
  CompatibilityAnalysisResponseDto,
  CompatibilityRequestDto,
  CompareProductsRequestDto,
  GraphViewMode,
  HealthResponse,
  OwnershipAnalysisResponseDto,
  ProductComparisonResponseDto,
  ProductDetailResponse,
  ProductGraphResponseDto,
  ProductListItem,
  ProductListResponse,
  ProductType,
  SetupOptionsResponseDto,
  UserSetupDetailResponseDto,
} from "./contracts";
import { ApiClientError } from "./errors";

async function requestJson<T>(
  url: string,
  init: RequestInit = {}
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiClientError(
      "network",
      0,
      "NETWORK_ERROR",
      "Could not reach the local BeforeYouBuy analysis server. Ensure the API server is running."
    );
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new ApiClientError(
      "invalid_response",
      response.status,
      "INVALID_JSON",
      "The analysis server returned an unreadable response."
    );
  }

  if (!response.ok) {
    const errObj =
      parsed &&
      typeof parsed === "object" &&
      "error" in parsed &&
      parsed.error &&
      typeof parsed.error === "object"
        ? (parsed.error as {
            code?: string;
            message?: string;
            details?: Array<{ path?: string; message: string }>;
          })
        : null;

    const code = errObj?.code ?? `HTTP_${response.status}`;
    const message =
      errObj?.message ?? `Request failed with status ${response.status}.`;
    const details = Array.isArray(errObj?.details) ? errObj.details : [];

    const category =
      response.status === 404
        ? "not_found"
        : response.status === 503
          ? "unavailable"
          : response.status >= 400 && response.status < 500
            ? "validation"
            : "server";

    throw new ApiClientError(category, response.status, code, message, details);
  }

  return parsed as T;
}

function mapWorkerErrorToApiClientError(err: unknown): never {
  if (err instanceof DOMException && err.name === "AbortError") {
    throw err;
  }
  if (err instanceof ApiClientError) {
    throw err;
  }
  if (err instanceof IntelligenceClientError) {
    reportWorkerFatalFailure(err);
    const status = err.statusCode ?? 500;
    const category =
      status === 404
        ? "not_found"
        : status === 503 || status === 504 || err.code === "RUNTIME_NOT_READY"
          ? "unavailable"
          : status >= 400 && status < 500
            ? "validation"
            : "server";
    throw new ApiClientError(
      category,
      status,
      err.code,
      err.message,
      err.details ?? []
    );
  }
  throw new ApiClientError(
    "server",
    500,
    "WORKER_ERROR",
    err instanceof Error ? err.message : "Worker intelligence call failed."
  );
}

async function runInWorker<T>(
  fn: (client: ReturnType<typeof getSingletonWorkerClient>) => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  try {
    await ensureWorkerRuntimeInitialized(false);
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    const client = getSingletonWorkerClient();

    if (!signal) {
      return await fn(client);
    }

    return await new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        reject(new DOMException("Aborted", "AbortError"));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      fn(client).then(
        (res) => {
          signal.removeEventListener("abort", onAbort);
          resolve(res);
        },
        (err) => {
          signal.removeEventListener("abort", onAbort);
          reject(err);
        }
      );
    });
  } catch (err) {
    return mapWorkerErrorToApiClientError(err);
  }
}

export const apiClient = {
  async getHealth(signal?: AbortSignal): Promise<HealthResponse> {
    if (getTransportMode() === "http") {
      return requestJson<HealthResponse>("/health", { signal });
    }
    return runInWorker(async (client) => {
      const status = await client.getRuntimeStatus();
      const ready = status.state === "READY";
      return {
        status: ready ? "ok" : "unavailable",
        database: ready ? "ready" : "unavailable",
      };
    }, signal);
  },

  async listProducts(
    filter: {
      productType?: ProductType;
      category?: string;
      catalogContext?: "illustrative" | "commercial";
    } = {},
    signal?: AbortSignal
  ): Promise<ProductListResponse> {
    if (getTransportMode() === "http") {
      const params = new URLSearchParams();
      if (filter.productType) params.set("productType", filter.productType);
      if (filter.category) params.set("category", filter.category);
      if (filter.catalogContext) params.set("catalogContext", filter.catalogContext);
      const qs = params.toString();
      return requestJson<ProductListResponse>(
        `/api/products${qs ? `?${qs}` : ""}`,
        { signal }
      );
    }
    return runInWorker(async (client) => {
      const catalogContext = filter.catalogContext ?? "illustrative";
      const res = await client.listProducts({
        productType: filter.productType,
        category: filter.category,
        catalogContext,
        includeOfferSummary: true,
      });
      const entries = res.products as unknown as Array<{
        product: ProductListItem;
        lowestOfferSummary: ProductListItem["lowestOfferSummary"];
      }>;
      const products: ProductListItem[] = entries.map(
        ({ product: p, lowestOfferSummary }) => ({
          productId: p.productId,
          name: p.name,
          manufacturer: p.manufacturer,
          model: p.model,
          variant: p.variant,
          productType: p.productType,
          productConfiguration: p.productConfiguration ?? null,
          category: p.category,
          region: p.region,
          catalogContext: p.catalogContext ?? "illustrative",
          dataClassification: p.dataClassification,
          catalogCoverage: p.catalogCoverage,
          lowestOfferSummary,
        })
      );
      return {
        count: products.length,
        catalogContext,
        filters: {
          productType: filter.productType ?? null,
          category: filter.category ?? null,
          catalogContext,
        },
        products,
      };
    }, signal);
  },

  async getProduct(
    productId: string,
    signal?: AbortSignal
  ): Promise<ProductDetailResponse> {
    if (getTransportMode() === "http") {
      return requestJson<ProductDetailResponse>(
        `/api/products/${encodeURIComponent(productId)}`,
        { signal }
      );
    }
    return runInWorker(
      (client) =>
        client.getProduct(productId) as unknown as Promise<ProductDetailResponse>,
      signal
    );
  },

  async getProductGraph(
    productId: string,
    options: { maxDepth?: number; view?: GraphViewMode } = {},
    signal?: AbortSignal
  ): Promise<ProductGraphResponseDto> {
    if (getTransportMode() === "http") {
      const params = new URLSearchParams();
      if (options.maxDepth !== undefined) {
        params.set("maxDepth", String(options.maxDepth));
      }
      if (options.view) {
        params.set("view", options.view);
      }
      const qs = params.toString();
      return requestJson<ProductGraphResponseDto>(
        `/api/products/${encodeURIComponent(productId)}/graph${qs ? `?${qs}` : ""}`,
        { signal }
      );
    }
    return runInWorker(
      (client) =>
        client.getProductGraph({
          productId,
          maxDepth: options.maxDepth,
          view: options.view,
        }) as unknown as Promise<ProductGraphResponseDto>,
      signal
    );
  },

  async getSetupOptions(
    catalogContext?: "illustrative" | "commercial",
    signal?: AbortSignal
  ): Promise<SetupOptionsResponseDto> {
    if (getTransportMode() === "http") {
      const qs = catalogContext
        ? `?catalogContext=${encodeURIComponent(catalogContext)}`
        : "";
      return requestJson<SetupOptionsResponseDto>(`/api/setup-options${qs}`, {
        signal,
      });
    }
    return runInWorker(
      (client) =>
        client.getSetupOptions({
          catalogContext,
        }) as unknown as Promise<SetupOptionsResponseDto>,
      signal
    );
  },

  async getSetup(
    setupId: string,
    signal?: AbortSignal
  ): Promise<UserSetupDetailResponseDto> {
    if (getTransportMode() === "http") {
      return requestJson<UserSetupDetailResponseDto>(
        `/api/setups/${encodeURIComponent(setupId)}`,
        { signal }
      );
    }
    return runInWorker(
      (client) =>
        client.getSetup(setupId) as unknown as Promise<UserSetupDetailResponseDto>,
      signal
    );
  },

  async analyzeProduct(
    request: AnalyzeProductRequestDto,
    signal?: AbortSignal
  ): Promise<OwnershipAnalysisResponseDto> {
    if (getTransportMode() === "http") {
      return requestJson<OwnershipAnalysisResponseDto>("/api/analyze", {
        method: "POST",
        body: JSON.stringify(request),
        signal,
      });
    }
    return runInWorker(
      (client) =>
        client.analyzeOwnership(
          request as unknown as Parameters<typeof client.analyzeOwnership>[0]
        ) as unknown as Promise<OwnershipAnalysisResponseDto>,
      signal
    );
  },

  async compareProducts(
    request: CompareProductsRequestDto,
    signal?: AbortSignal
  ): Promise<ProductComparisonResponseDto> {
    if (getTransportMode() === "http") {
      return requestJson<ProductComparisonResponseDto>("/api/compare", {
        method: "POST",
        body: JSON.stringify(request),
        signal,
      });
    }
    return runInWorker(
      (client) =>
        client.compareProducts(
          request as unknown as Parameters<typeof client.compareProducts>[0]
        ) as unknown as Promise<ProductComparisonResponseDto>,
      signal
    );
  },

  async analyzeCompatibility(
    request: CompatibilityRequestDto,
    signal?: AbortSignal
  ): Promise<CompatibilityAnalysisResponseDto> {
    if (getTransportMode() === "http") {
      return requestJson<CompatibilityAnalysisResponseDto>(
        "/api/compatibility",
        {
          method: "POST",
          body: JSON.stringify(request),
          signal,
        }
      );
    }
    return runInWorker(
      (client) =>
        client.analyzeCompatibility(
          request as unknown as Parameters<typeof client.analyzeCompatibility>[0]
        ) as unknown as Promise<CompatibilityAnalysisResponseDto>,
      signal
    );
  },

  async getAdvisorCapabilities(
    signal?: AbortSignal
  ): Promise<AdvisorCapabilitiesDto> {
    if (getTransportMode() === "http") {
      return requestJson<AdvisorCapabilitiesDto>("/api/advisor/capabilities", {
        signal,
      });
    }
    return runInWorker(
      (client) =>
        client.getAdvisorCapabilities() as unknown as Promise<AdvisorCapabilitiesDto>,
      signal
    );
  },

  async explainWithAdvisor(
    request: AdvisorRequestBaseDto & { intent: AdvisorIntentDto },
    signal?: AbortSignal
  ): Promise<AdvisorResponseDto> {
    if (getTransportMode() === "http") {
      return requestJson<AdvisorResponseDto>("/api/advisor/explain", {
        method: "POST",
        body: JSON.stringify(request),
        signal,
      });
    }
    return runInWorker(
      (client) =>
        client.explain(
          request as unknown as Parameters<typeof client.explain>[0]
        ) as unknown as Promise<AdvisorResponseDto>,
      signal
    );
  },

  async askAdvisor(
    request: AdvisorRequestBaseDto & {
      question: string;
      preferredIntent?: AdvisorIntentDto;
    },
    signal?: AbortSignal
  ): Promise<AdvisorResponseDto> {
    if (getTransportMode() === "http") {
      return requestJson<AdvisorResponseDto>("/api/advisor/ask", {
        method: "POST",
        body: JSON.stringify(request),
        signal,
      });
    }
    return runInWorker(
      (client) =>
        client.ask(
          request as unknown as Parameters<typeof client.ask>[0]
        ) as unknown as Promise<AdvisorResponseDto>,
      signal
    );
  },
};
