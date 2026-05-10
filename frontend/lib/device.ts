const DEVICE_ID_KEY = "chat.deviceId";
const DEVICE_NAME_KEY = "chat.deviceName";

export function getStoredDeviceId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(DEVICE_ID_KEY);
}

export function setStoredDeviceId(id: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(DEVICE_ID_KEY, id);
}

export function clearStoredDeviceId(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(DEVICE_ID_KEY);
}

export function getStoredDeviceName(): string {
  if (typeof window === "undefined") return "Web";
  const stored = window.localStorage.getItem(DEVICE_NAME_KEY);
  if (stored) return stored;
  const detected = detectDeviceName();
  window.localStorage.setItem(DEVICE_NAME_KEY, detected);
  return detected;
}

function detectDeviceName(): string {
  const ua = navigator.userAgent;
  let browser = "Browser";
  if (/Edg\//.test(ua)) browser = "Edge";
  else if (/Chrome\//.test(ua)) browser = "Chrome";
  else if (/Firefox\//.test(ua)) browser = "Firefox";
  else if (/Safari\//.test(ua)) browser = "Safari";

  let os = "Unknown";
  if (/Windows/.test(ua)) os = "Windows";
  else if (/Mac OS X/.test(ua)) os = "macOS";
  else if (/Android/.test(ua)) os = "Android";
  else if (/iPhone|iPad/.test(ua)) os = "iOS";
  else if (/Linux/.test(ua)) os = "Linux";

  return `${browser} on ${os}`;
}
