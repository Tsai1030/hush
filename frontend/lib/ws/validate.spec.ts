import { describe, expect, it } from "vitest";

import { WsValidationError, validateInbound } from "./validate";

describe("validateInbound", () => {
  it("accepts a well-formed pong", () => {
    expect(validateInbound({ type: "pong" })).toEqual({ type: "pong" });
  });

  it("accepts a well-formed message frame", () => {
    const frame = {
      type: "message",
      id: "00000000-0000-0000-0000-000000000001",
      seq: 42,
      conversation_id: "00000000-0000-0000-0000-000000000002",
      sender_user_id: "00000000-0000-0000-0000-000000000003",
      sender_device_id: "00000000-0000-0000-0000-000000000004",
      content_type: "text",
      ciphertext: "AAAA",
      reply_to_message_id: null,
      created_at: "2026-05-10T00:00:00Z",
      server_received_at: "2026-05-10T00:00:01Z",
    };
    expect(validateInbound(frame)).toEqual(frame);
  });

  it("rejects unknown frame types", () => {
    expect(() => validateInbound({ type: "spoof" })).toThrow(WsValidationError);
  });

  it("rejects null and non-object input", () => {
    expect(() => validateInbound(null)).toThrow(WsValidationError);
    expect(() => validateInbound("hello")).toThrow(WsValidationError);
    expect(() => validateInbound(42)).toThrow(WsValidationError);
  });

  it("rejects ack with missing field", () => {
    expect(() =>
      validateInbound({
        type: "ack",
        client_msg_id: "x",
        server_msg_id: "y",
        conversation_id: "z",
        seq: 1,
        // missing server_received_at
      }),
    ).toThrow(WsValidationError);
  });

  it("rejects message with non-string ciphertext", () => {
    expect(() =>
      validateInbound({
        type: "message",
        id: "a",
        seq: 1,
        conversation_id: "b",
        sender_user_id: "c",
        sender_device_id: "d",
        content_type: "text",
        ciphertext: 123, // wrong type
        reply_to_message_id: null,
        created_at: "t",
        server_received_at: "t",
      }),
    ).toThrow(WsValidationError);
  });

  it("rejects call_invite with bad mode", () => {
    expect(() =>
      validateInbound({
        type: "call_invite",
        conversation_id: "a",
        caller_user_id: "b",
        caller_device_id: "c",
        mode: "screenshare", // not "voice" | "video"
        room_name: "r",
      }),
    ).toThrow(WsValidationError);
  });

  it("rejects reaction with bad action enum", () => {
    expect(() =>
      validateInbound({
        type: "reaction",
        conversation_id: "a",
        message_id: "b",
        user_id: "c",
        emoji: "👍",
        action: "toggled", // not "added" | "removed"
      }),
    ).toThrow(WsValidationError);
  });

  it("rejects typing with non-boolean is_typing", () => {
    expect(() =>
      validateInbound({
        type: "typing",
        conversation_id: "a",
        user_id: "b",
        is_typing: "yes",
      }),
    ).toThrow(WsValidationError);
  });
});
