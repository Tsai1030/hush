"""In-memory WebSocket connection registry. Single-instance only.

Future: extract to a Go service or back with Redis Pub/Sub for horizontal scaling.
This module is the single seam for that future swap.
"""

import asyncio
import logging
import uuid

from fastapi import WebSocket

from src.messaging.ws_protocol import WsOutbound

logger = logging.getLogger(__name__)


class ConnectionRegistry:
    def __init__(self) -> None:
        self._connections: dict[uuid.UUID, WebSocket] = {}
        self._lock = asyncio.Lock()

    async def register(self, device_id: uuid.UUID, websocket: WebSocket) -> None:
        async with self._lock:
            existing = self._connections.get(device_id)
            self._connections[device_id] = websocket
        if existing is not None:
            try:
                await existing.close(code=4000)
            except RuntimeError:
                pass

    async def unregister(self, device_id: uuid.UUID, websocket: WebSocket) -> None:
        async with self._lock:
            current = self._connections.get(device_id)
            if current is websocket:
                del self._connections[device_id]

    async def send_to_device(self, device_id: uuid.UUID, payload: WsOutbound) -> bool:
        async with self._lock:
            ws = self._connections.get(device_id)
        if ws is None:
            return False
        try:
            await ws.send_text(payload.model_dump_json())
            return True
        except Exception as exc:
            logger.warning("Failed to send to device %s: %s", device_id, exc)
            return False

    async def send_to_devices(
        self, device_ids: list[uuid.UUID], payload: WsOutbound
    ) -> int:
        delivered = 0
        for device_id in device_ids:
            if await self.send_to_device(device_id, payload):
                delivered += 1
        return delivered


registry = ConnectionRegistry()
