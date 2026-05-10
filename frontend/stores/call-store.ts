import { create } from "zustand";

export interface ActiveCall {
  conversation_id: string;
  mode: "voice" | "video";
  room_name: string;
  is_initiator: boolean;
  /** 32-byte symmetric key for LiveKit Insertable Streams E2EE. */
  media_key: Uint8Array | null;
  /** Filled in once we successfully request a token from /calls/{id}/token */
  livekit_url?: string;
  livekit_token?: string;
}

export interface IncomingCall {
  conversation_id: string;
  caller_user_id: string;
  caller_device_id: string;
  mode: "voice" | "video";
  room_name: string;
  media_key: Uint8Array | null;
}

interface CallState {
  active: ActiveCall | null;
  incoming: IncomingCall | null;

  startOutgoing: (call: ActiveCall) => void;
  setActiveToken: (livekit_url: string, livekit_token: string) => void;
  receiveInvite: (invite: IncomingCall) => void;
  clearIncoming: () => void;
  endCall: () => void;
}

export const useCallStore = create<CallState>((set) => ({
  active: null,
  incoming: null,

  startOutgoing: (call) => set({ active: call, incoming: null }),

  setActiveToken: (livekit_url, livekit_token) =>
    set((state) =>
      state.active ? { active: { ...state.active, livekit_url, livekit_token } } : state,
    ),

  receiveInvite: (invite) => set({ incoming: invite }),
  clearIncoming: () => set({ incoming: null }),

  endCall: () => set({ active: null }),
}));
