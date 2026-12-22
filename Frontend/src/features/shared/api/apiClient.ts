export interface ApiErrorPayload {
  message?: string;
  code?: string;
  errors?: Record<string, string[]>;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly errors?: Record<string, string[]>;
  public readonly retryAfterMs?: number;

  constructor(
    status: number,
    message: string,
    code?: string,
    errors?: Record<string, string[]>,
    retryAfterMs?: number
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.retryAfterMs = retryAfterMs;
  }
}

type UnauthorizedHandler = () => void;

let onUnauthorized: UnauthorizedHandler | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let authCooldownUntilMs = 0;

export const parseRetryAfterMs = (headerValue: string | null): number | undefined => {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
};

export const getAuthCooldownRemainingMs = (): number =>
  Math.max(0, authCooldownUntilMs - Date.now());

export const resetAuthClientStateForTests = (): void => {
  refreshInFlight = null;
  authCooldownUntilMs = 0;
};

export const setUnauthorizedHandler = (handler: UnauthorizedHandler): void => {
  onUnauthorized = handler;
};

const SKIP_REFRESH_PATHS = new Set<string>([
  "/api/auth/refresh",
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/verify-email",
  "/api/auth/resend-otp",
  "/api/auth/google",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
]);

const SKIP_REFRESH_CODES = new Set<string>([
  "INVALID_CREDENTIALS",
  "INVALID_CURRENT_PASSWORD",
  "CSRF_TOKEN_INVALID",
]);

const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

const getCsrfTokenFromCookie = (): string | null => {
  if (typeof document === "undefined") {
    return null;
  }
  const match = /(?:^|;\s*)csrfToken=([^;]+)/.exec(document.cookie);
  return match ? decodeURIComponent(match[1]) : null;
};

const ensureCsrfToken = async (forceRefresh = false): Promise<string | null> => {
  const existing = forceRefresh ? null : getCsrfTokenFromCookie();
  if (existing) {
    return existing;
  }
  try {
    const res = await fetch("/api/auth/csrf-token", {
      method: "GET",
      credentials: "include",
    });
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as { csrfToken?: string };
    return data.csrfToken ?? getCsrfTokenFromCookie();
  } catch {
    return null;
  }
};

export const attemptRefresh = async (): Promise<boolean> => {
  if (getAuthCooldownRemainingMs() > 0) {
    return false;
  }
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const csrf = await ensureCsrfToken();
      const headers: Record<string, string> = {};
      if (csrf) {
        headers["X-CSRF-Token"] = csrf;
      }
      const response = await fetch("/api/auth/refresh", {
        method: "POST",
        credentials: "include",
        headers,
      });
      if (response.status === 429) {
        const retryMs = parseRetryAfterMs(response.headers.get("Retry-After")) ?? 15_000;
        authCooldownUntilMs = Date.now() + Math.min(retryMs, 60_000);
        return false;
      }
      return response.ok;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
};

const parseResponseBody = async (response: Response): Promise<unknown> => {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { message: text };
  }
};

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  skipRefresh?: boolean;
  timeoutMs?: number;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 25_000;
const DEFAULT_UPLOAD_TIMEOUT_MS = 60_000;

function normalizeNetworkError(err: unknown): ApiError {
  if (err instanceof ApiError) {
    return err;
  }
  if (err instanceof DOMException && err.name === "AbortError") {
    return new ApiError(
      408,
      "The request timed out. If you submitted a payment or update, please refresh and check its status before retrying.",
      "REQUEST_TIMEOUT"
    );
  }
  return new ApiError(
    0,
    "Unable to reach the server. Please check your internet connection and try again.",
    "NETWORK_ERROR"
  );
}

const notifyMaintenanceState = (active: boolean, message?: string): void => {
  if (typeof window === "undefined" || typeof CustomEvent === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent("ishani:maintenance", {
      detail: { active, message },
    })
  );
};

