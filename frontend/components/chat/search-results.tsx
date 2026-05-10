"use client";

import Link from "next/link";

import type { ConversationView } from "@/lib/api/conversations";
import { cn } from "@/lib/utils/cn";
import type { StoredMessage } from "@/lib/storage/db";
import type { UserResponse } from "@/types/api";

import { Avatar } from "@/components/brand/avatar";

interface SearchResultsProps {
  query: string;
  conversations: ConversationView[];
  messageMatches: StoredMessage[];
  currentUserId: string;
  userProfiles: Record<string, UserResponse>;
  onResultClick: () => void;
}

export function SearchResults({
  query,
  conversations,
  messageMatches,
  currentUserId,
  userProfiles,
  onResultClick,
}: SearchResultsProps) {
  const lower = query.trim().toLowerCase();
  const conversationMatches = conversations.filter((c) => {
    const name = derivePeerName(c, currentUserId, userProfiles).toLowerCase();
    return name.includes(lower);
  });

  if (conversationMatches.length === 0 && messageMatches.length === 0) {
    return (
      <div className="rounded-card border border-dashed border-line px-6 py-10 text-center text-sm text-ink-muted">
        找不到符合「{query}」的對話或訊息。
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {conversationMatches.length > 0 && (
        <section>
          <SectionLabel count={conversationMatches.length}>對話</SectionLabel>
          <ul className="flex flex-col gap-0.5">
            {conversationMatches.map((c) => {
              const name = derivePeerName(c, currentUserId, userProfiles);
              const colorId =
                c.type === "direct"
                  ? c.member_user_ids.find((id) => id !== currentUserId) ?? c.id
                  : c.id;
              return (
                <li key={c.id}>
                  <Link
                    href={`/conversations/${c.id}`}
                    onClick={onResultClick}
                    className="flex items-center gap-3 rounded-2xl px-3 py-2 transition-colors hover:bg-hover"
                  >
                    <Avatar id={colorId} name={name} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14.5px] font-semibold text-ink">
                        {highlight(name, lower)}
                      </p>
                      <p className="truncate text-xs text-ink-subtle">
                        {c.type === "group" ? `群組 · ${c.member_user_ids.length} 位成員` : "1-on-1"}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {messageMatches.length > 0 && (
        <section>
          <SectionLabel count={messageMatches.length}>訊息</SectionLabel>
          <ul className="flex flex-col gap-0.5">
            {messageMatches.map((m) => {
              const conv = conversations.find((c) => c.id === m.conversation_id);
              const convName = conv
                ? derivePeerName(conv, currentUserId, userProfiles)
                : "對話";
              const senderProfile = userProfiles[m.sender_user_id];
              const senderName =
                m.sender_user_id === currentUserId
                  ? "你"
                  : senderProfile?.display_name ?? "成員";
              return (
                <li key={m.id}>
                  <Link
                    href={`/conversations/${m.conversation_id}`}
                    onClick={onResultClick}
                    className="flex items-start gap-3 rounded-2xl px-3 py-2 transition-colors hover:bg-hover"
                  >
                    <Avatar id={m.sender_user_id} name={senderName} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-[13px] font-semibold text-ink">
                          {convName}
                        </p>
                        <p className="shrink-0 text-[11px] tabular-nums text-ink-subtle">
                          {formatDate(m.created_at)}
                        </p>
                      </div>
                      <p className="line-clamp-2 text-[13px] leading-snug text-ink-muted">
                        <span className="text-ink">{senderName}: </span>
                        {highlight(m.plaintext, lower)}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function SectionLabel({
  count,
  children,
}: {
  count: number;
  children: React.ReactNode;
}) {
  return (
    <p className="mb-1 px-3 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-subtle">
      {children}
      <span className="ml-1 text-ink-tertiary opacity-70">{count}</span>
    </p>
  );
}

function highlight(text: string, lower: string): React.ReactNode {
  if (!lower) return text;
  const idx = text.toLowerCase().indexOf(lower);
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className={cn("rounded bg-accent-soft px-0.5 text-accent")}>
        {text.slice(idx, idx + lower.length)}
      </mark>
      {text.slice(idx + lower.length)}
    </>
  );
}

function derivePeerName(
  conv: ConversationView,
  currentUserId: string,
  profiles: Record<string, UserResponse>,
): string {
  if (conv.type === "direct") {
    const peerId = conv.member_user_ids.find((id) => id !== currentUserId);
    if (peerId) return profiles[peerId]?.display_name ?? peerId.slice(0, 8);
  }
  return conv.title ?? `對話 ${conv.id.slice(0, 8)}`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (d >= today) {
    return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString();
}
