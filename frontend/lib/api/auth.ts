import type {
  LoginRequest,
  RecoveryPayloadResponse,
  RecoverySetupRequest,
  RegisterRequest,
  TokenResponse,
} from "@/types/api";

import { request } from "./client";

export const authApi = {
  register(req: RegisterRequest): Promise<TokenResponse> {
    return request<TokenResponse>("/auth/register", { method: "POST", body: req });
  },

  login(req: LoginRequest): Promise<TokenResponse> {
    return request<TokenResponse>("/auth/login", { method: "POST", body: req });
  },

  refresh(refreshToken: string): Promise<TokenResponse> {
    return request<TokenResponse>("/auth/refresh", {
      method: "POST",
      body: { refresh_token: refreshToken },
    });
  },

  logout(token: string): Promise<void> {
    return request<void>("/auth/logout", { method: "POST", token });
  },

  setupRecovery(req: RecoverySetupRequest, token: string): Promise<void> {
    return request<void>("/auth/recovery", { method: "POST", body: req, token });
  },

  fetchRecovery(token: string): Promise<RecoveryPayloadResponse> {
    return request<RecoveryPayloadResponse>("/auth/recovery", { token });
  },

  updateRecoveryBlob(token: string, encrypted_blob: string): Promise<void> {
    return request<void>("/auth/recovery/blob", {
      method: "PUT",
      body: { encrypted_blob },
      token,
    });
  },
};
