"""Type-safe WebSocket message envelope definitions.

The wire format is JSON with a `type` discriminator. Inbound is parsed via the
discriminated union; outbound models are serialized via `model_dump_json()`.
"""

import uuid
from datetime import datetime
from typing import Annotated, Literal, Union

from pydantic import BaseModel, Field, TypeAdapter

from utils.crypto import B64Bytes


# ---- Inbound (client → server) --------------------------------------------


class WsInPing(BaseModel):
    type: Literal["ping"]


class WsInEnvelope(BaseModel):
    recipient_device_id: uuid.UUID
    ciphertext: B64Bytes


class WsInSend(BaseModel):
    type: Literal["send"]
    client_msg_id: str = Field(min_length=1, max_length=64)
    conversation_id: uuid.UUID
    content_type: str = Field(min_length=1, max_length=32)
    envelopes: list[WsInEnvelope] = Field(min_length=1, max_length=64)
    reply_to_message_id: uuid.UUID | None = None
    created_at: datetime


class WsInRead(BaseModel):
    type: Literal["read"]
    conversation_id: uuid.UUID
    message_id: uuid.UUID


class WsInTyping(BaseModel):
    type: Literal["typing"]
    conversation_id: uuid.UUID
    is_typing: bool


class WsInCallInvite(BaseModel):
    type: Literal["call_invite"]
    conversation_id: uuid.UUID
    mode: Literal["voice", "video"]
    room_name: str
    # Per-recipient X25519-encrypted media key envelopes for LiveKit E2EE.
    # Optional — if missing, the call still proceeds without media-layer E2EE.
    envelopes: list[WsInEnvelope] = Field(default_factory=list)


class WsInCallCancel(BaseModel):
    type: Literal["call_cancel"]
    conversation_id: uuid.UUID


WsInbound = Annotated[
    Union[WsInPing, WsInSend, WsInRead, WsInTyping, WsInCallInvite, WsInCallCancel],
    Field(discriminator="type"),
]

WsInboundAdapter: TypeAdapter[WsInbound] = TypeAdapter(WsInbound)


# ---- Outbound (server → client) -------------------------------------------


class WsOutPong(BaseModel):
    type: Literal["pong"] = "pong"


class WsOutAck(BaseModel):
    type: Literal["ack"] = "ack"
    client_msg_id: str
    server_msg_id: uuid.UUID
    conversation_id: uuid.UUID
    seq: int
    server_received_at: datetime


class WsOutMessage(BaseModel):
    type: Literal["message"] = "message"
    id: uuid.UUID
    seq: int
    conversation_id: uuid.UUID
    sender_user_id: uuid.UUID
    sender_device_id: uuid.UUID
    content_type: str
    ciphertext: B64Bytes
    reply_to_message_id: uuid.UUID | None = None
    created_at: datetime
    server_received_at: datetime


class WsOutRead(BaseModel):
    type: Literal["read"] = "read"
    conversation_id: uuid.UUID
    message_id: uuid.UUID
    by_user_id: uuid.UUID


class WsOutTyping(BaseModel):
    type: Literal["typing"] = "typing"
    conversation_id: uuid.UUID
    user_id: uuid.UUID
    is_typing: bool


class WsOutCallInvite(BaseModel):
    type: Literal["call_invite"] = "call_invite"
    conversation_id: uuid.UUID
    caller_user_id: uuid.UUID
    caller_device_id: uuid.UUID
    mode: Literal["voice", "video"]
    room_name: str
    # Recipient's own envelope; null if caller didn't send E2EE keys.
    encrypted_key: B64Bytes | None = None


class WsOutCallCancel(BaseModel):
    type: Literal["call_cancel"] = "call_cancel"
    conversation_id: uuid.UUID
    caller_user_id: uuid.UUID


class WsOutReaction(BaseModel):
    type: Literal["reaction"] = "reaction"
    conversation_id: uuid.UUID
    message_id: uuid.UUID
    user_id: uuid.UUID
    emoji: str
    action: Literal["added", "removed"]


class WsOutError(BaseModel):
    type: Literal["error"] = "error"
    code: str
    detail: str


WsOutbound = Union[
    WsOutPong,
    WsOutAck,
    WsOutMessage,
    WsOutRead,
    WsOutTyping,
    WsOutCallInvite,
    WsOutCallCancel,
    WsOutReaction,
    WsOutError,
]
