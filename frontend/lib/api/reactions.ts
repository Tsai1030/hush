import type { Uuid } from "@/types/api";

import { request } from "./client";

export const reactionsApi = {
  add(token: string, messageId: Uuid, emoji: string): Promise<void> {
    return request<void>(
      `/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
      { method: "PUT", token },
    );
  },

  remove(token: string, messageId: Uuid, emoji: string): Promise<void> {
    return request<void>(
      `/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
      { method: "DELETE", token },
    );
  },
};
