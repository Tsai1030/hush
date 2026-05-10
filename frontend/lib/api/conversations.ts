import type { Uuid } from "@/types/api";

import { request } from "./client";

export interface ConversationView {
  id: Uuid;
  type: "direct" | "group";
  title: string | null;
  avatar_url: string | null;
  member_user_ids: Uuid[];
  last_message_seq: number | null;
  created_at: string;
  updated_at: string;
}

export interface ConversationDeviceView {
  device_id: Uuid;
  user_id: Uuid;
  device_name: string;
  public_key: string; // base64
}

export interface ReactionView {
  user_id: Uuid;
  emoji: string;
}

export interface MessageView {
  id: Uuid;
  seq: number;
  conversation_id: Uuid;
  sender_user_id: Uuid;
  sender_device_id: Uuid | null;
  content_type: string;
  ciphertext: string; // base64
  reply_to_message_id: Uuid | null;
  reactions: ReactionView[];
  created_at: string;
  server_received_at: string;
}

export const conversationsApi = {
  createDirect(token: string, peer_user_id: Uuid): Promise<ConversationView> {
    return request("/conversations", {
      method: "POST",
      body: { peer_user_id },
      token,
    });
  },

  list(token: string): Promise<ConversationView[]> {
    return request("/conversations", { token });
  },

  listDevices(token: string, conversationId: Uuid): Promise<ConversationDeviceView[]> {
    return request(`/conversations/${conversationId}/devices`, { token });
  },

  listMessages(
    token: string,
    conversationId: Uuid,
    options: { before_seq?: number; limit?: number } = {},
  ): Promise<MessageView[]> {
    const params = new URLSearchParams();
    if (options.before_seq !== undefined) params.set("before_seq", String(options.before_seq));
    if (options.limit !== undefined) params.set("limit", String(options.limit));
    const qs = params.toString();
    return request(
      `/conversations/${conversationId}/messages${qs ? `?${qs}` : ""}`,
      { token },
    );
  },

  markRead(token: string, conversationId: Uuid, messageId: Uuid): Promise<void> {
    return request(`/conversations/${conversationId}/messages/${messageId}/read`, {
      method: "POST",
      token,
    });
  },
};
