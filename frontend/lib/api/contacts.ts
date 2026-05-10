import type { UserResponse, Uuid } from "@/types/api";

import { request } from "./client";

export interface ContactView {
  user: UserResponse;
  alias: string | null;
  added_at: string;
}

export const contactsApi = {
  list(token: string): Promise<ContactView[]> {
    return request<ContactView[]>("/contacts", { token });
  },

  addByEmail(token: string, email: string, alias?: string): Promise<ContactView> {
    return request<ContactView>("/contacts", {
      method: "POST",
      body: { email, alias: alias ?? null },
      token,
    });
  },

  remove(token: string, contactUserId: Uuid): Promise<void> {
    return request<void>(`/contacts/${contactUserId}`, {
      method: "DELETE",
      token,
    });
  },
};
