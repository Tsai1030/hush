"use client";

import { useState } from "react";

import { ApiError } from "@/lib/api/client";
import { contactsApi } from "@/lib/api/contacts";
import { useAuthStore } from "@/stores/auth-store";
import { useChatStore } from "@/stores/chat-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface AddContactDialogProps {
  open: boolean;
  onClose: () => void;
}

export function AddContactDialog({ open, onClose }: AddContactDialogProps) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const setUserProfile = useChatStore((s) => s.setUserProfile);

  const [email, setEmail] = useState("");
  const [alias, setAlias] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMessage, setOkMessage] = useState<string | null>(null);

  if (!open) return null;

  function reset() {
    setEmail("");
    setAlias("");
    setError(null);
    setOkMessage(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken) return;
    setSubmitting(true);
    setError(null);
    setOkMessage(null);
    try {
      const contact = await contactsApi.addByEmail(
        accessToken,
        email.trim(),
        alias.trim() || undefined,
      );
      setUserProfile(contact.user);
      setOkMessage(`已加入 ${contact.user.display_name}`);
      setEmail("");
      setAlias("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加入失敗");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay px-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-card border border-line bg-bubble-peer p-6 shadow-hush-lg">
        <h2 className="font-serif text-xl italic text-ink">新增好友</h2>
        <p className="mt-1 text-sm text-ink-muted">
          輸入對方註冊的 Email 加入好友清單。
        </p>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="contact-email">Email</Label>
            <Input
              id="contact-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="someone@example.com"
              required
              autoFocus
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="contact-alias">備註（可選）</Label>
            <Input
              id="contact-alias"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
              placeholder="例：阿明、同事"
              maxLength={64}
            />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          {okMessage && <p className="text-sm text-presence">{okMessage}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                reset();
                onClose();
              }}
            >
              關閉
            </Button>
            <Button type="submit" disabled={submitting || !email.trim()}>
              {submitting ? "加入中…" : "加入"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
