import { conversationsApi } from "@/lib/api/conversations";
import { persistMessage } from "@/lib/chat/persistence";
import { base64ToBytes } from "@/lib/crypto/encoding";
import { loadIdentity } from "@/lib/crypto/identity";
import { decodeText, decryptFromDevice } from "@/lib/crypto/messages";
import { recordOrCheckDeviceKey } from "@/lib/crypto/tofu";
import type {
  WsInAck,
  WsInCallCancel,
  WsInCallInvite,
  WsInMessage,
  WsInReaction,
  WsInRead,
  WsInTyping,
} from "@/lib/ws/protocol";
import { useAuthStore } from "@/stores/auth-store";
import { useCallStore } from "@/stores/call-store";
import { useChatStore } from "@/stores/chat-store";

export async function handleIncomingMessage(msg: WsInMessage): Promise<void> {
  const accessToken = useAuthStore.getState().accessToken;
  if (!accessToken) return;

  let plaintext = "";

  if (msg.content_type === "system") {
    // System events are server-emitted plaintext JSON; never encrypted.
    plaintext = decodeText(base64ToBytes(msg.ciphertext));
  } else {
    const identity = await loadIdentity();
    if (!identity) return;

    const senderDevice = await resolveSenderDevice(
      accessToken,
      msg.conversation_id,
      msg.sender_device_id,
    );
    if (!senderDevice) {
      console.warn("Cannot find sender device", msg.sender_device_id);
      return;
    }
    if (senderDevice.user_id !== msg.sender_user_id) {
      console.warn("Refusing message: sender_user_id does not match device owner", msg.id);
      return;
    }

    const trust = await recordOrCheckDeviceKey(
      senderDevice.device_id,
      senderDevice.user_id,
      senderDevice.public_key,
    );
    if (trust.status === "rotated") {
      console.warn("Refusing message: device key rotated since first contact", { device: senderDevice.device_id, message: msg.id, since: trust.first_seen });
      return;
    }

    try {
      const decrypted = decryptFromDevice(
        identity.privateKey,
        base64ToBytes(senderDevice.public_key),
        base64ToBytes(msg.ciphertext),
      );
      // text + sticker + image/video/audio/file all carry UTF-8 payloads
      // (the text itself for "text", JSON descriptors otherwise).
      plaintext = decodeText(decrypted);
    } catch (err) {
      console.warn("Failed to decrypt message", msg.id, err);
      return;
    }
  }

  const stored = {
    id: msg.id,
    seq: msg.seq,
    conversation_id: msg.conversation_id,
    sender_user_id: msg.sender_user_id,
    sender_device_id: msg.sender_device_id,
    content_type: msg.content_type,
    plaintext,
    reply_to_message_id: msg.reply_to_message_id ?? null,
    created_at: msg.created_at,
    delivered: true,
  };
  useChatStore.getState().addMessage(msg.conversation_id, stored);
  void persistMessage(stored);
}

export function handleAck(msg: WsInAck): void {
  useChatStore
    .getState()
    .markDelivered(msg.conversation_id, msg.client_msg_id, msg.server_msg_id, msg.seq);
}

export function handleRead(msg: WsInRead): void {
  // Peer marked one of our messages as read — reflect in UI immediately.
  useChatStore.getState().markMessageRead(msg.conversation_id, msg.message_id);
}

export function handleReaction(msg: WsInReaction): void {
  useChatStore
    .getState()
    .applyReaction(msg.conversation_id, msg.message_id, msg.user_id, msg.emoji, msg.action);
}

export function handleTyping(msg: WsInTyping): void {
  useChatStore.getState().setTyping(msg.conversation_id, msg.user_id, msg.is_typing);
}

export async function handleCallInvite(msg: WsInCallInvite): Promise<void> {
  const myUserId = useAuthStore.getState().userId;
  if (msg.caller_user_id === myUserId) return;
  if (useCallStore.getState().active) return; // already in a call

  let mediaKey: Uint8Array | null = null;
  if (msg.encrypted_key) {
    const accessToken = useAuthStore.getState().accessToken;
    const identity = await loadIdentity();
    if (accessToken && identity) {
      try {
        const callerDevice = await resolveSenderDevice(
          accessToken,
          msg.conversation_id,
          msg.caller_device_id,
        );
        if (callerDevice && callerDevice.user_id === msg.caller_user_id) {
          mediaKey = decryptFromDevice(
            identity.privateKey,
            base64ToBytes(callerDevice.public_key),
            base64ToBytes(msg.encrypted_key),
          );
        }
      } catch (err) {
        console.warn("Failed to decrypt call media key", err);
      }
    }
  }

  useCallStore.getState().receiveInvite({
    conversation_id: msg.conversation_id,
    caller_user_id: msg.caller_user_id,
    caller_device_id: msg.caller_device_id,
    mode: msg.mode,
    room_name: msg.room_name,
    media_key: mediaKey,
  });
}

export function handleCallCancel(msg: WsInCallCancel): void {
  const incoming = useCallStore.getState().incoming;
  if (incoming && incoming.conversation_id === msg.conversation_id) {
    useCallStore.getState().clearIncoming();
  }
  // Active call hangup: peer left. LiveKit's ParticipantDisconnected will
  // handle UI state once the room sees them gone.
}

async function resolveSenderDevice(
  accessToken: string,
  conversationId: string,
  senderDeviceId: string,
): Promise<{ device_id: string; user_id: string; public_key: string } | null> {
  const cached = useChatStore.getState().devicesByConversation[conversationId];
  if (cached) {
    const found = cached.find((d) => d.device_id === senderDeviceId);
    if (found) return found;
  }

  const fresh = await conversationsApi.listDevices(accessToken, conversationId);
  useChatStore.getState().setDevicesForConversation(conversationId, fresh);
  return fresh.find((d) => d.device_id === senderDeviceId) ?? null;
}
