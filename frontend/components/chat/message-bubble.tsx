"use client";

import { useEffect, useRef, useState } from "react";

import { reactionsApi } from "@/lib/api/reactions";
import { cn } from "@/lib/utils/cn";
import { useAuthStore } from "@/stores/auth-store";
import { useChatStore } from "@/stores/chat-store";
import type { DecryptedMessage, MessageReaction } from "@/stores/chat-store";

import { ReactionPicker } from "./reaction-picker";

interface MessageBubbleProps {
  message: DecryptedMessage;
  isOwn: boolean;
  onReply?: (message: DecryptedMessage) => void;
}

export function MessageBubble({ message, isOwn, onReply }: MessageBubbleProps) {
  const myUserId = useAuthStore((s) => s.userId);
  const accessToken = useAuthStore((s) => s.accessToken);
  const applyReaction = useChatStore((s) => s.applyReaction);

  const [pickerOpen, setPickerOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const isPending = message.id.startsWith("pending-");

  useEffect(() => {
    if (!pickerOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [pickerOpen]);

  async function toggleReaction(emoji: string) {
    if (!accessToken || !myUserId || isPending) return;
    setPickerOpen(false);
    const existing = (message.reactions ?? []).some(
      (r) => r.user_id === myUserId && r.emoji === emoji,
    );
    // Optimistic
    applyReaction(
      message.conversation_id,
      message.id,
      myUserId,
      emoji,
      existing ? "removed" : "added",
    );
    try {
      if (existing) {
        await reactionsApi.remove(accessToken, message.id, emoji);
      } else {
        await reactionsApi.add(accessToken, message.id, emoji);
      }
    } catch (err) {
      // Roll back on failure
      applyReaction(
        message.conversation_id,
        message.id,
        myUserId,
        emoji,
        existing ? "added" : "removed",
      );
      console.warn("Reaction toggle failed", err);
    }
  }

  return (
    <div
      ref={wrapperRef}
      className={cn(
        "group/bubble relative flex w-full items-end gap-1",
        isOwn ? "justify-end" : "justify-start",
      )}
    >
      {isOwn && onReply && !isPending && (
        <BubbleActions
          onReact={() => setPickerOpen((v) => !v)}
          onReply={() => onReply(message)}
        />
      )}

      <div className="flex max-w-[78%] flex-col">
        <div
          className={cn(
            "rounded-bubble px-3 py-1.5 text-[14.5px] leading-snug shadow-hush-sm",
            isOwn ? "bg-bubble-own text-ink-own" : "bg-bubble-peer text-ink",
            !message.delivered && "opacity-60",
          )}
        >
          {message.reply_to_message_id && (
            <ReplyQuote
              messageId={message.reply_to_message_id}
              conversationId={message.conversation_id}
              isOwn={isOwn}
            />
          )}
          <p className="whitespace-pre-wrap break-words">{message.plaintext}</p>
          <p
            className={cn(
              "mt-0.5 flex items-center justify-end gap-1 text-[10.5px] tabular-nums",
              isOwn ? "text-ink-own-soft" : "text-ink-subtle",
            )}
          >
            {isOwn && !message.delivered && <span>傳送中…</span>}
            <span>{formatTime(message.created_at)}</span>
            {isOwn && message.delivered && <ReadCheck isRead={!!message.read} />}
          </p>
        </div>

        {(message.reactions?.length ?? 0) > 0 && myUserId && (
          <ReactionBadges
            reactions={message.reactions ?? []}
            myUserId={myUserId}
            isOwn={isOwn}
            onToggle={(emoji) => void toggleReaction(emoji)}
          />
        )}
      </div>

      {!isOwn && onReply && !isPending && (
        <BubbleActions
          onReact={() => setPickerOpen((v) => !v)}
          onReply={() => onReply(message)}
        />
      )}

      {pickerOpen && (
        <div className={cn("absolute", isOwn ? "right-9" : "left-9")}>
          <ReactionPicker
            onPick={(emoji) => void toggleReaction(emoji)}
            align={isOwn ? "right" : "left"}
          />
        </div>
      )}
    </div>
  );
}

function BubbleActions({
  onReact,
  onReply,
}: {
  onReact: () => void;
  onReply: () => void;
}) {
  return (
    <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover/bubble:opacity-100">
      <button
        type="button"
        onClick={onReact}
        title="反應"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-input text-ink-muted hover:bg-active hover:text-accent"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <path d="M8 14s1.5 2 4 2 4-2 4-2" />
          <line x1="9" y1="9" x2="9.01" y2="9" />
          <line x1="15" y1="9" x2="15.01" y2="9" />
        </svg>
      </button>
      <button
        type="button"
        onClick={onReply}
        title="回覆"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-input text-ink-muted hover:bg-active hover:text-accent"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="9 17 4 12 9 7" />
          <path d="M20 18v-2a4 4 0 0 0-4-4H4" />
        </svg>
      </button>
    </div>
  );
}

function ReactionBadges({
  reactions,
  myUserId,
  isOwn,
  onToggle,
}: {
  reactions: MessageReaction[];
  myUserId: string;
  isOwn: boolean;
  onToggle: (emoji: string) => void;
}) {
  // Aggregate by emoji
  const grouped = new Map<string, { count: number; mine: boolean }>();
  for (const r of reactions) {
    const entry = grouped.get(r.emoji) ?? { count: 0, mine: false };
    entry.count += 1;
    if (r.user_id === myUserId) entry.mine = true;
    grouped.set(r.emoji, entry);
  }

  return (
    <div
      className={cn(
        "mt-1 flex flex-wrap gap-1",
        isOwn ? "justify-end" : "justify-start",
      )}
    >
      {[...grouped.entries()].map(([emoji, { count, mine }]) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onToggle(emoji)}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[12px] transition-colors",
            mine
              ? "border-accent bg-accent-soft text-accent"
              : "border-line bg-bubble-peer text-ink-muted hover:bg-hover",
          )}
        >
          <span>{emoji}</span>
          <span className="text-[10.5px] font-semibold tabular-nums">{count}</span>
        </button>
      ))}
    </div>
  );
}

