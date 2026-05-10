import type { DeviceResponse } from "@/types/api";

import { request } from "./client";

export const devicesApi = {
  list(token: string): Promise<DeviceResponse[]> {
    return request<DeviceResponse[]>("/devices", { token });
  },

  delete(token: string, deviceId: string): Promise<void> {
    return request<void>(`/devices/${deviceId}`, { method: "DELETE", token });
  },

  registerMlsCredential(
    token: string,
    body: { mls_credential: string; mls_signature_key_pub: string },
  ): Promise<void> {
    return request<void>("/devices/me/mls-credential", { method: "POST", body, token });
  },

  uploadKeyPackages(
    token: string,
    packages: string[],
  ): Promise<{ accepted: number; unused_total: number }> {
    return request("/devices/me/key-packages", {
      method: "POST",
      body: { packages },
      token,
    });
  },

  claimKeyPackage(token: string, deviceId: string): Promise<{ key_package: string }> {
    return request(`/devices/${deviceId}/key-package`, { token });
  },
};
