import { chatDb, type StoredMessage } from "@/lib/storage/db";
import type { DecryptedMessage } from "@/stores/chat-store";

function isPersistable(msg: DecryptedMessage): boolean {
  return msg.delivered && !msg.id.startsWith("pending-");
}

function toRow(msg: DecryptedMessage): StoredMessage {
  return {
    id: msg.id,
    seq: msg.seq,
    conversation_id: msg.conversation_id,
    sender_user_id: msg.sender_user_id,
    sender_device_id: msg.sender_device_id,
    content_type: msg.content_type,
    plaintext: msg.plaintext,
    created_at: msg.created_at,
  };
}

function toMessage(row: StoredMessage): DecryptedMessage {
  return {
    id: row.id,
    seq: row.seq,
    conversation_id: row.conversation_id,
    sender_user_id: row.sender_user_id,
    sender_device_id: row.sender_device_id,
    content_type: row.content_type,
    plaintext: row.plaintext,
    created_at: row.created_at,
    delivered: true,
  };
}

export async function persistMessage(msg: DecryptedMessage): Promise<void> {
  if (typeof window === "undefined" || !isPersistable(msg)) return;
  try {
    await chatDb().messages.put(toRow(msg));
  } catch (err) {
    console.warn("persistMessage failed", err);
  }
}

export async function persistMessages(messages: DecryptedMessage[]): Promise<void> {
  if (typeof window === "undefined") return;
  const rows = messages.filter(isPersistable).map(toRow);
  if (rows.length === 0) return;
  try {
    await chatDb().messages.bulkPut(rows);
  } catch (err) {
    console.warn("persistMessages failed", err);
  }
}

export async function loadCachedMessages(
  conversationId: string,
  limit = 200,
): Promise<DecryptedMessage[]> {
  if (typeof window === "undefined") return [];
  try {
    const rows = await chatDb()
      .messages.where("[conversation_id+seq]")
      .between([conversationId, 0], [conversationId, Number.MAX_SAFE_INTEGER])
      .reverse()
      .limit(limit)
      .toArray();
    rows.reverse();
    return rows.map(toMessage);
  } catch (err) {
    console.warn("loadCachedMessages failed", err);
    return [];
  }
}

export async function exportAllForBackup(): Promise<StoredMessage[]> {
  if (typeof window === "undefined") return [];
  return chatDb().messages.toArray();
}

export async function searchMessages(
  query: string,
  limit = 50,
): Promise<StoredMessage[]> {
  if (typeof window === "undefined") return [];
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  try {
    const all = await chatDb().messages.toArray();
    const matches: StoredMessage[] = [];
    for (const m of all) {
      if (m.content_type !== "text") continue;
      if (m.plaintext.toLowerCase().includes(needle)) {
        matches.push(m);
      }
    }
    matches.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return matches.slice(0, limit);
  } catch (err) {
    console.warn("searchMessages failed", err);
    return [];
  }
}

export async function restoreFromBackup(rows: StoredMessage[]): Promise<void> {
  if (typeof window === "undefined") return;
  await chatDb().messages.bulkPut(rows);
}
