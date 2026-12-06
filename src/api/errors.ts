import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { ZodError, type z } from "zod";
import { ApplicationError } from "../application/errors.js";

export interface ErrorResponsePayload {
  error: {
    code: string;
    message: string;
    details: Array<{ path?: string; message: string }>;
  };
}

export function parseOrThrow<T extends z.ZodTypeAny>(
  schema: T,
  data: unknown,
  label = "request"
): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    throw new ApplicationError(
      400,
      "VALIDATION_ERROR",
      `Invalid ${label}.`,
      details
    );
  }
  return result.data;
}

export function apiErrorHandler(
  error: FastifyError | Error,
  request: FastifyRequest,
  reply: FastifyReply
): void {
  if (error instanceof ApplicationError) {
    const payload: ErrorResponsePayload = {
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
      },
    };
    void reply.status(error.statusCode).send(payload);
    return;
  }

  if (error instanceof ZodError) {
    const payload: ErrorResponsePayload = {
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed.",
        details: error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
    };
    void reply.status(400).send(payload);
    return;
  }

  const fastifyErr = error as FastifyError;
  if (
    typeof fastifyErr.statusCode === "number" &&
    fastifyErr.statusCode >= 400 &&
    fastifyErr.statusCode < 500
  ) {
    const payload: ErrorResponsePayload = {
      error: {
        code: "BAD_REQUEST",
        message: fastifyErr.message || "Malformed request.",
        details: [],
      },
    };
    void reply.status(fastifyErr.statusCode).send(payload);
    return;
  }

  request.log.error({ err: error }, "Unhandled internal server error");
  const payload: ErrorResponsePayload = {
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected internal error occurred.",
      details: [],
    },
  };
  void reply.status(500).send(payload);
}
