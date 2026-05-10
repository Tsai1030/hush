"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { conversationsApi, type MessageView } from "@/lib/api/conversations";
import { usersApi } from "@/lib/api/users";
import { loadCachedMessages, persistMessages } from "@/lib/chat/persistence";
import {
  sendMediaMessage,
  sendStickerMessage,
  sendTextMessage,
} from "@/lib/chat/sender";
import { base64ToBytes, bytesToBase64 } from "@/lib/crypto/encoding";
import { loadIdentity } from "@/lib/crypto/identity";
import { decodeText, decryptFromDevice, encryptForDevice } from "@/lib/crypto/messages";
import { recordOrCheckDeviceKey } from "@/lib/crypto/tofu";
import { useAuthStore } from "@/stores/auth-store";
import { useChatStore, type DecryptedMessage } from "@/stores/chat-store";
import { getChatWebSocket } from "@/lib/ws/instance";
import type { WsOutEnvelope } from "@/lib/ws/protocol";
import { useCallStore } from "@/stores/call-store";
import { Avatar } from "@/components/brand/avatar";
import { Composer, type OutgoingPayload } from "@/components/chat/composer";
import { GroupSettingsPanel } from "@/components/chat/group-settings-panel";
import { MessageList } from "@/components/chat/message-list";

