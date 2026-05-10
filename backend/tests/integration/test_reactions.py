import secrets
import uuid

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.conversations.conversation_service import find_or_create_direct
from src.messaging.message_service import EnvelopeInput, store_message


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


async def _make_message(session: AsyncSession, alice: dict, bob: dict) -> uuid.UUID:
    alice_id = uuid.UUID(alice["user_id"])
    bob_id = uuid.UUID(bob["user_id"])
    alice_dev = uuid.UUID(alice["device_id"])
    bob_dev = uuid.UUID(bob["device_id"])
    conv = await find_or_create_direct(session, alice_id, bob_id)
    msg = await store_message(
        session,
        conversation_id=conv.id,
        sender_user_id=alice_id,
        sender_device_id=alice_dev,
        content_type="text",
        envelopes=[
            EnvelopeInput(recipient_device_id=alice_dev, ciphertext=secrets.token_bytes(32)),
            EnvelopeInput(recipient_device_id=bob_dev, ciphertext=secrets.token_bytes(32)),
        ],
    )
    return msg.id


class TestAddRemoveReaction:
    async def test_add_then_history_includes_reaction(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        message_id = await _make_message(session, alice, bob)

        add = await client.put(
            f"/messages/{message_id}/reactions/❤️",
            headers=_auth(bob["access_token"]),
        )
        assert add.status_code == 204

        history = await client.get(
            f"/conversations/{(await _conv_id(session, alice, bob))}/messages",
            headers=_auth(alice["access_token"]),
        )
        body = history.json()
        latest = body[0]
        assert latest["id"] == str(message_id)
        assert any(
            r["emoji"] == "❤️" and r["user_id"] == bob["user_id"]
            for r in latest["reactions"]
        )

    async def test_add_then_remove_clears_history_entry(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        message_id = await _make_message(session, alice, bob)

        await client.put(
            f"/messages/{message_id}/reactions/👍",
            headers=_auth(bob["access_token"]),
        )
        remove = await client.delete(
            f"/messages/{message_id}/reactions/👍",
            headers=_auth(bob["access_token"]),
        )
        assert remove.status_code == 204

        history = await client.get(
            f"/conversations/{(await _conv_id(session, alice, bob))}/messages",
            headers=_auth(alice["access_token"]),
        )
        latest = history.json()[0]
        assert latest["reactions"] == []

    async def test_add_idempotent(self, client: AsyncClient, session: AsyncSession) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        message_id = await _make_message(session, alice, bob)

        for _ in range(3):
            r = await client.put(
                f"/messages/{message_id}/reactions/🎉",
                headers=_auth(bob["access_token"]),
            )
            assert r.status_code == 204

        history = await client.get(
            f"/conversations/{(await _conv_id(session, alice, bob))}/messages",
            headers=_auth(alice["access_token"]),
        )
        reactions = history.json()[0]["reactions"]
        # Only one entry — same (message, user, emoji) is unique.
        assert len([r for r in reactions if r["emoji"] == "🎉"]) == 1


class TestNonMemberRejected:
    async def test_outsider_cannot_add_reaction(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        eve = await _register(client, "eve@example.com", "Eve")
        message_id = await _make_message(session, alice, bob)

        response = await client.put(
            f"/messages/{message_id}/reactions/❤️",
            headers=_auth(eve["access_token"]),
        )
        assert response.status_code == 403


async def _conv_id(session: AsyncSession, alice: dict, bob: dict) -> str:
    conv = await find_or_create_direct(
        session, uuid.UUID(alice["user_id"]), uuid.UUID(bob["user_id"])
    )
    return str(conv.id)
