"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { authApi } from "@/lib/api/auth";
import { conversationsApi } from "@/lib/api/conversations";
import { usersApi } from "@/lib/api/users";
import { searchMessages } from "@/lib/chat/persistence";
import { clearRecoveryKey } from "@/lib/chat/recovery-key";
import { clearStoredDeviceId } from "@/lib/device";
import { clearChatDb, type StoredMessage } from "@/lib/storage/db";
import { useAuthStore } from "@/stores/auth-store";
import { useChatStore } from "@/stores/chat-store";

import { Avatar } from "@/components/brand/avatar";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { AddContactDialog } from "./add-contact-dialog";
import { ConversationList } from "./conversation-list";
import { NewConversationDialog } from "./new-conversation-dialog";
import { NewGroupDialog } from "./new-group-dialog";
import { NotificationToggle } from "./notification-toggle";
import { SearchResults } from "./search-results";

type DialogKind = null | "addContact" | "newConversation" | "newGroup";

export function Sidebar() {
  const router = useRouter();
  const params = useParams();
  const activeId =
    params && typeof (params as { id?: unknown }).id === "string"
      ? ((params as { id: string }).id)
      : undefined;

  const accessToken = useAuthStore((s) => s.accessToken);
  const userId = useAuthStore((s) => s.userId);
  const clearAuth = useAuthStore((s) => s.clear);

  const conversations = useChatStore((s) => s.conversations);
  const userProfiles = useChatStore((s) => s.userProfiles);
  const setConversations = useChatStore((s) => s.setConversations);
  const setUserProfile = useChatStore((s) => s.setUserProfile);
  const resetChat = useChatStore((s) => s.reset);

  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [messageMatches, setMessageMatches] = useState<StoredMessage[]>([]);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setMessageMatches([]);
      return;
    }
    let cancelled = false;
    const handle = setTimeout(async () => {
      const rows = await searchMessages(trimmed, 50);
      if (!cancelled) setMessageMatches(rows);
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [searchQuery]);

  useEffect(() => {
    if (!accessToken || !userId) return;
    let alive = true;

    conversationsApi
      .list(accessToken)
      .then(async (list) => {
        if (!alive) return;
        setConversations(list);

        const peerIds = new Set<string>();
        for (const c of list) {
          for (const memberId of c.member_user_ids) {
            if (memberId !== userId && !userProfiles[memberId]) peerIds.add(memberId);
          }
        }
        await Promise.all(
          [...peerIds].map(async (peerId) => {
            try {
              const user = await usersApi.getById(accessToken, peerId);
              if (alive) setUserProfile(user);
            } catch {
              /* best effort */
            }
          }),
        );
      })
      .catch((err) => console.warn("Failed to load conversations", err));

    return () => {
      alive = false;
    };
  }, [accessToken, userId, setConversations, setUserProfile, userProfiles]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  async function handleLogout() {
    if (accessToken) {
      try {
        await authApi.logout(accessToken);
      } catch {
        /* ignore */
      }
    }
    clearAuth();
    clearStoredDeviceId();
    clearRecoveryKey();
    resetChat();
    await clearChatDb();
    router.replace("/login");
  }

  function openDialog(kind: Exclude<DialogKind, null>) {
    setMenuOpen(false);
    setDialog(kind);
  }

  if (!userId) return null;

  const me = userProfiles[userId];

  return (
    <>
      <aside className="flex h-full w-full shrink-0 flex-col border-r border-line-subtle bg-sidebar md:w-[340px]">
        <header className="flex items-center gap-1 border-b border-line-subtle px-5 pt-3 pb-3">
          <Wordmark size="md" className="flex-1" />

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title="新增"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-hover hover:text-accent"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-11 z-30 w-44 overflow-hidden rounded-card border border-line bg-bubble-peer shadow-hush-md">
                <MenuItem
                  icon={
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="8.5" cy="7" r="4" />
                      <line x1="20" y1="8" x2="20" y2="14" />
                      <line x1="23" y1="11" x2="17" y2="11" />
                    </svg>
                  }
                  label="新增好友"
                  onClick={() => openDialog("addContact")}
                />
                <MenuItem
                  icon={
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                    </svg>
                  }
                  label="新對話"
                  onClick={() => openDialog("newConversation")}
                />
                <MenuItem
                  icon={
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                  }
                  label="新群組"
                  onClick={() => openDialog("newGroup")}
                />
              </div>
            )}
          </div>

          <NotificationToggle />
        </header>

        <div className="relative px-5 py-3">
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜尋訊息或對象…"
            className="border-transparent bg-input pr-9"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              title="清除"
              className="absolute right-7 top-1/2 -translate-y-1/2 p-1 text-ink-subtle hover:text-ink"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-4">
          {searchQuery.trim() ? (
            <SearchResults
              query={searchQuery}
              conversations={conversations}
              messageMatches={messageMatches}
              currentUserId={userId}
              userProfiles={userProfiles}
              onResultClick={() => setSearchQuery("")}
            />
          ) : (
            <ConversationList
              conversations={conversations}
              currentUserId={userId}
              userProfiles={userProfiles}
              activeId={activeId}
            />
          )}
        </div>

        {me && (
          <footer className="flex items-center gap-3 border-t border-line-subtle px-4 py-3">
            <Avatar id={me.id} name={me.display_name} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-semibold text-ink">
                {me.display_name}
              </p>
              <p className="truncate text-[11.5px] text-ink-subtle">{me.email}</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              title="登出"
              className="shrink-0"
            >
              登出
            </Button>
          </footer>
        )}
      </aside>

      <AddContactDialog
        open={dialog === "addContact"}
        onClose={() => setDialog(null)}
      />
      <NewConversationDialog
        open={dialog === "newConversation"}
        onClose={() => setDialog(null)}
      />
      <NewGroupDialog
        open={dialog === "newGroup"}
        onClose={() => setDialog(null)}
      />
    </>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-ink transition-colors hover:bg-hover"
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent-soft text-accent">
        {icon}
      </span>
      <span>{label}</span>
    </button>
  );
}
