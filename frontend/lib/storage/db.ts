import Dexie, { type EntityTable } from "dexie";

export interface StoredMessage {
  id: string;
  seq: number;
  conversation_id: string;
  sender_user_id: string;
  sender_device_id: string | null;
  content_type: string;
  plaintext: string;
  created_at: string;
}

export interface StoredConversation {
  id: string;
  type: "direct" | "group";
  title: string | null;
  avatar_url: string | null;
  last_read_message_id: string | null;
  updated_at: string;
}

export interface StoredMlsState {
  conversation_id: string;
  serialized_state: ArrayBuffer;
  epoch: number;
  updated_at: string;
}

export interface StoredKeyMaterial {
  id: string;
  blob: ArrayBuffer;
  created_at: string;
}

export interface PinnedDevice {
  device_id: string;
  user_id: string;
  public_key: string;
  first_seen: string;
  rotated_at: string | null;
}

class ChatDatabase extends Dexie {
  messages!: EntityTable<StoredMessage, "id">;
  conversations!: EntityTable<StoredConversation, "id">;
  mlsState!: EntityTable<StoredMlsState, "conversation_id">;
  keyMaterial!: EntityTable<StoredKeyMaterial, "id">;
  pinnedDevices!: EntityTable<PinnedDevice, "device_id">;

  constructor() {
    super("chat");
    this.version(1).stores({
      messages: "id, conversation_id, [conversation_id+created_at]",
      conversations: "id, updated_at",
      mlsState: "conversation_id",
      keyMaterial: "id",
    });
    this.version(2).stores({
      messages: "id, conversation_id, [conversation_id+seq]",
      conversations: "id, updated_at",
      mlsState: "conversation_id",
      keyMaterial: "id",
    });
    this.version(3).stores({
      messages: "id, conversation_id, [conversation_id+seq]",
      conversations: "id, updated_at",
      mlsState: "conversation_id",
      keyMaterial: "id",
      pinnedDevices: "device_id, user_id",
    });
  }
}

let _instance: ChatDatabase | null = null;

export function chatDb(): ChatDatabase {
  if (typeof window === "undefined") {
    throw new Error("chatDb() must be called in the browser");
  }
  if (!_instance) {
    _instance = new ChatDatabase();
  }
  return _instance;
}

export async function clearChatDb(): Promise<void> {
  if (typeof window === "undefined") return;
  if (_instance) {
    await _instance.delete();
    _instance = null;
  } else {
    await Dexie.delete("chat");
  }
}
