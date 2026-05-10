import { conversationsApi, type ConversationDeviceView } from "@/lib/api/conversations";
import { mediaApi, uploadCiphertext } from "@/lib/api/media";
import { base64ToBytes, bytesToBase64 } from "@/lib/crypto/encoding";
import { encryptFile } from "@/lib/crypto/file-cipher";
import { loadIdentity } from "@/lib/crypto/identity";
import { encodeText, encryptForDevice } from "@/lib/crypto/messages";
import { getChatWebSocket } from "@/lib/ws/instance";
import type { WsOutEnvelope } from "@/lib/ws/protocol";
import { useAuthStore } from "@/stores/auth-store";
import { useChatStore } from "@/stores/chat-store";

export class IdentityMissingError extends Error {}
export class NoPeerDevicesError extends Error {}

export type MediaContentType = "image" | "video" | "audio" | "file";

export interface MediaDescriptor {
  object_id: string;
  key: string; // base64
  nonce: string; // base64
  mime: string;
  filename: string;
  size: number;
}

export interface StickerPayload {
  sticker_id: string;
}

export interface SendOptions {
  replyToMessageId?: string | null;
}

export async function sendTextMessage(
  conversationId: string,
  text: string,
  options: SendOptions = {},
): Promise<{ clientMsgId: string }> {
  return sendEncryptedPayload(conversationId, "text", encodeText(text), text, options);
}

export async function sendStickerMessage(
  conversationId: string,
  sticker_id: string,
  options: SendOptions = {},
): Promise<{ clientMsgId: string }> {
  const payload: StickerPayload = { sticker_id };
  const json = JSON.stringify(payload);
  return sendEncryptedPayload(conversationId, "sticker", encodeText(json), json, options);
}

export async function sendMediaMessage(
  conversationId: string,
  file: File,
  contentType: MediaContentType,
  options: SendOptions = {},
): Promise<{ clientMsgId: string }> {
  const accessToken = useAuthStore.getState().accessToken;
  if (!accessToken) throw new Error("Not authenticated");

  if (file.size === 0) {
    throw new Error("檔案是空的，沒辦法傳送");
  }
  const buffer = new Uint8Array(await file.arrayBuffer());

  // AES-GCM ciphertext = plaintext + 16-byte auth tag.
  const expectedEncryptedSize = buffer.byteLength + 16;
  const ticket = await mediaApi.requestUpload(accessToken, {
    mime: file.type || "application/octet-stream",
    encrypted_size: expectedEncryptedSize,
    conversation_id: conversationId,
  });

  const encrypted = await encryptFile(buffer, conversationId, ticket.object_id);

  await uploadCiphertext(ticket.upload_url, file.type || "application/octet-stream", encrypted.ciphertext);
  await mediaApi.finalize(accessToken, ticket.object_id);

  const descriptor: MediaDescriptor = {
    object_id: ticket.object_id,
    key: bytesToBase64(encrypted.key),
    nonce: bytesToBase64(encrypted.nonce),
    mime: file.type || "application/octet-stream",
    filename: file.name,
    size: file.size,
  };
  const descriptorJson = JSON.stringify(descriptor);

  return sendEncryptedPayload(
    conversationId,
    contentType,
    encodeText(descriptorJson),
    descriptorJson,
    options,
  );
}

async function sendEncryptedPayload(
  conversationId: string,
  contentType: string,
  plaintextBytes: Uint8Array,
  optimisticPlaintext: string,
  options: SendOptions = {},
): Promise<{ clientMsgId: string }> {
  const accessToken = useAuthStore.getState().accessToken;
  const userId = useAuthStore.getState().userId;
  const deviceId = useAuthStore.getState().deviceId;
  if (!accessToken || !userId || !deviceId) throw new Error("Not authenticated");

  const identity = await loadIdentity();
  if (!identity) throw new IdentityMissingError("Device identity key not found");

  const devices = await ensureDevices(accessToken, conversationId);
  if (devices.length === 0) {
    throw new NoPeerDevicesError(
      "對方還沒上線（沒有上傳裝置公鑰），等他登入過一次再試。",
    );
  }

  const envelopes: WsOutEnvelope[] = devices.map((d) => ({
    recipient_device_id: d.device_id,
    ciphertext: bytesToBase64(
      encryptForDevice(identity.privateKey, base64ToBytes(d.public_key), plaintextBytes),
    ),
  }));

  const clientMsgId = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  useChatStore.getState().addMessage(conversationId, {
    id: `pending-${clientMsgId}`,
    seq: Number.MAX_SAFE_INTEGER,
    conversation_id: conversationId,
    sender_user_id: userId,
    sender_device_id: deviceId,
    content_type: contentType,
    plaintext: optimisticPlaintext,
    reply_to_message_id: options.replyToMessageId ?? null,
    created_at: createdAt,
    delivered: false,
    client_msg_id: clientMsgId,
  });

  getChatWebSocket().send({
    type: "send",
    client_msg_id: clientMsgId,
    conversation_id: conversationId,
    content_type: contentType,
    envelopes,
    reply_to_message_id: options.replyToMessageId ?? null,
    created_at: createdAt,
  });

  return { clientMsgId };
}

async function ensureDevices(
  accessToken: string,
  conversationId: string,
): Promise<ConversationDeviceView[]> {
  const cached = useChatStore.getState().devicesByConversation[conversationId];
  if (cached && cached.length > 0) return cached;

  const fresh = await conversationsApi.listDevices(accessToken, conversationId);
  useChatStore.getState().setDevicesForConversation(conversationId, fresh);
  return fresh;
}
