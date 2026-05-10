import asyncio
import logging
import uuid
from typing import Annotated

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect, status
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt_service import InvalidTokenError, decode_token
from src.conversations.conversation_service import (
    ConversationNotAccessibleError,
    list_member_user_ids,
    list_recipient_devices,
)
from src.db.models import Device, User
from src.db.session import SessionLocal
from src.messaging.message_service import (
    EnvelopeForRecipientNotFoundError,
    EnvelopeInput,
    InvalidEnvelopeRecipientError,
    broadcast_message,
    mark_read,
    store_message,
)
from src.messaging.ws_manager import registry
from src.security.token_denylist import is_revoked
from src.messaging.ws_protocol import (
    WsInCallCancel,
    WsInCallInvite,
    WsInPing,
    WsInRead,
    WsInSend,
    WsInTyping,
    WsInboundAdapter,
    WsOutAck,
    WsOutCallCancel,
    WsOutCallInvite,
    WsOutError,
    WsOutPong,
    WsOutRead,
    WsOutTyping,
)

logger = logging.getLogger(__name__)
router = APIRouter()

# Hard limits to prevent abuse: a single recipient envelope ciphertext is well under
# 64 KiB; a multi-device fanout for a 1k-member group with 4 KiB envelopes is ~4 MiB.
MAX_FRAME_BYTES = 8 * 1024 * 1024
# Close idle sockets if no frame (incl. ping) arrives within this window.
IDLE_TIMEOUT_SECONDS = 90


@router.websocket("/ws")
async def chat_ws(
    websocket: WebSocket,
    token: Annotated[str, Query(...)],
) -> None:
    try:
        claims = decode_token(token, expected_type="access")
    except InvalidTokenError:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    if await is_revoked(claims.jti):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    user_id = uuid.UUID(claims.sub)
    device_id = uuid.UUID(claims.device_id)

    async with SessionLocal() as db:
        user = await db.get(User, user_id)
        device = await db.get(Device, device_id)
        if user is None or device is None or device.user_id != user_id:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

    await websocket.accept()
    await registry.register(device_id, websocket)

    try:
        while True:
            try:
                raw = await asyncio.wait_for(websocket.receive_text(), timeout=IDLE_TIMEOUT_SECONDS)
            except asyncio.TimeoutError:
                await websocket.close(code=status.WS_1011_INTERNAL_ERROR)
                return

            if len(raw.encode("utf-8")) > MAX_FRAME_BYTES:
                await _send(websocket, WsOutError(code="frame_too_large", detail=f"Frame exceeds {MAX_FRAME_BYTES} bytes"))
                continue

            try:
                inbound = WsInboundAdapter.validate_json(raw)
            except ValidationError as exc:
                await _send(websocket, WsOutError(code="invalid_message", detail=exc.errors()[0]["msg"]))
                continue

            await _dispatch(websocket, user_id, device_id, inbound)

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.exception("WebSocket error: %s", exc)
    finally:
        await registry.unregister(device_id, websocket)


async def _dispatch(
    websocket: WebSocket,
    user_id: uuid.UUID,
    device_id: uuid.UUID,
    inbound,
) -> None:
    if isinstance(inbound, WsInPing):
        await _send(websocket, WsOutPong())
        return

    if isinstance(inbound, WsInSend):
        await _handle_send(websocket, user_id, device_id, inbound)
        return

    if isinstance(inbound, WsInRead):
        await _handle_read(user_id, inbound)
        return

    if isinstance(inbound, WsInTyping):
        await _handle_typing(user_id, device_id, inbound)
        return

    if isinstance(inbound, WsInCallInvite):
        await _handle_call_invite(user_id, device_id, inbound)
        return

    if isinstance(inbound, WsInCallCancel):
        await _handle_call_cancel(user_id, device_id, inbound)
        return


