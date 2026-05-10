/// <reference lib="webworker" />

import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: defaultCache,
});

serwist.addEventListeners();

// ─────────────── Web Push handlers ───────────────

interface HushPushPayload {
  conversation_id?: string | null;
}

// We intentionally hard-code the notification body here and ignore any text
// the server might send in the push payload. A compromised or buggy server
// must not be able to leak message metadata into the OS notification — that
// would defeat the E2EE story for offline notifications.
const NOTIFICATION_TITLE = "hush · 私語";
const NOTIFICATION_BODY = "您有新訊息";

self.addEventListener("push", (event: PushEvent) => {
  let data: HushPushPayload = {};
  if (event.data) {
    try {
      data = event.data.json() as HushPushPayload;
    } catch {
      data = {};
    }
  }
  event.waitUntil(
    self.registration.showNotification(NOTIFICATION_TITLE, {
      body: NOTIFICATION_BODY,
      icon: "/icons/logo-removebg-preview.png",
      badge: "/icons/logo-removebg-preview.png",
      tag: data.conversation_id ?? "hush-message",
      data: { conversation_id: data.conversation_id ?? null },
    } as NotificationOptions),
  );
});

self.addEventListener("notificationclick", (event: NotificationEvent) => {
  event.notification.close();
  const cid = (event.notification.data as { conversation_id?: string | null } | null)
    ?.conversation_id;
  const target = cid ? `/conversations/${cid}` : "/";
  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of clientList) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client && client.url !== target) {
            try {
              await (client as WindowClient).navigate(target);
            } catch {
              /* navigation may not be allowed for cross-origin frames */
            }
          }
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
