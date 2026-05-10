"""LiveKit access token issuance.

The room name is the conversation UUID so all current members of the same
conversation join the same call room. Identity is the user UUID.
"""

import uuid
from dataclasses import dataclass
from datetime import timedelta

from livekit.api import AccessToken, VideoGrants

from src.config import settings


@dataclass
class CallToken:
    url: str
    token: str
    room_name: str
    identity: str


def build_call_token(
    user_id: uuid.UUID,
    conversation_id: uuid.UUID,
    display_name: str,
    ttl_seconds: int = 3600,
) -> CallToken:
    room_name = f"conv-{conversation_id}"
    identity = str(user_id)

    grants = VideoGrants(
        room_join=True,
        room=room_name,
        can_publish=True,
        can_subscribe=True,
        can_publish_data=True,
    )

    token = (
        AccessToken(settings.livekit_api_key, settings.livekit_api_secret)
        .with_identity(identity)
        .with_name(display_name)
        .with_grants(grants)
        .with_ttl(timedelta(seconds=ttl_seconds))
        .to_jwt()
    )

    return CallToken(
        url=settings.livekit_url,
        token=token,
        room_name=room_name,
        identity=identity,
    )