export default function ConversationViewPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const conversationId = params.id;

  const accessToken = useAuthStore((s) => s.accessToken);
  const userId = useAuthStore((s) => s.userId);

  const conversation = useChatStore((s) =>
    s.conversations.find((c) => c.id === conversationId),
  );
  const messages = useChatStore((s) => s.messagesByConversation[conversationId] ?? []);
  const userProfiles = useChatStore((s) => s.userProfiles);
  const upsertConversation = useChatStore((s) => s.upsertConversation);
  const setMessages = useChatStore((s) => s.setMessages);
  const setDevicesForConversation = useChatStore((s) => s.setDevicesForConversation);
  const setUserProfile = useChatStore((s) => s.setUserProfile);

  const markMessageRead = useChatStore((s) => s.markMessageRead);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [replyTo, setReplyTo] = useState<DecryptedMessage | null>(null);
  const readSentRef = useRef<Set<string>>(new Set());

  const isGroup = conversation?.type === "group";

  const headerName = useMemo(() => {
    if (!conversation || !userId) return "對話";
    if (conversation.type === "group") {
      return conversation.title ?? "群組";
    }
    const peerId = conversation.member_user_ids.find((id) => id !== userId);
    if (!peerId) return "對話";
    return userProfiles[peerId]?.display_name ?? peerId.slice(0, 8);
  }, [conversation, userId, userProfiles]);

  useEffect(() => {
    if (!accessToken || !userId) return;
    let alive = true;

    async function load() {
      // 1. Hydrate from IndexedDB instantly so the user sees something even offline.
      try {
        const cached = await loadCachedMessages(conversationId);
        if (alive && cached.length > 0) {
          setMessages(conversationId, cached);
          setLoading(false);
        }
      } catch {
        /* cache miss is fine */
      }

      // 2. Sync from server (decrypt + replace), persist any new messages.
      try {
        const [history, devices] = await Promise.all([
          conversationsApi.listMessages(accessToken!, conversationId, { limit: 100 }),
          conversationsApi.listDevices(accessToken!, conversationId),
        ]);
        if (!alive) return;

        setDevicesForConversation(conversationId, devices);

        if (!conversation) {
          const list = await conversationsApi.list(accessToken!);
          const fresh = list.find((c) => c.id === conversationId);
          if (fresh) upsertConversation(fresh);
        }

        const peerIds = new Set<string>();
        if (conversation) {
          for (const memberId of conversation.member_user_ids) {
            if (memberId !== userId && !userProfiles[memberId]) peerIds.add(memberId);
          }
        }
        await Promise.all(
          [...peerIds].map(async (peerId) => {
            try {
              const u = await usersApi.getById(accessToken!, peerId);
              if (alive) setUserProfile(u);
            } catch {
              /* ignore */
            }
          }),
        );

        const decrypted = await decryptHistory(history, devices);
        if (alive) {
          setMessages(conversationId, decrypted);
          void persistMessages(decrypted);
        }
      } catch (err) {
        if (alive) {
          // If we already loaded cache successfully, suppress the error so the
          // user can still browse offline; otherwise surface it.
          const haveCache =
            (useChatStore.getState().messagesByConversation[conversationId]?.length ?? 0) > 0;
          if (!haveCache) {
            setError(err instanceof Error ? err.message : "載入失敗");
          }
        }
      } finally {
        if (alive) setLoading(false);
      }
    }

    void load();
    return () => {
      alive = false;
    };
  }, [
    accessToken,
    userId,
    conversationId,
    conversation,
    setDevicesForConversation,
    setMessages,
    setUserProfile,
    upsertConversation,
    userProfiles,
  ]);

  async function handleSend(payload: OutgoingPayload) {
    setError(null);
    const replyToMessageId = replyTo?.id ?? null;
    try {
      if (payload.type === "text") {
        await sendTextMessage(conversationId, payload.text, { replyToMessageId });
      } else if (payload.type === "sticker") {
        await sendStickerMessage(conversationId, payload.sticker_id, { replyToMessageId });
      } else {
        await sendMediaMessage(conversationId, payload.file, payload.contentType, {
          replyToMessageId,
        });
      }
      setReplyTo(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "傳送失敗");
    }
  }

  // Mark unread peer messages as read whenever message list changes.
  useEffect(() => {
    if (!accessToken || !userId || messages.length === 0) return;
    const seen = readSentRef.current;
    for (const m of messages) {
      if (m.sender_user_id === userId) continue;
      if (m.id.startsWith("pending-")) continue;
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      conversationsApi
        .markRead(accessToken, conversationId, m.id)
        .catch((err) => console.warn("markRead failed", err));
    }
  }, [accessToken, userId, conversationId, messages]);

  // Suppress lint about markMessageRead being unused — kept here so the chat
  // store stays consistent if we wire local optimistic-read in the future.
  void markMessageRead;

  async function startCall(mode: "voice" | "video") {
    if (!accessToken) return;
    setError(null);

    const identity = await loadIdentity();
    if (!identity) {
      setError("找不到加密金鑰，請重新登入");
      return;
    }

    const mediaKey = crypto.getRandomValues(new Uint8Array(32));
    const devices = await conversationsApi.listDevices(accessToken, conversationId);

    const envelopes: WsOutEnvelope[] = devices.map((d) => ({
      recipient_device_id: d.device_id,
      ciphertext: bytesToBase64(
        encryptForDevice(identity.privateKey, base64ToBytes(d.public_key), mediaKey),
      ),
    }));

    const roomName = `conv-${conversationId}`;
    useCallStore.getState().startOutgoing({
      conversation_id: conversationId,
      mode,
      room_name: roomName,
      is_initiator: true,
      media_key: mediaKey,
    });

    getChatWebSocket().send({
      type: "call_invite",
      conversation_id: conversationId,
      mode,
      room_name: roomName,
      envelopes,
    });
  }

  if (!userId) return null;

  const headerColorId =
    conversation?.type === "direct"
      ? conversation.member_user_ids.find((id) => id !== userId) ?? conversationId
      : conversationId;

  return (
    <main className="flex h-full bg-chat">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-line-subtle bg-chat/90 px-3 py-3 backdrop-blur md:px-5">
          <button
            type="button"
            onClick={() => router.push("/")}
            title="返回"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-hover hover:text-ink md:hidden"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <Avatar id={headerColorId} name={headerName} size="sm" />
          <div className="min-w-0">
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-ink">{headerName}</h1>
            <p className="flex items-center gap-1.5 truncate text-xs text-ink-muted">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-accent">
                <rect x="3" y="11" width="18" height="11" rx="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              {isGroup
                ? `${conversation?.member_user_ids.length ?? 0} 位成員 · 端對端加密`
                : "端對端加密"}
            </p>
          </div>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => void startCall("voice")}
            title="語音通話"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-hover hover:text-accent"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.37 1.9.72 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.35 1.85.59 2.81.72a2 2 0 0 1 1.72 2z" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => void startCall("video")}
            title="視訊通話"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-hover hover:text-accent"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="23 7 16 12 23 17 23 7" />
              <rect x="1" y="5" width="15" height="14" rx="2" />
            </svg>
          </button>
          {isGroup && (
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-hover hover:text-ink"
              title="群組設定"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="1" />
                <circle cx="12" cy="5" r="1" />
                <circle cx="12" cy="19" r="1" />
              </svg>
            </button>
          )}
        </header>

        {loading ? (
          <div className="flex flex-1 items-center justify-center text-sm text-ink-subtle">
            載入中…
          </div>
        ) : (
          <MessageList
            messages={messages}
            currentUserId={userId}
            onReply={(m) => setReplyTo(m)}
          />
        )}

        {error && (
          <div className="border-t border-danger-soft bg-danger-soft px-6 py-2 text-sm text-danger">
            {error}
          </div>
        )}

        <Composer
          onSend={handleSend}
          disabled={loading}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          peerName={(uid) =>
            uid === userId ? "你" : userProfiles[uid]?.display_name ?? "成員"
          }
        />
      </div>

      {isGroup && showSettings && conversation && (
        <GroupSettingsPanel conversation={conversation} onClose={() => setShowSettings(false)} />
      )}
    </main>
  );
}

