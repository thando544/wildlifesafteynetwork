const responses = {
  INVALID_REQUEST: [400, "Invalid request."],
  INVALID_JSON: [400, "Request body must contain valid JSON."],
  UNAUTHENTICATED: [401, "Authentication is required."],
  FORBIDDEN: [403, "Access denied."],
  NOT_FOUND: [404, "Resource not found."],
  CONFLICT: [409, "Request conflicts with the current state."],
  PAYLOAD_TOO_LARGE: [413, "Request body exceeds the size limit."],
  UNSUPPORTED_MEDIA_TYPE: [415, "Unsupported content encoding or character set."],
  RATE_LIMITED: [429, "Too many requests."],
  INTERNAL_ERROR: [500, "An unexpected error occurred."],
  SERVICE_UNAVAILABLE: [503, "Service is not ready."],
} as const;

export type ErrorCode = keyof typeof responses;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode) {
    const [status, message] = responses[code];
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function publicError(error: unknown) {
  const code = error instanceof AppError ? error.code : "INTERNAL_ERROR";
  const [status, message] = responses[code];
  return { code, status, message };
}
