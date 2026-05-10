import { base64ToBytes } from "@/lib/crypto/encoding";
import { decodeText } from "@/lib/crypto/messages";
import type { UserResponse } from "@/types/api";

export type SystemEvent =
  | {
      event: "group_created";
      actor_user_id: string;
      title: string;
      member_user_ids: string[];
    }
  | {
      event: "members_added";
      actor_user_id: string;
      added_user_ids: string[];
    }
  | {
      event: "member_removed";
      actor_user_id: string;
      target_user_id: string;
      self_left: boolean;
    }
  | { event: "group_renamed"; actor_user_id: string; title: string };

export function parseSystemPayload(ciphertextB64: string): SystemEvent {
  const json = decodeText(base64ToBytes(ciphertextB64));
  return JSON.parse(json) as SystemEvent;
}

export function describeSystemEvent(
  event: SystemEvent,
  profiles: Record<string, UserResponse>,
  currentUserId: string,
  trustedActorId: string,
): string {
  const name = (id: string): string => {
    if (id === currentUserId) return "你";
    return profiles[id]?.display_name ?? id.slice(0, 8);
  };

  switch (event.event) {
    case "group_created":
      return `${name(trustedActorId)} 建立了群組「${event.title}」`;
    case "members_added": {
      const added = event.added_user_ids.map(name).join("、");
      return `${name(trustedActorId)} 邀請了 ${added}`;
    }
    case "member_removed":
      if (event.self_left) return `${name(event.target_user_id)} 離開了群組`;
      return `${name(trustedActorId)} 移除了 ${name(event.target_user_id)}`;
    case "group_renamed":
      return `${name(trustedActorId)} 將群組改名為「${event.title}」`;
  }
}
