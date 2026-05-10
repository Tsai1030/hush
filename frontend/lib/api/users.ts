import type { UserResponse } from "@/types/api";

import { request } from "./client";

export interface UserSearchResponse {
  found: boolean;
  user: UserResponse | null;
}

export const usersApi = {
  me(token: string): Promise<UserResponse> {
    return request<UserResponse>("/users/me", { token });
  },

  update(
    token: string,
    body: { display_name?: string; avatar_url?: string | null },
  ): Promise<UserResponse> {
    return request<UserResponse>("/users/me", { method: "PATCH", body, token });
  },

  searchByEmail(token: string, email: string): Promise<UserSearchResponse> {
    const qs = new URLSearchParams({ email }).toString();
    return request<UserSearchResponse>(`/users/search?${qs}`, { token });
  },

  getById(token: string, userId: string): Promise<UserResponse> {
    return request<UserResponse>(`/users/${userId}`, { token });
  },
};
