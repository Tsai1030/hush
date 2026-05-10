"use client";

import { useEffect, useState } from "react";

import { downloadCiphertext, mediaApi } from "@/lib/api/media";
import { decryptFile } from "@/lib/crypto/file-cipher";
import { base64ToBytes } from "@/lib/crypto/encoding";
import { getSticker } from "@/lib/stickers";
import { cn } from "@/lib/utils/cn";
import { useAuthStore } from "@/stores/auth-store";
import type { DecryptedMessage } from "@/stores/chat-store";

interface MediaBubbleProps {
  message: DecryptedMessage;
  isOwn: boolean;
  onReply?: (message: DecryptedMessage) => void;
}

interface Descriptor {
  object_id: string;
  key: string;
  nonce: string;
  mime: string;
  filename: string;
  size: number;
}

export function MediaBubble({ message, isOwn }: MediaBubbleProps) {
  if (message.content_type === "sticker") {
    return <StickerBubble message={message} isOwn={isOwn} />;
  }
  if (message.content_type === "image") {
    return <ImageBubble message={message} isOwn={isOwn} />;
  }
  if (message.content_type === "audio") {
    return <AudioBubble message={message} isOwn={isOwn} />;
  }
  if (message.content_type === "video") {
    return <VideoBubble message={message} isOwn={isOwn} />;
  }
  return <FileBubble message={message} isOwn={isOwn} />;
}

function StickerBubble({ message, isOwn }: MediaBubbleProps) {
  const { sticker_id } = safeParse<{ sticker_id: string }>(message.plaintext) ?? {
    sticker_id: "",
  };
  const sticker = getSticker(sticker_id);
  return (
    <div className={cn("flex w-full", isOwn ? "justify-end" : "justify-start")}>
      <div className={cn("max-w-[40%]", !message.delivered && "opacity-60")}>
        {sticker ? (
          <img src={sticker.url} alt={sticker.label} className="h-24 w-24" />
        ) : (
          <div className="rounded-bubble bg-bubble-peer px-4 py-2 text-sm text-ink-muted shadow-hush-sm">
            (未知貼圖)
          </div>
        )}
      </div>
    </div>
  );
}

function ImageBubble({ message, isOwn }: MediaBubbleProps) {
  const blobUrl = useDecryptedMedia(message);
  return (
    <div className={cn("flex w-full", isOwn ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[60%] overflow-hidden rounded-bubble shadow-hush-sm",
          !message.delivered && "opacity-60",
        )}
      >
        {blobUrl ? (
          <img src={blobUrl} alt="image" className="h-auto w-full" />
        ) : (
          <div className="flex h-32 w-32 items-center justify-center rounded-bubble bg-bubble-peer text-xs text-ink-subtle">
            載入圖片中…
          </div>
        )}
      </div>
    </div>
  );
}

function VideoBubble({ message, isOwn }: MediaBubbleProps) {
  const blobUrl = useDecryptedMedia(message);
  return (
    <div className={cn("flex w-full", isOwn ? "justify-end" : "justify-start")}>
      <div className={cn("max-w-[70%]", !message.delivered && "opacity-60")}>
        {blobUrl ? (
          <video src={blobUrl} controls className="rounded-bubble" />
        ) : (
          <div className="flex h-32 items-center justify-center rounded-bubble bg-bubble-peer px-6 text-xs text-ink-subtle">
            載入影片中…
          </div>
        )}
      </div>
    </div>
  );
}

