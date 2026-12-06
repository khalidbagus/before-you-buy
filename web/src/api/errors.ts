export type ApiErrorCategory =
  | "network"
  | "validation"
  | "not_found"
  | "unavailable"
  | "server"
  | "invalid_response";

export class ApiClientError extends Error {
  constructor(
    public readonly category: ApiErrorCategory,
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Array<{ path?: string; message: string }> = []
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}
