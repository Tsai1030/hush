import type { Uuid } from "@/types/api";

import { request } from "./client";

export interface UploadTicket {
  object_id: Uuid;
  storage_key: string;
  upload_url: string;
  expires_at: string;
}

export interface DownloadTicket {
  object_id: Uuid;
  download_url: string;
  mime: string;
  encrypted_size: number;
  expires_at: string;
}

export const mediaApi = {
  requestUpload(
    token: string,
    body: { mime: string; encrypted_size: number; conversation_id: Uuid },
  ): Promise<UploadTicket> {
    return request<UploadTicket>("/media/upload-url", {
      method: "POST",
      body,
      token,
    });
  },

  finalize(token: string, objectId: Uuid): Promise<void> {
    return request<void>("/media/finalize", {
      method: "POST",
      body: { object_id: objectId },
      token,
    });
  },

  requestDownload(token: string, objectId: Uuid): Promise<DownloadTicket> {
    return request<DownloadTicket>(`/media/${objectId}/download-url`, { token });
  },
};

export async function uploadCiphertext(
  uploadUrl: string,
  mime: string,
  ciphertext: Uint8Array<ArrayBuffer>,
): Promise<void> {
  const buffer = ciphertext.buffer.slice(
    ciphertext.byteOffset,
    ciphertext.byteOffset + ciphertext.byteLength,
  ) as ArrayBuffer;
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": mime },
    body: new Blob([buffer], { type: mime }),
  });
  if (!response.ok) {
    throw new Error(`Upload failed: ${response.status}`);
  }
}

export async function downloadCiphertext(
  downloadUrl: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(downloadUrl);
  if (!response.ok) {
    throw new Error(`Download failed: ${response.status}`);
  }
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}
