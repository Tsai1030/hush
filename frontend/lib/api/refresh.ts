import { useAuthStore } from "@/stores/auth-store";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

let refreshPromise: Promise<string | null> | null = null;

/**
 * Try to mint a fresh access token using the stored refresh token.
 * Concurrent callers share the same in-flight promise so we never
 * issue multiple `/auth/refresh` requests in parallel.
 */
export function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = doRefresh().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

async function doRefresh(): Promise<string | null> {
  const refreshToken = useAuthStore.getState().refreshToken;
  if (!refreshToken) return null;

  try {
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      credentials: "include",
    });
    if (!response.ok) return null;
    const tokens = await response.json();
    useAuthStore.getState().setSession(tokens);
    return tokens.access_token as string;
  } catch {
    return null;
  }
}

export function forceLogout(): void {
  useAuthStore.getState().clear();
  if (typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.replace("/login");
  }
}
