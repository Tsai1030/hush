"use client";

import { useCallStore } from "@/stores/call-store";
import { useChatStore } from "@/stores/chat-store";
import { Button } from "@/components/ui/button";

export function IncomingCallModal() {
  const incoming = useCallStore((s) => s.incoming);
  const profiles = useChatStore((s) => s.userProfiles);
  const startOutgoing = useCallStore((s) => s.startOutgoing);
  const clearIncoming = useCallStore((s) => s.clearIncoming);

  if (!incoming) return null;

  const callerName =
    profiles[incoming.caller_user_id]?.display_name ?? incoming.caller_user_id.slice(0, 8);

  function accept() {
    if (!incoming) return;
    startOutgoing({
      conversation_id: incoming.conversation_id,
      mode: incoming.mode,
      room_name: incoming.room_name,
      is_initiator: false,
      media_key: incoming.media_key,
    });
    clearIncoming();
  }

  function reject() {
    clearIncoming();
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-overlay px-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-card border border-line bg-bubble-peer p-6 shadow-hush-lg">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">來電</p>
        <h2 className="mt-1 font-serif text-2xl italic text-ink">{callerName}</h2>
        <p className="text-sm text-ink-muted">
          {incoming.mode === "video" ? "視訊通話" : "語音通話"}
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={reject}>
            拒絕
          </Button>
          <Button type="button" onClick={accept}>
            接聽
          </Button>
        </div>
      </div>
    </div>
  );
}
