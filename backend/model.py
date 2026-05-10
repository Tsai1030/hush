"""Unified Pydantic request/response models. All API schemas centralized here."""

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from utils.crypto import B64Bytes


# ---- Health ----------------------------------------------------------------


class HealthResponse(BaseModel):
    status: str


class RootResponse(BaseModel):
    name: str
    version: str


# ---- Auth ------------------------------------------------------------------


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=1, max_length=64)
    device_name: str = Field(min_length=1, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    device_id: uuid.UUID | None = None
    device_name: str = Field(default="Web", max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "Bearer"
    expires_in: int
    device_id: uuid.UUID
    user_id: uuid.UUID
    recovery_setup_complete: bool


# ---- Users -----------------------------------------------------------------


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    display_name: str
    avatar_url: str | None
    recovery_setup_complete: bool
    created_at: datetime


class UserUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=64)
    avatar_url: str | None = Field(default=None, max_length=512)


# ---- Devices ---------------------------------------------------------------


class DeviceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    device_name: str
    last_seen_at: datetime
    created_at: datetime
    has_mls_credential: bool = False


class DeviceMlsRegisterRequest(BaseModel):
    """MLS identity registration (called once per device after register/login)."""

    mls_credential: B64Bytes
    mls_signature_key_pub: B64Bytes


class KeyPackageUploadRequest(BaseModel):
    packages: list[B64Bytes] = Field(min_length=1, max_length=100)


class KeyPackageUploadResponse(BaseModel):
    accepted: int
    unused_total: int


class KeyPackageClaimResponse(BaseModel):
    key_package: B64Bytes


# ---- Recovery --------------------------------------------------------------


class RecoverySetupRequest(BaseModel):
    kdf_salt: B64Bytes
    kdf_params: dict
    verifier: B64Bytes


class RecoveryPayloadResponse(BaseModel):
    kdf_salt: B64Bytes
    kdf_params: dict
    verifier: B64Bytes
    encrypted_blob: B64Bytes | None
    version: int


class RecoveryBlobUpdateRequest(BaseModel):
    encrypted_blob: B64Bytes


# ---- User search -----------------------------------------------------------


class UserSearchResponse(BaseModel):
    found: bool
    user: "UserResponse | None" = None


# ---- Conversations ---------------------------------------------------------


class CreateDirectConversationRequest(BaseModel):
    peer_user_id: uuid.UUID


class ConversationView(BaseModel):
    id: uuid.UUID
    type: str
    title: str | None
    avatar_url: str | None
    member_user_ids: list[uuid.UUID]
    last_message_seq: int | None
    created_at: datetime
    updated_at: datetime


class ConversationDeviceView(BaseModel):
    device_id: uuid.UUID
    user_id: uuid.UUID
    device_name: str
    public_key: B64Bytes


# ---- Messages --------------------------------------------------------------


class ReactionView(BaseModel):
    user_id: uuid.UUID
    emoji: str


class MessageView(BaseModel):
    id: uuid.UUID
    seq: int
    conversation_id: uuid.UUID
    sender_user_id: uuid.UUID
    sender_device_id: uuid.UUID | None
    content_type: str
    ciphertext: B64Bytes
    reply_to_message_id: uuid.UUID | None = None
    reactions: list[ReactionView] = Field(default_factory=list)
    created_at: datetime
    server_received_at: datetime


# ---- Groups ----------------------------------------------------------------


class CreateGroupRequest(BaseModel):
    title: str = Field(min_length=1, max_length=128)
    member_user_ids: list[uuid.UUID] = Field(min_length=1, max_length=128)


class AddMembersRequest(BaseModel):
    user_ids: list[uuid.UUID] = Field(min_length=1, max_length=64)


class UpdateGroupRequest(BaseModel):
    title: str = Field(min_length=1, max_length=128)


# ---- Media -----------------------------------------------------------------


class CreateUploadRequest(BaseModel):
    mime: str = Field(min_length=1, max_length=127)
    encrypted_size: int = Field(gt=0)
    conversation_id: uuid.UUID


class UploadTicketResponse(BaseModel):
    object_id: uuid.UUID
    storage_key: str
    upload_url: str
    expires_at: datetime


class FinalizeUploadRequest(BaseModel):
    object_id: uuid.UUID


class DownloadTicketResponse(BaseModel):
    object_id: uuid.UUID
    download_url: str
    mime: str
    encrypted_size: int
    expires_at: datetime


# ---- Calls -----------------------------------------------------------------


class CallTokenResponse(BaseModel):
    url: str
    token: str
    room_name: str
    identity: str


class CallInviteRequest(BaseModel):
    conversation_id: uuid.UUID
    mode: str = Field(pattern="^(voice|video)$")
    room_name: str


# ---- Contacts --------------------------------------------------------------


class AddContactRequest(BaseModel):
    email: EmailStr | None = None
    user_id: uuid.UUID | None = None
    alias: str | None = Field(default=None, max_length=64)


class ContactView(BaseModel):
    user: "UserResponse"
    alias: str | None
    added_at: datetime


# ---- Web Push --------------------------------------------------------------


class PushPublicKeyResponse(BaseModel):
    public_key: str


class PushSubscribeRequest(BaseModel):
    endpoint: str
    p256dh: str
    auth: str
