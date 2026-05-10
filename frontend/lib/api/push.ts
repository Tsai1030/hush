import { request } from "./client";

export interface PushPublicKeyResponse {
  public_key: string;
}

export interface PushSubscribeBody {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export const pushApi = {
  publicKey(token: string): Promise<PushPublicKeyResponse> {
    return request<PushPublicKeyResponse>("/push/public-key", { token });
  },

  subscribe(token: string, body: PushSubscribeBody): Promise<void> {
    return request<void>("/push/subscribe", { method: "POST", body, token });
  },

  unsubscribe(token: string): Promise<void> {
    return request<void>("/push/subscribe", { method: "DELETE", token });
  },
};
