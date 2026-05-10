"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api/client";
import { contactsApi, type ContactView } from "@/lib/api/contacts";
import { conversationsApi } from "@/lib/api/conversations";
import { useAuthStore } from "@/stores/auth-store";
import { useChatStore } from "@/stores/chat-store";
import { Avatar } from "@/components/brand/avatar";
import { Button } from "@/components/ui/button";

interface NewConversationDialogProps {
  open: boolean;
  onClose: () => void;
}

export function NewConversationDialog({ open, onClose }: NewConversationDialogProps) {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const upsertConversation = useChatStore((s) => s.upsertConversation);
  const setUserProfile = useChatStore((s) => s.setUserProfile);

  const [contacts, setContacts] = useState<ContactView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !accessToken) return;
    let alive = true;
    setLoadError(null);
    contactsApi
      .list(accessToken)
      .then((rows) => {
        if (alive) setContacts(rows);
      })
      .catch((err) => {
        if (alive) setLoadError(err instanceof Error ? err.message : "載入好友失敗");
      });
    return () => {
      alive = false;
    };
  }, [open, accessToken]);

  if (!open) return null;

  async function handlePick(contact: ContactView) {
    if (!accessToken) return;
    setPendingId(contact.user.id);
    setError(null);
    try {
      setUserProfile(contact.user);
      const conv = await conversationsApi.createDirect(accessToken, contact.user.id);
      upsertConversation(conv);
      onClose();
      router.push(`/conversations/${conv.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "建立對話失敗");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay px-4 backdrop-blur-sm">
      <div className="flex w-full max-w-md flex-col gap-4 rounded-card border border-line bg-bubble-peer p-6 shadow-hush-lg">
        <header>
          <h2 className="font-serif text-xl italic text-ink">開始新對話</h2>
          <p className="mt-1 text-sm text-ink-muted">從好友列表選一位開始對話。</p>
        </header>

        <div className="max-h-[55vh] overflow-y-auto">
          {contacts === null && !loadError && (
            <p className="px-2 py-6 text-center text-sm text-ink-subtle">載入好友中…</p>
          )}
          {loadError && (
            <p className="px-2 py-6 text-center text-sm text-danger">{loadError}</p>
          )}
          {contacts && contacts.length === 0 && (
            <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-ink-muted">
              還沒有好友。請先點上方「新增好友」加入。
            </p>
          )}
          {contacts && contacts.length > 0 && (
            <ul className="flex flex-col gap-0.5">
              {contacts.map((c) => (
                <li key={c.user.id}>
                  <button
                    type="button"
                    onClick={() => void handlePick(c)}
                    disabled={pendingId !== null}
                    className="flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors hover:bg-hover disabled:opacity-60"
                  >
                    <Avatar id={c.user.id} name={c.user.display_name} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {c.alias ?? c.user.display_name}
                        {c.alias && (
                          <span className="ml-1.5 font-normal text-ink-subtle">
                            ({c.user.display_name})
                          </span>
                        )}
                      </p>
                      <p className="truncate text-xs text-ink-subtle">{c.user.email}</p>
                    </div>
                    {pendingId === c.user.id && (
                      <span className="text-xs text-ink-subtle">建立中…</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            關閉
          </Button>
        </div>
      </div>
    </div>
  );
}
