"use client";

import { useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import type { DecryptedMessage } from "@/stores/chat-store";

import { StickerPicker } from "./sticker-picker";
import { VoiceRecorder } from "./voice-recorder";

export type MediaContentType = "image" | "audio" | "video" | "file";

export type OutgoingPayload =
  | { type: "text"; text: string }
  | { type: "sticker"; sticker_id: string }
  | { type: "media"; file: File; contentType: MediaContentType };

interface ComposerProps {
  onSend: (payload: OutgoingPayload) => void | Promise<void>;
  disabled?: boolean;
  replyTo?: DecryptedMessage | null;
  onCancelReply?: () => void;
  peerName?: (userId: string) => string;
}

export function Composer({
  onSend,
  disabled = false,
  replyTo,
  onCancelReply,
  peerName,
}: ComposerProps) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const [showVoice, setShowVoice] = useState(false);
  const [mobileToolsCollapsed, setMobileToolsCollapsed] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  async function dispatch(payload: OutgoingPayload) {
    setBusy(true);
    try {
      await onSend(payload);
    } finally {
      setBusy(false);
    }
  }

  async function handleSendText() {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setText("");
    await dispatch({ type: "text", text: trimmed });
  }

  async function handleFile(file: File | null | undefined, contentType: MediaContentType) {
    if (!file) return;
    await dispatch({ type: "media", file, contentType });
  }

  return (
    <div className="relative bg-chat pb-2 md:pb-3">
      {showStickers && (
        <StickerPicker
          onPick={(stickerId) => dispatch({ type: "sticker", sticker_id: stickerId })}
          onClose={() => setShowStickers(false)}
        />
      )}
      {showVoice && (
        <VoiceRecorder
          onRecorded={async (file) => {
            setShowVoice(false);
            await dispatch({ type: "media", file, contentType: "audio" });
          }}
          onCancel={() => setShowVoice(false)}
        />
      )}

      {replyTo && (
        <div className="flex items-center gap-3 border-b border-line-subtle px-4 py-2">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0 text-accent"
          >
            <polyline points="9 17 4 12 9 7" />
            <path d="M20 18v-2a4 4 0 0 0-4-4H4" />
          </svg>
          <div className="min-w-0 flex-1 text-[12.5px] leading-tight">
            <p className="font-semibold text-accent">
              回覆{" "}
              {peerName ? peerName(replyTo.sender_user_id) : "成員"}
            </p>
            <p className="line-clamp-1 text-ink-muted">
              {replyTo.content_type === "text"
                ? replyTo.plaintext
                : replyTo.content_type === "image"
                  ? "📷 圖片"
                  : replyTo.content_type === "video"
                    ? "📹 影片"
                    : replyTo.content_type === "audio"
                      ? "🎙️ 語音訊息"
                      : replyTo.content_type === "sticker"
                        ? "貼圖"
                        : "檔案"}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-hover hover:text-ink"
            title="取消回覆"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}

      <div className="flex items-end gap-1.5 px-2 md:gap-2 md:px-4 md:py-2">
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            void handleFile(f, "image");
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            void handleFile(f, "image");
          }}
        />
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            void handleFile(f, pickContentType(f));
          }}
        />

        <button
          type="button"
          title="展開工具"
          onClick={() => setMobileToolsCollapsed(false)}
          className={
            mobileToolsCollapsed
              ? "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-hover hover:text-accent md:hidden"
              : "hidden"
          }
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>

        <div
          className={
            mobileToolsCollapsed
              ? "hidden items-center gap-0.5 pb-0.5 md:flex"
              : "flex items-center gap-0.5 pb-0.5"
          }
        >
          <ToolButton title="貼圖" onClick={() => setShowStickers((v) => !v)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <path d="M8 14s1.5 2 4 2 4-2 4-2" />
              <line x1="9" y1="9" x2="9.01" y2="9" />
              <line x1="15" y1="9" x2="15.01" y2="9" />
            </svg>
          </ToolButton>
          <ToolButton title="圖片" onClick={() => imageInputRef.current?.click()}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
          </ToolButton>
          <ToolButton title="拍照" onClick={() => cameraInputRef.current?.click()}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          </ToolButton>
          <ToolButton title="錄音" onClick={() => setShowVoice((v) => !v)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          </ToolButton>
          <ToolButton title="檔案" onClick={() => fileInputRef.current?.click()}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          </ToolButton>
        </div>

        <div className="flex flex-1 items-end gap-2 rounded-bubble bg-input px-3 py-1">
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setMobileToolsCollapsed(true)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSendText();
              }
            }}
            placeholder="輸入訊息…"
            disabled={disabled || busy}
            className="border-0 bg-transparent px-0 focus-visible:ring-0 focus-visible:border-transparent"
          />
        </div>
        <button
          type="button"
          onClick={() => void handleSendText()}
          disabled={disabled || busy || !text.trim()}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-ink-accent transition-colors hover:bg-accent-strong disabled:opacity-40 disabled:cursor-not-allowed"
          title="送出"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function ToolButton({
  children,
  title,
  onClick,
}: {
  children: React.ReactNode;
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-hover hover:text-accent md:h-9 md:w-9"
    >
      {children}
    </button>
  );
}

function pickContentType(file: File): MediaContentType {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("audio/")) return "audio";
  if (file.type.startsWith("video/")) return "video";
  return "file";
}
