"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api/client";
import { contactsApi, type ContactView } from "@/lib/api/contacts";
import { groupsApi } from "@/lib/api/groups";
import { useAuthStore } from "@/stores/auth-store";
import { useChatStore } from "@/stores/chat-store";
import { Avatar } from "@/components/brand/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface NewGroupDialogProps {
  open: boolean;
  onClose: () => void;
}

export function NewGroupDialog({ open, onClose }: NewGroupDialogProps) {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const upsertConversation = useChatStore((s) => s.upsertConversation);

  const [contacts, setContacts] = useState<ContactView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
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

  function toggle(userId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  function reset() {
    setTitle("");
    setSelected(new Set());
    setError(null);
  }

  async function handleCreate() {
    if (!accessToken || !title.trim() || selected.size === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const conv = await groupsApi.create(accessToken, {
        title: title.trim(),
        member_user_ids: [...selected],
      });
      upsertConversation(conv);
      reset();
      onClose();
      router.push(`/conversations/${conv.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "建立群組失敗");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay px-4 backdrop-blur-sm">
      <div className="flex w-full max-w-lg flex-col gap-4 rounded-card border border-line bg-bubble-peer p-6 shadow-hush-lg">
        <header>
          <h2 className="font-serif text-xl italic text-ink">建立群組</h2>
          <p className="mt-1 text-sm text-ink-muted">
            設定群組名稱，從好友列表挑選成員（至少一位）。
          </p>
        </header>

        <div className="flex flex-col gap-2">
          <Label htmlFor="group-title">群組名稱</Label>
          <Input
            id="group-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={128}
            placeholder="例：週末聚會"
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label>選擇成員（{selected.size}）</Label>
          <div className="max-h-[40vh] overflow-y-auto rounded-card border border-line">
            {contacts === null && !loadError && (
              <p className="px-4 py-6 text-center text-sm text-ink-subtle">
                載入好友中…
              </p>
            )}
            {loadError && (
              <p className="px-4 py-6 text-center text-sm text-danger">{loadError}</p>
            )}
            {contacts && contacts.length === 0 && (
              <p className="px-4 py-6 text-center text-sm text-ink-muted">
                還沒有好友。請先點上方「新增好友」加入。
              </p>
            )}
            {contacts && contacts.length > 0 && (
              <ul>
                {contacts.map((c) => {
                  const isOn = selected.has(c.user.id);
                  return (
                    <li key={c.user.id}>
                      <button
                        type="button"
                        onClick={() => toggle(c.user.id)}
                        className="flex w-full items-center gap-3 border-b border-line-subtle px-3 py-2 text-left transition-colors last:border-0 hover:bg-hover"
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                            isOn
                              ? "border-accent bg-accent text-ink-accent"
                              : "border-line bg-app"
                          }`}
                        >
                          {isOn && (
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          )}
                        </span>
                        <Avatar id={c.user.id} name={c.user.display_name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-ink">
                            {c.alias ?? c.user.display_name}
                          </p>
                          <p className="truncate text-xs text-ink-subtle">{c.user.email}</p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            取消
          </Button>
          <Button
            type="button"
            onClick={() => void handleCreate()}
            disabled={submitting || !title.trim() || selected.size === 0}
          >
            {submitting ? "建立中…" : "建立群組"}
          </Button>
        </div>
      </div>
    </div>
  );
}
