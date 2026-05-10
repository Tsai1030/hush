"use client";

import { useEffect, useRef } from "react";

import type { DecryptedMessage } from "@/stores/chat-store";

import { MediaBubble } from "./media-bubble";
import { MessageBubble } from "./message-bubble";
import { SystemMessage } from "./system-message";

interface MessageListProps {
  messages: DecryptedMessage[];
  currentUserId: string;
  onReply?: (message: DecryptedMessage) => void;
}

const MEDIA_CONTENT_TYPES = new Set(["image", "audio", "video", "file", "sticker"]);

export function MessageList({ messages, currentUserId, onReply }: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-4 md:px-6">
      {messages.length === 0 ? (
        <div className="flex h-full items-center justify-center text-sm text-ink-subtle">
          還沒有訊息，傳一句話開始吧。
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {messages.map((m) => {
            const isOwn = m.sender_user_id === currentUserId;
            if (m.content_type === "system") return <SystemMessage key={m.id} message={m} />;
            if (MEDIA_CONTENT_TYPES.has(m.content_type)) {
              return (
                <MediaBubble
                  key={m.id}
                  message={m}
                  isOwn={isOwn}
                  onReply={onReply}
                />
              );
            }
            return (
              <MessageBubble
                key={m.id}
                message={m}
                isOwn={isOwn}
                onReply={onReply}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