async function decryptHistory(
  messages: MessageView[],
  devices: { device_id: string; user_id: string; public_key: string }[],
): Promise<DecryptedMessage[]> {
  const identity = await loadIdentity();
  const deviceById = new Map<string, { user_id: string; public_key: string }>();
  for (const d of devices) deviceById.set(d.device_id, { user_id: d.user_id, public_key: d.public_key });

  const out: DecryptedMessage[] = [];
  for (const m of messages) {
    if (m.content_type === "system") {
      out.push({
        id: m.id,
        seq: m.seq,
        conversation_id: m.conversation_id,
        sender_user_id: m.sender_user_id,
        sender_device_id: m.sender_device_id,
        content_type: m.content_type,
        plaintext: decodeText(base64ToBytes(m.ciphertext)),
        reply_to_message_id: m.reply_to_message_id,
        reactions: m.reactions ?? [],
        created_at: m.created_at,
        delivered: true,
      });
      continue;
    }

    if (!identity) continue;
    if (m.sender_device_id === null) continue;
    const device = deviceById.get(m.sender_device_id);
    if (!device) continue;
    if (device.user_id !== m.sender_user_id) {
      console.warn("Skipping history message: sender_user_id mismatch", m.id);
      continue;
    }
    const trust = await recordOrCheckDeviceKey(m.sender_device_id, device.user_id, device.public_key);
    if (trust.status === "rotated") {
      console.warn("Skipping history message: device key rotated", { message: m.id, since: trust.first_seen });
      continue;
    }
    const senderPub = base64ToBytes(device.public_key);
    try {
      const plaintext = decryptFromDevice(
        identity.privateKey,
        senderPub,
        base64ToBytes(m.ciphertext),
      );
      out.push({
        id: m.id,
        seq: m.seq,
        conversation_id: m.conversation_id,
        sender_user_id: m.sender_user_id,
        sender_device_id: m.sender_device_id,
        content_type: m.content_type,
        plaintext: decodeText(plaintext),
        reply_to_message_id: m.reply_to_message_id,
        reactions: m.reactions ?? [],
        created_at: m.created_at,
        delivered: true,
      });
    } catch (err) {
      console.warn("Failed to decrypt history message", m.id, err);
    }
  }
  return out;
}
