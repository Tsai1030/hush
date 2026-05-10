import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

import type { TokenResponse, UserResponse } from "@/types/api";

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  userId: string | null;
  deviceId: string | null;
  user: UserResponse | null;
  recoverySetupComplete: boolean;

  setSession: (tokens: TokenResponse) => void;
  setUser: (user: UserResponse) => void;
  markRecoveryComplete: () => void;
  clear: () => void;
}

const STORAGE_KEY = "chat.auth";

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      userId: null,
      deviceId: null,
      user: null,
      recoverySetupComplete: false,

      setSession: (tokens) =>
        set({
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token,
          userId: tokens.user_id,
          deviceId: tokens.device_id,
          recoverySetupComplete: tokens.recovery_setup_complete,
        }),

      setUser: (user) =>
        set({ user, recoverySetupComplete: user.recovery_setup_complete }),

      markRecoveryComplete: () =>
        set((state) => ({
          recoverySetupComplete: true,
          user: state.user ? { ...state.user, recovery_setup_complete: true } : state.user,
        })),

      clear: () =>
        set({
          accessToken: null,
          refreshToken: null,
          userId: null,
          deviceId: null,
          user: null,
          recoverySetupComplete: false,
        }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() =>
        typeof window === "undefined" ? (undefined as unknown as Storage) : window.localStorage,
      ),
      partialize: (state) => ({
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        userId: state.userId,
        deviceId: state.deviceId,
        recoverySetupComplete: state.recoverySetupComplete,
      }),
    },
  ),
);
