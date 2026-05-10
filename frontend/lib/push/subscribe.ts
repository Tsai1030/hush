import { pushApi } from "@/lib/api/push";

const VAPID_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Try to subscribe this device to Web Push. Safe to call repeatedly —
 * if a subscription already exists locally, it just re-asserts it on the
 * server (so changing devices/endpoints stay correct).
 *
 * Silently no-ops when:
 *   - Browser doesn't support Notifications / Push / Service Worker
 *   - Permission is denied (we never auto-prompt; caller must request first)
 *   - VAPID public key isn't configured
 */
export async function ensurePushSubscription(accessToken: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
  if (!VAPID_PUBLIC_KEY) return false;
  if (Notification.permission !== "granted") return false;

  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      const buf = sub.getKey("p256dh");
      const authBuf = sub.getKey("auth");
      await pushApi.subscribe(accessToken, {
        endpoint: sub.endpoint,
        p256dh: arrayBufferToBase64Url(buf),
        auth: arrayBufferToBase64Url(authBuf),
      });
    } else {
      await pushApi.subscribe(accessToken, {
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      });
    }
    return true;
  } catch (err) {
    console.warn("ensurePushSubscription failed", err);
    return false;
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === "undefined" || !("Notification" in window)) return "denied";
  if (Notification.permission !== "default") return Notification.permission;
  return Notification.requestPermission();
}

export async function unsubscribePush(accessToken: string): Promise<void> {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
  } catch (err) {
    console.warn("unsubscribePush failed", err);
  }
  try {
    await pushApi.unsubscribe(accessToken);
  } catch {
    /* ignore */
  }
}
