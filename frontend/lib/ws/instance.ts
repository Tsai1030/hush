import { useAuthStore } from "@/stores/auth-store";

import { ChatWebSocket } from "./client";

let _instance: ChatWebSocket | null = null;

export function getChatWebSocket(): ChatWebSocket {
  if (typeof window === "undefined") {
    throw new Error("ChatWebSocket can only be used in the browser");
  }
  if (!_instance) {
    _instance = new ChatWebSocket(() => useAuthStore.getState().accessToken);
  }
  return _instance;
}
