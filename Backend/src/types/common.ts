export interface HealthResponse {
  status: "ok";
}

export interface ErrorResponse {
  message: string;
  code?: string;
  errors?: Record<string, string[]>;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code?: string;
  public readonly errors?: Record<string, string[]>;
  public readonly retryAfterSeconds?: number;

  constructor(
    statusCode: number,
    message: string,
    code?: string,
    errors?: Record<string, string[]>,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.errors = errors;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface HttpError extends Error {
  statusCode?: number;
  code?: string;
  errors?: Record<string, string[]>;
  retryAfterSeconds?: number;
}
