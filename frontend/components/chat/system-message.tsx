"use client";

import { describeSystemEvent, parseSystemPayload } from "@/lib/chat/system-events";
import { useChatStore } from "@/stores/chat-store";
import { useAuthStore } from "@/stores/auth-store";
import type { DecryptedMessage } from "@/stores/chat-store";

interface SystemMessageProps {
  message: DecryptedMessage;
}

export function SystemMessage({ message }: SystemMessageProps) {
  const profiles = useChatStore((s) => s.userProfiles);
  const userId = useAuthStore((s) => s.userId);

  let text: string;
  try {
    const event = JSON.parse(message.plaintext);
    text = describeSystemEvent(event, profiles, userId ?? "", message.sender_user_id);
  } catch {
    text = "";
  }

  if (!text) {
    // Fallback: try parsing once more from plaintext-as-base64 (shouldn't happen with current path)
    try {
      const event = parseSystemPayload(btoa(unescape(encodeURIComponent(message.plaintext))));
      text = describeSystemEvent(event, profiles, userId ?? "", message.sender_user_id);
    } catch {
      text = "(system event)";
    }
  }

  return (
    <div className="flex w-full justify-center py-1.5">
      <span className="rounded-full bg-system px-3 py-1 text-xs text-ink-muted">{text}</span>
    </div>
  );
}
