import type { Uuid } from "@/types/api";

// ---- Inbound (server → client) ----

export interface WsInPong {
  type: "pong";
}

export interface WsInAck {
  type: "ack";
  client_msg_id: string;
  server_msg_id: Uuid;
  conversation_id: Uuid;
  seq: number;
  server_received_at: string;
}

export interface WsInMessage {
  type: "message";
  id: Uuid;
  seq: number;
  conversation_id: Uuid;
  sender_user_id: Uuid;
  sender_device_id: Uuid;
  content_type: string;
  ciphertext: string; // base64
  reply_to_message_id: Uuid | null;
  created_at: string;
  server_received_at: string;
}

export interface WsInRead {
  type: "read";
  conversation_id: Uuid;
  message_id: Uuid;
  by_user_id: Uuid;
}

export interface WsInTyping {
  type: "typing";
  conversation_id: Uuid;
  user_id: Uuid;
  is_typing: boolean;
}

export interface WsInCallInvite {
  type: "call_invite";
  conversation_id: Uuid;
  caller_user_id: Uuid;
  caller_device_id: Uuid;
  mode: "voice" | "video";
  room_name: string;
  encrypted_key: string | null;
}

export interface WsInCallCancel {
  type: "call_cancel";
  conversation_id: Uuid;
  caller_user_id: Uuid;
}

export interface WsInReaction {
  type: "reaction";
  conversation_id: Uuid;
  message_id: Uuid;
  user_id: Uuid;
  emoji: string;
  action: "added" | "removed";
}

export interface WsInError {
  type: "error";
  code: string;
  detail: string;
}

export type WsInbound =
  | WsInPong
  | WsInAck
  | WsInMessage
  | WsInRead
  | WsInTyping
  | WsInCallInvite
  | WsInCallCancel
  | WsInReaction
  | WsInError;

// ---- Outbound (client → server) ----

export interface WsOutPing {
  type: "ping";
}

export interface WsOutEnvelope {
  recipient_device_id: Uuid;
  ciphertext: string; // base64
}

export interface WsOutSend {
  type: "send";
  client_msg_id: string;
  conversation_id: Uuid;
  content_type: string;
  envelopes: WsOutEnvelope[];
  reply_to_message_id?: Uuid | null;
  created_at: string;
}

export interface WsOutRead {
  type: "read";
  conversation_id: Uuid;
  message_id: Uuid;
}

export interface WsOutTyping {
  type: "typing";
  conversation_id: Uuid;
  is_typing: boolean;
}

export interface WsOutCallInvite {
  type: "call_invite";
  conversation_id: Uuid;
  mode: "voice" | "video";
  room_name: string;
  envelopes: WsOutEnvelope[];
}

export interface WsOutCallCancel {
  type: "call_cancel";
  conversation_id: Uuid;
}

export type WsOutbound =
  | WsOutPing
  | WsOutSend
  | WsOutRead
  | WsOutTyping
  | WsOutCallInvite
  | WsOutCallCancel;