export const apiRequest = async <T>(
  path: string,
  options: RequestOptions = {}
): Promise<T> => {
  const {
    method = "GET",
    body,
    skipRefresh = false,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  } = options;

  if (path === "/api/auth/me" && getAuthCooldownRemainingMs() > 0) {
    throw new ApiError(
      429,
      "Too many requests. Please try again shortly.",
      "RATE_LIMITED",
      undefined,
      getAuthCooldownRemainingMs()
    );
  }

  const execute = async (forceCsrfRefresh = false): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (MUTATING_METHODS.has(method)) {
      const csrf = await ensureCsrfToken(forceCsrfRefresh);
      if (csrf) {
        headers["X-CSRF-Token"] = csrf;
      }
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer =
      controller && timeoutMs > 0
        ? setTimeout(() => controller.abort(), timeoutMs)
        : null;
    try {
      return await fetch(path, {
        method,
        credentials: "include",
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (err) {
      throw normalizeNetworkError(err);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  let response = await execute();
  let payload = await parseResponseBody(response);

  let errorPayload =
    typeof payload === "object" && payload !== null
      ? (payload as ApiErrorPayload)
      : {};

  if (
    response.status === 403 &&
    errorPayload.code === "CSRF_TOKEN_INVALID" &&
    MUTATING_METHODS.has(method)
  ) {
    response = await execute(true);
    payload = await parseResponseBody(response);
    errorPayload =
      typeof payload === "object" && payload !== null
        ? (payload as ApiErrorPayload)
        : {};
  }

  if (
    response.status === 401 &&
    !skipRefresh &&
    !SKIP_REFRESH_PATHS.has(path) &&
    !(errorPayload.code && SKIP_REFRESH_CODES.has(errorPayload.code))
  ) {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      response = await execute();
      payload = await parseResponseBody(response);
      if (response.status === 401) {
        onUnauthorized?.();
      }
    } else {
      onUnauthorized?.();
    }
  }

  if (!response.ok) {
    const errObj =
      typeof payload === "object" && payload !== null
        ? (payload as ApiErrorPayload)
        : {};
    const retryAfterMs =
      response.status === 429
        ? parseRetryAfterMs(response.headers.get("Retry-After"))
        : undefined;
    if (response.status === 429 && path.startsWith("/api/auth/")) {
      authCooldownUntilMs = Date.now() + Math.min(retryAfterMs ?? 15_000, 60_000);
    }
    if (response.status === 503) {
      notifyMaintenanceState(
        true,
        errObj.message ?? "Service is temporarily unavailable or undergoing maintenance."
      );
    }
    throw new ApiError(
      response.status,
      errObj.message ?? "Request failed. Please try again.",
      errObj.code,
      errObj.errors,
      retryAfterMs
    );
  }

  notifyMaintenanceState(false);
  return payload as T;
};

const isCsrfInvalidPayload = (status: number, payload: unknown): boolean =>
  status === 403 &&
  typeof payload === "object" &&
  payload !== null &&
  (payload as ApiErrorPayload).code === "CSRF_TOKEN_INVALID";

const executeXhrUpload = async (
  path: string,
  formData: FormData,
  onProgress: (percent: number) => void,
  forceCsrfRefresh = false
): Promise<{ status: number; ok: boolean; payload: unknown }> => {
  const csrf = await ensureCsrfToken(forceCsrfRefresh);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", path, true);
    xhr.withCredentials = true;
    xhr.timeout = DEFAULT_UPLOAD_TIMEOUT_MS;
    if (csrf) {
      xhr.setRequestHeader("X-CSRF-Token", csrf);
    }

    xhr.ontimeout = () => {
      reject(
        new ApiError(
          408,
          "Upload timed out. Please check your connection and try again.",
          "REQUEST_TIMEOUT"
        )
      );
    };

    xhr.upload.onprogress = (event: ProgressEvent) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      let payload: unknown = null;
      if (xhr.responseText) {
        try {
          payload = JSON.parse(xhr.responseText) as unknown;
        } catch {
          payload = xhr.responseText;
        }
      }
      resolve({
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        payload,
      });
    };

    xhr.onerror = () => {
      reject(new ApiError(0, "Network error while uploading. Please try again.", "NETWORK_ERROR"));
    };

    xhr.send(formData);
  });
};

export const apiUpload = async <T>(
  path: string,
  formData: FormData,
  onProgress?: (percent: number) => void
): Promise<T> => {
  if (onProgress) {
    let result = await executeXhrUpload(path, formData, onProgress);

    if (isCsrfInvalidPayload(result.status, result.payload)) {
      onProgress(0);
      result = await executeXhrUpload(path, formData, onProgress, true);
    }

    if (result.status === 401) {
      const refreshed = await attemptRefresh();
      if (refreshed) {
        onProgress(0);
        result = await executeXhrUpload(path, formData, onProgress);
        if (result.status === 401) {
          onUnauthorized?.();
        }
      } else {
        onUnauthorized?.();
      }
    }

    if (!result.ok) {
      const errObj =
        typeof result.payload === "object" && result.payload !== null
          ? (result.payload as ApiErrorPayload)
          : {};
      throw new ApiError(
        result.status,
        errObj.message ?? "Upload failed. Please try again.",
        errObj.code,
        errObj.errors
      );
    }

    return result.payload as T;
  }

  const execute = async (forceCsrfRefresh = false): Promise<Response> => {
    const csrf = await ensureCsrfToken(forceCsrfRefresh);
    const headers: Record<string, string> = {};
    if (csrf) {
      headers["X-CSRF-Token"] = csrf;
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer =
      controller && DEFAULT_UPLOAD_TIMEOUT_MS > 0
        ? setTimeout(() => controller.abort(), DEFAULT_UPLOAD_TIMEOUT_MS)
        : null;
    try {
      return await fetch(path, {
        method: "POST",
        credentials: "include",
        headers,
        body: formData,
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (err) {
      throw normalizeNetworkError(err);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  let response = await execute();
  let payload = await parseResponseBody(response);

  if (isCsrfInvalidPayload(response.status, payload)) {
    response = await execute(true);
    payload = await parseResponseBody(response);
  }

  if (response.status === 401) {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      response = await execute();
      payload = await parseResponseBody(response);
      if (response.status === 401) {
        onUnauthorized?.();
      }
    } else {
      onUnauthorized?.();
    }
  }

  if (!response.ok) {
    const errObj =
      typeof payload === "object" && payload !== null
        ? (payload as ApiErrorPayload)
        : {};
    throw new ApiError(
      response.status,
      errObj.message ?? "Upload failed. Please try again.",
      errObj.code,
      errObj.errors
    );
  }

  return payload as T;
};

export const apiDownloadBlob = async (
  path: string,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
): Promise<Blob> => {
  const execute = async (): Promise<Response> => {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer =
      controller && timeoutMs > 0
        ? setTimeout(() => controller.abort(), timeoutMs)
        : null;
    try {
      return await fetch(path, {
        method: "GET",
        credentials: "include",
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (err) {
      throw normalizeNetworkError(err);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  let response = await execute();

  if (response.status === 401) {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      response = await execute();
      if (response.status === 401) {
        onUnauthorized?.();
      }
    } else {
      onUnauthorized?.();
    }
  }

  if (!response.ok) {
    const payload = await parseResponseBody(response);
    const errObj =
      typeof payload === "object" && payload !== null
        ? (payload as ApiErrorPayload)
        : {};
    throw new ApiError(
      response.status,
      errObj.message ?? "Download failed. Please try again.",
      errObj.code,
      errObj.errors
    );
  }

  return response.blob();
};
