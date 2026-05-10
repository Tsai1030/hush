import type { ConversationView } from "@/lib/api/conversations";
import type { Uuid } from "@/types/api";

import { request } from "./client";

export const groupsApi = {
  create(
    token: string,
    body: { title: string; member_user_ids: Uuid[] },
  ): Promise<ConversationView> {
    return request<ConversationView>("/groups", { method: "POST", body, token });
  },

  addMembers(token: string, conversationId: Uuid, userIds: Uuid[]): Promise<void> {
    return request<void>(`/groups/${conversationId}/members`, {
      method: "POST",
      body: { user_ids: userIds },
      token,
    });
  },

  removeMember(token: string, conversationId: Uuid, userId: Uuid): Promise<void> {
    return request<void>(`/groups/${conversationId}/members/${userId}`, {
      method: "DELETE",
      token,
    });
  },

  rename(token: string, conversationId: Uuid, title: string): Promise<ConversationView> {
    return request<ConversationView>(`/groups/${conversationId}`, {
      method: "PATCH",
      body: { title },
      token,
    });
  },
};
