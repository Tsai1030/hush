import type { Uuid } from "@/types/api";

import { request } from "./client";

export interface CallTokenResponse {
  url: string;
  token: string;
  room_name: string;
  identity: Uuid;
}

export const callsApi = {
  requestToken(token: string, conversationId: Uuid): Promise<CallTokenResponse> {
    return request<CallTokenResponse>(`/calls/${conversationId}/token`, {
      method: "POST",
      token,
    });
  },
};
