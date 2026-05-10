"use client";

import { useEffect, useState } from "react";

import {
  ensurePushSubscription,
  requestNotificationPermission,
  unsubscribePush,
} from "@/lib/push/subscribe";
import { useAuthStore } from "@/stores/auth-store";

type State = "unsupported" | "default" | "granted" | "denied";

export function NotificationToggle() {
  const accessToken = useAuthStore((s) => s.accessToken);
  const [state, setState] = useState<State>("unsupported");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      setState("unsupported");
      return;
    }
    setState(Notification.permission as State);
  }, []);

  if (state === "unsupported") return null;

  async function handleClick() {
    if (!accessToken || busy) return;
    setBusy(true);
    try {
      if (state === "denied") return;
      if (state === "default") {
        const result = await requestNotificationPermission();
        setState(result as State);
        if (result === "granted") {
          await ensurePushSubscription(accessToken);
        }
      } else if (state === "granted") {
        await unsubscribePush(accessToken);
        // We don't actually revoke browser permission, but the sub is removed.
        // Show as "default" so user can re-enable.
        setState("default");
      }
    } finally {
      setBusy(false);
    }
  }

  const title =
    state === "granted"
      ? "通知已啟用（點擊關閉）"
      : state === "denied"
        ? "通知已被瀏覽器封鎖"
        : "啟用通知";

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      title={title}
      disabled={state === "denied" || busy}
      className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-hover hover:text-accent disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {state === "granted" ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none" className="text-accent">
          <path d="M12 22a2.5 2.5 0 0 0 2.5-2.5h-5A2.5 2.5 0 0 0 12 22zm6.5-6V11a6.5 6.5 0 0 0-5.5-6.42V4a1 1 0 1 0-2 0v.58A6.5 6.5 0 0 0 5.5 11v5l-2 2v1h17v-1z" />
        </svg>
      ) : state === "denied" ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18.63 13A17.89 17.89 0 0 1 18 8" />
          <path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14" />
          <path d="M18 8a6 6 0 0 0-9.33-5" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          <line x1="1" y1="1" x2="23" y2="23" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      )}
    </button>
  );
}
