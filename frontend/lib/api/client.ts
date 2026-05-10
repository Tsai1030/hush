import { forceLogout, refreshAccessToken } from "./refresh";

/**
 * Resolve the API base URL at request time.
 *
 * Priority:
 *   1. `NEXT_PUBLIC_API_BASE_URL` if set — explicit override for prod / staging.
 *   2. Same protocol + hostname as the current page, port 8000 — so a phone
 *      visiting `https://192.168.x.x:3000` automatically talks to
 *      `https://192.168.x.x:8000` and stays in secure-context land.
 *   3. SSR fallback to `http://localhost:8000` (only the build pipeline ever
 *      sees this, real fetches happen client-side).
 */
function apiBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_API_BASE_URL) return process.env.NEXT_PUBLIC_API_BASE_URL;
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  return "http://localhost:8000";
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly detail?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  token?: string;
  signal?: AbortSignal;
}

async function doFetch(
  path: string,
  options: RequestOptions,
  token: string | undefined,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers["Authorization"] = `Bearer ${token}`;

  return fetch(`${apiBaseUrl()}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
    credentials: "include",
  });
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return undefined as T;
  }

  const isJson =
    response.headers.get("content-type")?.includes("application/json") ?? false;
  const payload = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    const detail =
      isJson && typeof payload === "object" && payload !== null
        ? (payload as { detail?: unknown }).detail
        : payload;
    throw new ApiError(
      typeof detail === "string" ? detail : `Request failed: ${response.status}`,
      response.status,
      detail,
    );
  }

  return payload as T;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response = await doFetch(path, options, options.token);

  // Auto-refresh on 401 if this was an authenticated call.
  if (response.status === 401 && options.token) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      response = await doFetch(path, options, newToken);
    } else {
      forceLogout();
    }
  }

  return parseResponse<T>(response);
}
