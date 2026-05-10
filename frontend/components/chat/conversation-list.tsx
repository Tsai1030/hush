"use client";

import Link from "next/link";

import { cn } from "@/lib/utils/cn";
import type { ConversationView } from "@/lib/api/conversations";
import type { UserResponse } from "@/types/api";

import { Avatar } from "@/components/brand/avatar";

interface ConversationListProps {
  conversations: ConversationView[];
  currentUserId: string;
  userProfiles: Record<string, UserResponse>;
  activeId?: string;
}

export function ConversationList({
  conversations,
  currentUserId,
  userProfiles,
  activeId,
}: ConversationListProps) {
  if (conversations.length === 0) {
    return (
      <div className="rounded-card border border-dashed border-line px-6 py-10 text-center text-sm text-ink-muted">
        還沒有任何對話。從上方「新對話」或「新群組」開始。
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-0.5">
      {conversations.map((conv) => {
        const peer = derivePeer(conv, currentUserId, userProfiles);
        const isGroup = conv.type === "group";
        const subtitle = isGroup
          ? `群組 · ${conv.member_user_ids.length} 位成員`
          : conv.last_message_seq
            ? "最近訊息"
            : "尚無訊息";

        return (
          <li key={conv.id}>
            <Link
              href={`/conversations/${conv.id}`}
              className={cn(
                "flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors",
                "hover:bg-hover",
                activeId === conv.id && "bg-active",
              )}
            >
              <Avatar id={peer.colorId} name={peer.name} size="md" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14.5px] font-semibold tracking-tight text-ink">
                  {peer.name}
                </p>
                <p className="truncate text-[13px] text-ink-muted">{subtitle}</p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function derivePeer(
  conv: ConversationView,
  currentUserId: string,
  profiles: Record<string, UserResponse>,
): { name: string; colorId: string } {
  if (conv.type === "direct") {
    const peerId = conv.member_user_ids.find((id) => id !== currentUserId);
    if (peerId) {
      const profile = profiles[peerId];
      return {
        name: profile?.display_name ?? peerId.slice(0, 8),
        colorId: peerId,
      };
    }
  }
  return {
    name: conv.title ?? `對話 ${conv.id.slice(0, 8)}`,
    colorId: conv.id,
  };
}