async def _handle_send(
    websocket: WebSocket, user_id: uuid.UUID, device_id: uuid.UUID, inbound: WsInSend
) -> None:
    async with SessionLocal() as db:
        try:
            message = await store_message(
                db,
                conversation_id=inbound.conversation_id,
                sender_user_id=user_id,
                sender_device_id=device_id,
                content_type=inbound.content_type,
                envelopes=[
                    EnvelopeInput(recipient_device_id=e.recipient_device_id, ciphertext=e.ciphertext)
                    for e in inbound.envelopes
                ],
                reply_to_message_id=inbound.reply_to_message_id,
                client_created_at=inbound.created_at,
            )
        except ConversationNotAccessibleError as exc:
            await _send(
                websocket, WsOutError(code="not_accessible", detail=str(exc))
            )
            return
        except InvalidEnvelopeRecipientError as exc:
            await _send(
                websocket, WsOutError(code="invalid_envelope", detail=str(exc))
            )
            return
        except EnvelopeForRecipientNotFoundError as exc:
            await _send(
                websocket, WsOutError(code="invalid_envelope", detail=str(exc))
            )
            return

        await _send(
            websocket,
            WsOutAck(
                client_msg_id=inbound.client_msg_id,
                server_msg_id=message.id,
                conversation_id=message.conversation_id,
                seq=message.seq,
                server_received_at=message.server_received_at,
            ),
        )

        await broadcast_message(db, message.id)


async def _handle_read(user_id: uuid.UUID, inbound: WsInRead) -> None:
    async with SessionLocal() as db:
        try:
            await mark_read(db, user_id, inbound.conversation_id, inbound.message_id)
        except ConversationNotAccessibleError:
            return

        member_ids = await list_member_user_ids(db, inbound.conversation_id)
        recipient_devices = await list_recipient_devices(db, inbound.conversation_id)

    payload = WsOutRead(
        conversation_id=inbound.conversation_id,
        message_id=inbound.message_id,
        by_user_id=user_id,
    )
    for device in recipient_devices:
        if device.user_id in member_ids and device.user_id != user_id:
            await registry.send_to_device(device.device_id, payload)


async def _handle_typing(
    user_id: uuid.UUID, sender_device_id: uuid.UUID, inbound: WsInTyping
) -> None:
    async with SessionLocal() as db:
        try:
            recipient_devices = await list_recipient_devices(db, inbound.conversation_id)
        except Exception:
            return

    payload = WsOutTyping(
        conversation_id=inbound.conversation_id,
        user_id=user_id,
        is_typing=inbound.is_typing,
    )
    for device in recipient_devices:
        if device.device_id != sender_device_id:
            await registry.send_to_device(device.device_id, payload)


async def _handle_call_invite(
    user_id: uuid.UUID, sender_device_id: uuid.UUID, inbound: WsInCallInvite
) -> None:
    async with SessionLocal() as db:
        try:
            recipient_devices = await list_recipient_devices(db, inbound.conversation_id)
        except Exception:
            return

    envelope_by_device = {env.recipient_device_id: env.ciphertext for env in inbound.envelopes}
    for device in recipient_devices:
        if device.device_id == sender_device_id:
            continue
        payload = WsOutCallInvite(
            conversation_id=inbound.conversation_id,
            caller_user_id=user_id,
            caller_device_id=sender_device_id,
            mode=inbound.mode,
            room_name=inbound.room_name,
            encrypted_key=envelope_by_device.get(device.device_id),
        )
        await registry.send_to_device(device.device_id, payload)


async def _handle_call_cancel(
    user_id: uuid.UUID, sender_device_id: uuid.UUID, inbound: WsInCallCancel
) -> None:
    async with SessionLocal() as db:
        try:
            recipient_devices = await list_recipient_devices(db, inbound.conversation_id)
        except Exception:
            return

    payload = WsOutCallCancel(
        conversation_id=inbound.conversation_id,
        caller_user_id=user_id,
    )
    for device in recipient_devices:
        if device.device_id != sender_device_id:
            await registry.send_to_device(device.device_id, payload)


async def _send(websocket: WebSocket, payload) -> None:
    await websocket.send_text(payload.model_dump_json())
