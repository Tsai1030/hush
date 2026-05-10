import uuid

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.conversations.conversation_service import find_or_create_direct


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _register(client: AsyncClient, email: str, name: str) -> dict:
    response = await client.post(
        "/auth/register",
        json={
            "email": email,
            "password": f"{name}-password-1234",
            "display_name": name,
            "device_name": f"{name}'s Web",
        },
    )
    assert response.status_code == 201
    return response.json()


class TestIssueCallToken:
    async def test_member_receives_token_for_their_conversation(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        conv = await find_or_create_direct(
            session, uuid.UUID(alice["user_id"]), uuid.UUID(bob["user_id"])
        )

        response = await client.post(
            f"/calls/{conv.id}/token",
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 200
        body = response.json()
        assert body["token"]
        assert body["room_name"] == f"conv-{conv.id}"
        assert body["identity"] == alice["user_id"]
        assert body["url"].startswith("ws://")

    async def test_non_member_gets_404(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        eve = await _register(client, "eve@example.com", "Eve")
        conv = await find_or_create_direct(
            session, uuid.UUID(alice["user_id"]), uuid.UUID(bob["user_id"])
        )

        response = await client.post(
            f"/calls/{conv.id}/token",
            headers=_auth(eve["access_token"]),
        )
        assert response.status_code == 404

    async def test_unauth_request_rejected(self, client: AsyncClient) -> None:
        response = await client.post(
            f"/calls/{uuid.uuid4()}/token",
        )
        assert response.status_code == 401
