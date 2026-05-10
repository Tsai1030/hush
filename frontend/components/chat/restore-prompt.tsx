"use client";

import { useState } from "react";

import { ApiError } from "@/lib/api/client";
import {
  WrongPhraseError,
  restoreFromPhrase,
} from "@/lib/chat/backup";
import { useAuthStore } from "@/stores/auth-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface RestorePromptProps {
  onClose: () => void;
}

export function RestorePrompt({ onClose }: RestorePromptProps) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const userId = useAuthStore((s) => s.userId);
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  async function handleRestore() {
    if (!accessToken || !userId) return;
    const trimmed = phrase.trim().toLowerCase();
    const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
    if (wordCount !== 24) {
      setError("請輸入完整的 24 個單字（用空格分隔）");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const outcome = await restoreFromPhrase(accessToken, trimmed, userId);
      if (!outcome.backupExists) {
        setResult("驗證成功，但目前還沒有備份可以還原。");
      } else {
        setResult(`已還原 ${outcome.messageCount} 則訊息`);
      }
      setTimeout(() => {
        onClose();
        // Force a refresh so chat pages re-read from IndexedDB
        if (typeof window !== "undefined") window.location.reload();
      }, 1500);
    } catch (err) {
      if (err instanceof WrongPhraseError) {
        setError(err.message);
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : "還原失敗");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-overlay px-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-card border border-line bg-bubble-peer p-6 shadow-hush-lg">
        <h2 className="font-serif text-xl italic text-ink">還原訊息歷史？</h2>
        <p className="mt-1 text-sm text-ink-muted">
          這個裝置目前沒有訊息資料，但伺服器上有你之前的加密備份。
          輸入註冊時抄寫的 24 字恢復短語就能解密還原。
        </p>
        <div className="mt-4 flex flex-col gap-3">
          <Label htmlFor="phrase-input">24 字恢復短語</Label>
          <textarea
            id="phrase-input"
            rows={4}
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            placeholder="example word1 word2 ... word24"
            className="w-full rounded-lg border border-line bg-app px-3 py-2 font-mono text-sm leading-relaxed text-ink focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          {error && <p className="text-sm text-danger">{error}</p>}
          {result && <p className="text-sm text-presence">{result}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              先不還原
            </Button>
            <Button
              type="button"
              onClick={() => void handleRestore()}
              disabled={busy || !phrase.trim()}
            >
              {busy ? "解密中…" : "還原"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
