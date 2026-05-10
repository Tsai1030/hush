"""Pydantic-friendly type for base64-on-the-wire, bytes-internal binary fields."""

import base64
from typing import Annotated, Any

from pydantic import BeforeValidator, PlainSerializer


def _from_b64(value: Any) -> bytes:
    if isinstance(value, bytes):
        return value
    if isinstance(value, memoryview):
        return bytes(value)
    if isinstance(value, str):
        return base64.b64decode(value)
    raise TypeError(f"Expected bytes or base64-encoded str, got {type(value).__name__}")


def _to_b64(value: bytes) -> str:
    return base64.b64encode(value).decode("ascii")


B64Bytes = Annotated[
    bytes,
    BeforeValidator(_from_b64),
    PlainSerializer(_to_b64, return_type=str, when_used="json"),
]
