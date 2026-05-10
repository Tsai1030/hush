"use client";

import { usePathname } from "next/navigation";

import { useAuthGuard, useBackupScheduler, useChatBootstrap } from "@/lib/chat/hooks";
import { useAuthStore } from "@/stores/auth-store";
import { CallOverlay } from "@/components/chat/call-overlay";
import { IncomingCallModal } from "@/components/chat/incoming-call-modal";
import { RestorePrompt } from "@/components/chat/restore-prompt";
import { Sidebar } from "@/components/chat/sidebar";

export default function ChatLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const onConversation = pathname?.startsWith("/conversations/") ?? false;
  const accessToken = useAuthStore((s) => s.accessToken);
  const recoverySetupComplete = useAuthStore((s) => s.recoverySetupComplete);

  const { hydrated } = useAuthGuard();
  const { bootstrapped, showRestore, dismissRestore } = useChatBootstrap({ hydrated });
  useBackupScheduler(accessToken, bootstrapped);

  if (!hydrated || !accessToken || !recoverySetupComplete) return null;

  if (!bootstrapped) {
    return (
      <main className="flex min-h-screen items-center justify-center text-sm text-ink-subtle">
        準備你的加密金鑰中…
      </main>
    );
  }

  return (
    <>
      <div className="flex h-screen overflow-hidden">
        <div
          className={
            onConversation
              ? "hidden md:flex md:w-[340px] md:shrink-0"
              : "flex w-full md:w-[340px] md:shrink-0"
          }
        >
          <Sidebar />
        </div>
        <div
          className={
            onConversation
              ? "flex min-w-0 flex-1 flex-col"
              : "hidden flex-1 md:flex md:min-w-0 md:flex-col"
          }
        >
          {children}
        </div>
      </div>
      <IncomingCallModal />
      <CallOverlay />
      {showRestore && <RestorePrompt onClose={dismissRestore} />}
    </>
  );
}
