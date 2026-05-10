"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { authApi } from "@/lib/api/auth";
import { devicesApi } from "@/lib/api/devices";
import { usersApi } from "@/lib/api/users";
import { uploadBackup } from "@/lib/chat/backup";
import {
  handleAck,
  handleCallCancel,
  handleCallInvite,
  handleIncomingMessage,
  handleReaction,
  handleRead,
  handleTyping,
} from "@/lib/chat/handlers";
import { exportAllForBackup } from "@/lib/chat/persistence";
import { bytesToBase64 } from "@/lib/crypto/encoding";
import { loadOrCreateIdentity } from "@/lib/crypto/identity";
import { ensurePushSubscription } from "@/lib/push/subscribe";
import { getChatWebSocket } from "@/lib/ws/instance";
import { useAuthStore } from "@/stores/auth-store";
import { useChatStore } from "@/stores/chat-store";

const BACKUP_INTERVAL_MS = 5 * 60 * 1000;
const BACKUP_INITIAL_DELAY_MS = 30_000;

/**
 * Hydration + redirect guard. Returns true once the Zustand persist layer has
 * finished rehydrating from localStorage so callers can avoid SSR / first-paint
 * flashes. Redirects unauthenticated users to /login and users who haven't
 * finished recovery setup to /recovery.
 */
export function useAuthGuard(): { hydrated: boolean } {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);
  const recoverySetupComplete = useAuthStore((s) => s.recoverySetupComplete);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (!accessToken) router.replace("/login");
    else if (!recoverySetupComplete) router.replace("/recovery");
  }, [hydrated, accessToken, recoverySetupComplete, router]);

  return { hydrated };
}

/**
 * One-shot bootstrap of an authenticated chat session: load identity, upload
 * device public key, fetch self profile, open the WebSocket and route incoming
 * frames, detect "fresh device with backup" case, re-assert Web Push.
 */
export function useChatBootstrap(opts: {
  hydrated: boolean;
}): { bootstrapped: boolean; showRestore: boolean; dismissRestore: () => void } {
  const accessToken = useAuthStore((s) => s.accessToken);
  const userId = useAuthStore((s) => s.userId);
  const recoverySetupComplete = useAuthStore((s) => s.recoverySetupComplete);

  const [bootstrapped, setBootstrapped] = useState(false);
  const [showRestore, setShowRestore] = useState(false);
  const [restoreDismissed, setRestoreDismissed] = useState(false);

  useEffect(() => {
    if (!opts.hydrated || !accessToken || !userId || !recoverySetupComplete) return;

    let alive = true;
    let unsubscribe: (() => void) | null = null;

    async function bootstrap() {
      const identity = await loadOrCreateIdentity();
      if (!alive) return;

      try {
        await devicesApi.registerMlsCredential(accessToken!, {
          mls_credential: bytesToBase64(identity.publicKey),
          mls_signature_key_pub: bytesToBase64(identity.publicKey),
        });
      } catch (err) {
        console.warn("Failed to upload device public key", err);
      }

      try {
        const me = await usersApi.me(accessToken!);
        useChatStore.getState().setUserProfile(me);
        useAuthStore.getState().setUser(me);
      } catch (err) {
        console.warn("Failed to fetch self profile", err);
      }

      const ws = getChatWebSocket();
      unsubscribe = ws.on(async (msg) => {
        if (!alive) return;
        switch (msg.type) {
          case "message":
            await handleIncomingMessage(msg);
            break;
          case "ack":
            handleAck(msg);
            break;
          case "read":
            handleRead(msg);
            break;
          case "typing":
            handleTyping(msg);
            break;
          case "call_invite":
            handleCallInvite(msg);
            break;
          case "call_cancel":
            handleCallCancel(msg);
            break;
          case "reaction":
            handleReaction(msg);
            break;
          case "error":
            console.warn("WS error:", msg.code, msg.detail);
            break;
        }
      });
      ws.connect();
      useChatStore.getState().setWsConnected(true);

      try {
        const cached = await exportAllForBackup();
        if (cached.length === 0) {
          const payload = await authApi.fetchRecovery(accessToken!);
          if (payload.encrypted_blob && alive) setShowRestore(true);
        }
      } catch (err) {
        console.warn("Restore check failed", err);
      }

      void ensurePushSubscription(accessToken!);

      if (alive) setBootstrapped(true);
    }

    bootstrap().catch((err) => console.error("Chat bootstrap failed", err));

    return () => {
      alive = false;
      unsubscribe?.();
      getChatWebSocket().close();
      useChatStore.getState().setWsConnected(false);
    };
  }, [opts.hydrated, accessToken, userId, recoverySetupComplete]);

  return {
    bootstrapped,
    showRestore: showRestore && !restoreDismissed,
    dismissRestore: () => setRestoreDismissed(true),
  };
}

/**
 * Periodic encrypted backup uploader. Runs once 30 s after the chat boots, then
 * every 5 minutes.
 */
export function useBackupScheduler(accessToken: string | null, bootstrapped: boolean): void {
  useEffect(() => {
    if (!bootstrapped || !accessToken) return;

    const tick = () => {
      uploadBackup(accessToken).catch((err) => {
        console.warn("Backup upload failed", err);
      });
    };

    const initial = setTimeout(tick, BACKUP_INITIAL_DELAY_MS);
    const interval = setInterval(tick, BACKUP_INTERVAL_MS);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [bootstrapped, accessToken]);
}
