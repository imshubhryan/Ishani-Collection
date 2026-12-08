export interface HealthResponse {
  status: "ok";
}

export interface ErrorResponse {
  message: string;
}

export interface HttpError extends Error {
  statusCode?: number;
}
