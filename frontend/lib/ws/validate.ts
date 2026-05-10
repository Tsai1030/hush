/**
 * Hand-rolled runtime validator for WS inbound frames.
 *
 * The pure TS types in protocol.ts are erased at runtime, so a malicious or
 * buggy server could send something off-shape and we'd index into undefined.
 * This module is the trust boundary: parse JSON → validateInbound → handler.
 *
 * If a new WsIn* type is added to the union, extend the switch below — the
 * parser intentionally rejects unknown types rather than letting them through.
 */
import type { WsInbound } from "./protocol";

export class WsValidationError extends Error {}

const KNOWN_TYPES = new Set([
  "pong",
  "ack",
  "message",
  "read",
  "typing",
  "call_invite",
  "call_cancel",
  "reaction",
  "error",
]);

function isString(v: unknown): v is string {
  return typeof v === "string";
}

function isNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isBoolean(v: unknown): v is boolean {
  return typeof v === "boolean";
}

function requireFields(obj: Record<string, unknown>, type: string, fields: readonly string[]): void {
  for (const f of fields) {
    if (!(f in obj)) {
      throw new WsValidationError(`Missing field "${f}" on ${type} frame`);
    }
  }
}

export function validateInbound(raw: unknown): WsInbound {
  if (raw === null || typeof raw !== "object") {
    throw new WsValidationError("Frame is not an object");
  }
  const obj = raw as Record<string, unknown>;
  const type = obj.type;
  if (!isString(type) || !KNOWN_TYPES.has(type)) {
    throw new WsValidationError(`Unknown frame type: ${String(type)}`);
  }

  switch (type) {
    case "pong":
      return { type: "pong" };

    case "ack":
      requireFields(obj, type, ["client_msg_id", "server_msg_id", "conversation_id", "seq", "server_received_at"]);
      if (!isString(obj.client_msg_id) || !isString(obj.server_msg_id) || !isString(obj.conversation_id) || !isNumber(obj.seq) || !isString(obj.server_received_at)) {
        throw new WsValidationError("ack: bad field types");
      }
      return obj as unknown as WsInbound;

    case "message":
      requireFields(obj, type, ["id", "seq", "conversation_id", "sender_user_id", "sender_device_id", "content_type", "ciphertext", "created_at", "server_received_at"]);
      if (!isString(obj.id) || !isNumber(obj.seq) || !isString(obj.conversation_id) || !isString(obj.sender_user_id) || !isString(obj.sender_device_id) || !isString(obj.content_type) || !isString(obj.ciphertext) || !isString(obj.created_at) || !isString(obj.server_received_at)) {
        throw new WsValidationError("message: bad field types");
      }
      return obj as unknown as WsInbound;

    case "read":
      requireFields(obj, type, ["conversation_id", "message_id", "by_user_id"]);
      if (!isString(obj.conversation_id) || !isString(obj.message_id) || !isString(obj.by_user_id)) {
        throw new WsValidationError("read: bad field types");
      }
      return obj as unknown as WsInbound;

    case "typing":
      requireFields(obj, type, ["conversation_id", "user_id", "is_typing"]);
      if (!isString(obj.conversation_id) || !isString(obj.user_id) || !isBoolean(obj.is_typing)) {
        throw new WsValidationError("typing: bad field types");
      }
      return obj as unknown as WsInbound;

    case "call_invite":
      requireFields(obj, type, ["conversation_id", "caller_user_id", "caller_device_id", "mode", "room_name"]);
      if (!isString(obj.conversation_id) || !isString(obj.caller_user_id) || !isString(obj.caller_device_id) || !isString(obj.mode) || (obj.mode !== "voice" && obj.mode !== "video") || !isString(obj.room_name)) {
        throw new WsValidationError("call_invite: bad field types");
      }
      return obj as unknown as WsInbound;

    case "call_cancel":
      requireFields(obj, type, ["conversation_id", "caller_user_id"]);
      if (!isString(obj.conversation_id) || !isString(obj.caller_user_id)) {
        throw new WsValidationError("call_cancel: bad field types");
      }
      return obj as unknown as WsInbound;

    case "reaction":
      requireFields(obj, type, ["conversation_id", "message_id", "user_id", "emoji", "action"]);
      if (!isString(obj.conversation_id) || !isString(obj.message_id) || !isString(obj.user_id) || !isString(obj.emoji) || (obj.action !== "added" && obj.action !== "removed")) {
        throw new WsValidationError("reaction: bad field types");
      }
      return obj as unknown as WsInbound;

    case "error":
      requireFields(obj, type, ["code", "detail"]);
      if (!isString(obj.code) || !isString(obj.detail)) {
        throw new WsValidationError("error: bad field types");
      }
      return obj as unknown as WsInbound;
  }

  // Unreachable — KNOWN_TYPES guard above handles unrecognized types.
  throw new WsValidationError(`Unhandled frame type: ${type}`);
}