function AudioBubble({ message, isOwn }: MediaBubbleProps) {
  const blobUrl = useDecryptedMedia(message);
  const descriptor = safeParse<Descriptor>(message.plaintext);

  return (
    <div className={cn("flex w-full", isOwn ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "flex w-full max-w-[85%] flex-col gap-2 rounded-bubble border border-line bg-bubble-peer px-4 py-3 text-sm shadow-hush-sm md:w-72 md:max-w-none",
          !message.delivered && "opacity-60",
        )}
      >
        <div className="flex items-center gap-2 text-ink">
          <span aria-hidden>🎙️</span>
          <span className="truncate font-medium">
            {descriptor?.filename ?? "語音訊息"}
          </span>
          {descriptor && (
            <span className="ml-auto text-xs text-ink-subtle">
              {formatBytes(descriptor.size)}
            </span>
          )}
        </div>
        {blobUrl ? (
          <audio
            src={blobUrl}
            controls
            preload="metadata"
            className="h-10 w-full"
          />
        ) : (
          <p className="text-xs text-ink-subtle">載入語音中…</p>
        )}
      </div>
    </div>
  );
}

function FileBubble({ message, isOwn }: MediaBubbleProps) {
  const descriptor = safeParse<Descriptor>(message.plaintext);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const accessToken = useAuthStore((s) => s.accessToken);

  async function handleDownload() {
    if (!descriptor || !accessToken) return;
    setDownloading(true);
    setError(null);
    try {
      const ticket = await mediaApi.requestDownload(accessToken, descriptor.object_id);
      const ciphertext = await downloadCiphertext(ticket.download_url);
      const plaintext = await decryptFile(
        ciphertext,
        base64ToBytes(descriptor.key),
        base64ToBytes(descriptor.nonce),
        message.conversation_id,
        descriptor.object_id,
      );
      const buffer = plaintext.buffer.slice(
        plaintext.byteOffset,
        plaintext.byteOffset + plaintext.byteLength,
      ) as ArrayBuffer;
      const blob = new Blob([buffer], { type: descriptor.mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = descriptor.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "下載失敗");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className={cn("flex w-full", isOwn ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "flex max-w-[80%] items-center gap-3 rounded-bubble px-3 py-2.5 text-sm shadow-hush-sm",
          isOwn ? "bg-bubble-own text-ink-own" : "bg-bubble-peer text-ink",
          !message.delivered && "opacity-60",
        )}
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{descriptor?.filename ?? "(未知檔案)"}</p>
          <p className={cn("text-xs", isOwn ? "text-ink-own-soft" : "text-ink-subtle")}>
            {descriptor ? formatBytes(descriptor.size) : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading || !descriptor}
          className={cn(
            "shrink-0 text-xs underline-offset-2 hover:underline disabled:opacity-50",
            isOwn ? "text-ink-own-soft" : "text-accent",
          )}
        >
          {downloading ? "下載中…" : "下載"}
        </button>
        {error && <p className="basis-full text-xs text-danger">{error}</p>}
      </div>
    </div>
  );
}

function useDecryptedMedia(message: DecryptedMessage): string | null {
  const accessToken = useAuthStore((s) => s.accessToken);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    const descriptor = safeParse<Descriptor>(message.plaintext);
    if (!descriptor) return;

    let alive = true;
    let revoked: string | null = null;

    (async () => {
      try {
        const ticket = await mediaApi.requestDownload(accessToken, descriptor.object_id);
        const ciphertext = await downloadCiphertext(ticket.download_url);
        const plaintext = await decryptFile(
          ciphertext,
          base64ToBytes(descriptor.key),
          base64ToBytes(descriptor.nonce),
          message.conversation_id,
          descriptor.object_id,
        );
        if (!alive) return;
        const buffer = plaintext.buffer.slice(
          plaintext.byteOffset,
          plaintext.byteOffset + plaintext.byteLength,
        ) as ArrayBuffer;
        const blob = new Blob([buffer], { type: descriptor.mime });
        const blobUrl = URL.createObjectURL(blob);
        revoked = blobUrl;
        setUrl(blobUrl);
      } catch (err) {
        console.warn("Failed to load media", message.id, err);
      }
    })();

    return () => {
      alive = false;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [accessToken, message.id, message.plaintext]);

  return url;
}

function safeParse<T>(json: string): T | null {
  try {
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
