/**
 * Stable, backwards-compatible aliases for the auto-generated OpenAPI schema.
 *
 * The actual shapes live in `api.generated.ts` and are regenerated from the
 * backend's Pydantic models via `pnpm gen-api`. Importing from here insulates
 * call sites from the somewhat verbose generated structure.
 *
 * If a name below disappears or its shape changes after regenerating, that's
 * a real backend↔frontend type drift to fix in code, not here.
 */
import type { components } from "./api.generated";

type S = components["schemas"];

export type Uuid = string;

export type UserResponse = S["UserResponse"];
export type TokenResponse = S["TokenResponse"];
export type DeviceResponse = S["DeviceResponse"];
export type RegisterRequest = S["RegisterRequest"];
export type LoginRequest = S["LoginRequest"];
export type RecoverySetupRequest = S["RecoverySetupRequest"];
export type RecoveryPayloadResponse = S["RecoveryPayloadResponse"];

// Conversation / messaging shapes used across the frontend
export type ConversationView = S["ConversationView"];
export type ConversationDeviceView = S["ConversationDeviceView"];
export type MessageView = S["MessageView"];
export type ReactionView = S["ReactionView"];
export type UserSearchResponse = S["UserSearchResponse"];
export type ContactView = S["ContactView"];