function ReplyQuote({
  messageId,
  conversationId,
  isOwn,
}: {
  messageId: string;
  conversationId: string;
  isOwn: boolean;
}) {
  const original = useChatStore((s) =>
    (s.messagesByConversation[conversationId] ?? []).find((m) => m.id === messageId),
  );
  const profiles = useChatStore((s) => s.userProfiles);
  const myUserId = useAuthStore((s) => s.userId);

  if (!original) {
    return (
      <div
        className={cn(
          "mb-1 rounded-md px-2 py-1 text-[12.5px]",
          isOwn ? "bg-quote-on-own" : "bg-quote-on-peer",
        )}
      >
        <p className="text-ink-subtle italic">原訊息無法顯示</p>
      </div>
    );
  }

  const senderName =
    original.sender_user_id === myUserId
      ? "你"
      : profiles[original.sender_user_id]?.display_name ?? "成員";

  const snippet =
    original.content_type === "text"
      ? original.plaintext
      : original.content_type === "image"
        ? "📷 圖片"
        : original.content_type === "video"
          ? "📹 影片"
          : original.content_type === "audio"
            ? "🎙️ 語音訊息"
            : original.content_type === "sticker"
              ? "貼圖"
              : "檔案";

  return (
    <div
      className={cn(
        "mb-1 rounded-md px-2 py-1 text-[12.5px] leading-tight",
        isOwn ? "bg-quote-on-own" : "bg-quote-on-peer",
      )}
    >
      <p className="font-semibold text-accent">{senderName}</p>
      <p className="line-clamp-1 text-ink-muted">{snippet}</p>
    </div>
  );
}

function ReadCheck({ isRead }: { isRead: boolean }) {
  return (
    <span className={cn("inline-flex", isRead ? "text-accent" : "text-ink-own-soft")}>
      <svg
        width="14"
        height="11"
        viewBox="0 0 18 14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <polyline points="1 7 5 11 11 4" />
        {isRead && <polyline points="7 11 11 7 17 1" />}
      </svg>
    </span>
  );
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}
