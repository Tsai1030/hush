"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ApiError } from "@/lib/api/client";
import { conversationsApi, type ConversationView } from "@/lib/api/conversations";
import { groupsApi } from "@/lib/api/groups";
import { usersApi } from "@/lib/api/users";
import { useAuthStore } from "@/stores/auth-store";
import { useChatStore } from "@/stores/chat-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface GroupSettingsPanelProps {
  conversation: ConversationView;
  onClose: () => void;
}

export function GroupSettingsPanel({ conversation, onClose }: GroupSettingsPanelProps) {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const userId = useAuthStore((s) => s.userId);
  const profiles = useChatStore((s) => s.userProfiles);
  const upsertConversation = useChatStore((s) => s.upsertConversation);
  const setUserProfile = useChatStore((s) => s.setUserProfile);
  const setDevicesForConversation = useChatStore((s) => s.setDevicesForConversation);

  const [title, setTitle] = useState(conversation.title ?? "");
  const [pendingEmail, setPendingEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    const missing = conversation.member_user_ids.filter((id) => !profiles[id]);
    if (missing.length === 0) return;
    Promise.all(
      missing.map(async (id) => {
        try {
          const u = await usersApi.getById(accessToken, id);
          setUserProfile(u);
        } catch {
          /* ignore */
        }
      }),
    );
  }, [accessToken, conversation.member_user_ids, profiles, setUserProfile]);

  async function handleRename() {
    if (!accessToken || !title.trim() || title === conversation.title) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await groupsApi.rename(accessToken, conversation.id, title.trim());
      upsertConversation(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "改名失敗");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember() {
    if (!accessToken || !pendingEmail.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const search = await usersApi.searchByEmail(accessToken, pendingEmail.trim());
      if (!search.found || !search.user) {
        setError(`找不到 ${pendingEmail.trim()}`);
        return;
      }
      setUserProfile(search.user);
      await groupsApi.addMembers(accessToken, conversation.id, [search.user.id]);
      const fresh = await conversationsApi.list(accessToken);
      const updated = fresh.find((c) => c.id === conversation.id);
      if (updated) upsertConversation(updated);
      const devices = await conversationsApi.listDevices(accessToken, conversation.id);
      setDevicesForConversation(conversation.id, devices);
      setPendingEmail("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加入失敗");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(targetUserId: string) {
    if (!accessToken) return;
    setBusy(true);
    setError(null);
    try {
      await groupsApi.removeMember(accessToken, conversation.id, targetUserId);
      const fresh = await conversationsApi.list(accessToken);
      const updated = fresh.find((c) => c.id === conversation.id);
      if (updated) {
        upsertConversation(updated);
      } else if (targetUserId === userId) {
        // We left ourselves — go home
        router.push("/");
        return;
      }
      const devices = await conversationsApi.listDevices(accessToken, conversation.id);
      setDevicesForConversation(conversation.id, devices);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "移除失敗");
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="fixed inset-0 z-30 flex flex-col gap-4 overflow-y-auto border-l border-line-subtle bg-sidebar px-5 py-4 md:static md:z-auto md:w-80 md:shrink-0">
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-lg italic text-ink">群組設定</h2>
        <button
          type="button"
          onClick={onClose}
          className="text-sm text-ink-muted hover:text-ink"
        >
          關閉
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="group-title-edit">群組名稱</Label>
        <div className="flex gap-2">
          <Input
            id="group-title-edit"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={128}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void handleRename()}
            disabled={busy || !title.trim() || title === conversation.title}
          >
            儲存
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label>加入成員</Label>
        <div className="flex gap-2">
          <Input
            type="email"
            value={pendingEmail}
            onChange={(e) => setPendingEmail(e.target.value)}
            placeholder="someone@example.com"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleAddMember();
              }
            }}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void handleAddMember()}
            disabled={busy || !pendingEmail.trim()}
          >
            加入
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label>成員（{conversation.member_user_ids.length}）</Label>
        <ul className="flex flex-col gap-1 rounded-card border border-line bg-bubble-peer">
          {conversation.member_user_ids.map((memberId) => {
            const profile = profiles[memberId];
            const isSelf = memberId === userId;
            return (
              <li
                key={memberId}
                className="flex items-center justify-between border-b border-line-subtle px-3 py-2 text-sm last:border-0"
              >
                <div className="min-w-0">
                  <p className="truncate text-ink">
                    {profile?.display_name ?? memberId.slice(0, 8)}
                    {isSelf && <span className="ml-1 text-xs text-ink-subtle">（你）</span>}
                  </p>
                  {profile?.email && (
                    <p className="truncate text-xs text-ink-subtle">{profile.email}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemove(memberId)}
                  disabled={busy}
                  className="text-xs text-ink-muted hover:text-danger disabled:opacity-50"
                >
                  {isSelf ? "離開" : "移除"}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}
    </aside>
  );
}
