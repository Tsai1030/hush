import { create } from "zustand";

import type {
  ConversationDeviceView,
  ConversationView,
} from "@/lib/api/conversations";
import type { UserResponse } from "@/types/api";

export interface MessageReaction {
  user_id: string;
  emoji: string;
}

export interface DecryptedMessage {
  id: string;
  seq: number;
  conversation_id: string;
  sender_user_id: string;
  sender_device_id: string | null;
  content_type: string;
  plaintext: string;
  reply_to_message_id?: string | null;
  reactions?: MessageReaction[];
  created_at: string;
  delivered: boolean;
  read?: boolean;
  client_msg_id?: string;
}

interface ChatState {
  conversations: ConversationView[];
  messagesByConversation: Record<string, DecryptedMessage[]>;
  typingByConversation: Record<string, Set<string>>;
  devicesByConversation: Record<string, ConversationDeviceView[]>;
  userProfiles: Record<string, UserResponse>;
  wsConnected: boolean;

  setConversations: (list: ConversationView[]) => void;
  upsertConversation: (conv: ConversationView) => void;

  setMessages: (conversationId: string, messages: DecryptedMessage[]) => void;
  addMessage: (conversationId: string, message: DecryptedMessage) => void;
  prependHistory: (conversationId: string, messages: DecryptedMessage[]) => void;
  markDelivered: (
    conversationId: string,
    clientMsgId: string,
    serverMsgId: string,
    seq: number,
  ) => void;
  markMessageRead: (conversationId: string, messageId: string) => void;
  applyReaction: (
    conversationId: string,
    messageId: string,
    userId: string,
    emoji: string,
    action: "added" | "removed",
  ) => void;

  setTyping: (conversationId: string, userId: string, isTyping: boolean) => void;
  setDevicesForConversation: (
    conversationId: string,
    devices: ConversationDeviceView[],
  ) => void;
  setUserProfile: (user: UserResponse) => void;
  setWsConnected: (connected: boolean) => void;

  reset: () => void;
}

export const useChatStore = create<ChatState>((set) => ({
  conversations: [],
  messagesByConversation: {},
  typingByConversation: {},
  devicesByConversation: {},
  userProfiles: {},
  wsConnected: false,

  setConversations: (conversations) => set({ conversations }),

  upsertConversation: (conv) =>
    set((state) => {
      const others = state.conversations.filter((c) => c.id !== conv.id);
      return { conversations: [conv, ...others] };
    }),

  setMessages: (conversationId, messages) =>
    set((state) => ({
      messagesByConversation: {
        ...state.messagesByConversation,
        [conversationId]: dedupeAndSort(messages),
      },
    })),

  addMessage: (conversationId, message) =>
    set((state) => {
      const current = state.messagesByConversation[conversationId] ?? [];
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: dedupeAndSort([...current, message]),
        },
      };
    }),

  prependHistory: (conversationId, messages) =>
    set((state) => {
      const current = state.messagesByConversation[conversationId] ?? [];
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: dedupeAndSort([...messages, ...current]),
        },
      };
    }),

  markDelivered: (conversationId, clientMsgId, serverMsgId, seq) =>
    set((state) => {
      const current = state.messagesByConversation[conversationId];
      if (!current) return state;
      const updated = current.map((m) =>
        m.client_msg_id === clientMsgId && !m.delivered
          ? { ...m, delivered: true, id: serverMsgId, seq }
          : m,
      );
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: dedupeAndSort(updated),
        },
      };
    }),

  markMessageRead: (conversationId, messageId) =>
    set((state) => {
      const current = state.messagesByConversation[conversationId];
      if (!current) return state;
      const updated = current.map((m) =>
        m.id === messageId && !m.read ? { ...m, read: true } : m,
      );
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: updated,
        },
      };
    }),

  applyReaction: (conversationId, messageId, userId, emoji, action) =>
    set((state) => {
      const current = state.messagesByConversation[conversationId];
      if (!current) return state;
      const updated = current.map((m) => {
        if (m.id !== messageId) return m;
        const existing = m.reactions ?? [];
        if (action === "added") {
          if (existing.some((r) => r.user_id === userId && r.emoji === emoji)) {
            return m;
          }
          return { ...m, reactions: [...existing, { user_id: userId, emoji }] };
        }
        return {
          ...m,
          reactions: existing.filter(
            (r) => !(r.user_id === userId && r.emoji === emoji),
          ),
        };
      });
      return {
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: updated,
        },
      };
    }),

  setTyping: (conversationId, userId, isTyping) =>
    set((state) => {
      const current = new Set(state.typingByConversation[conversationId] ?? []);
      if (isTyping) current.add(userId);
      else current.delete(userId);
      return {
        typingByConversation: {
          ...state.typingByConversation,
          [conversationId]: current,
        },
      };
    }),

  setDevicesForConversation: (conversationId, devices) =>
    set((state) => ({
      devicesByConversation: {
        ...state.devicesByConversation,
        [conversationId]: devices,
      },
    })),

  setUserProfile: (user) =>
    set((state) => ({
      userProfiles: { ...state.userProfiles, [user.id]: user },
    })),

  setWsConnected: (connected) => set({ wsConnected: connected }),

  reset: () =>
    set({
      conversations: [],
      messagesByConversation: {},
      typingByConversation: {},
      devicesByConversation: {},
      userProfiles: {},
      wsConnected: false,
    }),
}));

function dedupeAndSort(messages: DecryptedMessage[]): DecryptedMessage[] {
  const byId = new Map<string, DecryptedMessage>();
  for (const m of messages) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.seq - b.seq);
}
