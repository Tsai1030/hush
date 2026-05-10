import base64
import secrets
import uuid

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from src.conversations.conversation_service import find_or_create_direct
from src.db.models import User
from src.messaging.message_service import (
    EnvelopeInput,
    list_for_device,
    store_message,
)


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


class TestStoreAndListMessages:
    async def test_recipient_receives_envelope_and_history_pages_descending(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        alice_user_id = uuid.UUID(alice["user_id"])
        bob_user_id = uuid.UUID(bob["user_id"])
        alice_device_id = uuid.UUID(alice["device_id"])
        bob_device_id = uuid.UUID(bob["device_id"])

        conv = await find_or_create_direct(session, alice_user_id, bob_user_id)

        ciphertext_for_alice = secrets.token_bytes(48)
        ciphertext_for_bob = secrets.token_bytes(48)

        message = await store_message(
            session,
            conversation_id=conv.id,
            sender_user_id=alice_user_id,
            sender_device_id=alice_device_id,
            content_type="text",
            envelopes=[
                EnvelopeInput(recipient_device_id=alice_device_id, ciphertext=ciphertext_for_alice),
                EnvelopeInput(recipient_device_id=bob_device_id, ciphertext=ciphertext_for_bob),
            ],
        )

        bob_history = await list_for_device(
            session, conv.id, bob_device_id, bob_user_id, before_seq=None, limit=10
        )
        alice_history = await list_for_device(
            session, conv.id, alice_device_id, alice_user_id, before_seq=None, limit=10
        )

        assert len(bob_history) == 1
        assert bob_history[0].id == message.id
        assert bob_history[0].ciphertext == ciphertext_for_bob

        assert len(alice_history) == 1
        assert alice_history[0].ciphertext == ciphertext_for_alice


class TestMessageHistoryEndpoint:
    async def test_paginates_descending_by_seq(self, client: AsyncClient, session: AsyncSession) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        alice_user_id = uuid.UUID(alice["user_id"])
        bob_user_id = uuid.UUID(bob["user_id"])
        alice_device_id = uuid.UUID(alice["device_id"])
        bob_device_id = uuid.UUID(bob["device_id"])

        conv = await find_or_create_direct(session, alice_user_id, bob_user_id)

        for i in range(5):
            await store_message(
                session,
                conversation_id=conv.id,
                sender_user_id=alice_user_id,
                sender_device_id=alice_device_id,
                content_type="text",
                envelopes=[
                    EnvelopeInput(recipient_device_id=alice_device_id, ciphertext=f"a-{i}".encode()),
                    EnvelopeInput(recipient_device_id=bob_device_id, ciphertext=f"b-{i}".encode()),
                ],
            )

        response = await client.get(
            f"/conversations/{conv.id}/messages?limit=3",
            headers=_auth(bob["access_token"]),
        )
        assert response.status_code == 200
        body = response.json()
        assert len(body) == 3
        # Newest first → indexes 4, 3, 2
        decoded = [base64.b64decode(m["ciphertext"]).decode() for m in body]
        assert decoded == ["b-4", "b-3", "b-2"]


class TestReplyToMessage:
    async def test_reply_persists_and_appears_in_history(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        alice_user_id = uuid.UUID(alice["user_id"])
        bob_user_id = uuid.UUID(bob["user_id"])
        alice_device_id = uuid.UUID(alice["device_id"])
        bob_device_id = uuid.UUID(bob["device_id"])

        conv = await find_or_create_direct(session, alice_user_id, bob_user_id)

        original = await store_message(
            session,
            conversation_id=conv.id,
            sender_user_id=alice_user_id,
            sender_device_id=alice_device_id,
            content_type="text",
            envelopes=[
                EnvelopeInput(recipient_device_id=alice_device_id, ciphertext=b"orig-a"),
                EnvelopeInput(recipient_device_id=bob_device_id, ciphertext=b"orig-b"),
            ],
        )

        reply = await store_message(
            session,
            conversation_id=conv.id,
            sender_user_id=bob_user_id,
            sender_device_id=bob_device_id,
            content_type="text",
            envelopes=[
                EnvelopeInput(recipient_device_id=alice_device_id, ciphertext=b"reply-a"),
                EnvelopeInput(recipient_device_id=bob_device_id, ciphertext=b"reply-b"),
            ],
            reply_to_message_id=original.id,
        )

        assert reply.reply_to_message_id == original.id

        response = await client.get(
            f"/conversations/{conv.id}/messages",
            headers=_auth(alice["access_token"]),
        )
        body = response.json()
        latest = body[0]
        assert latest["id"] == str(reply.id)
        assert latest["reply_to_message_id"] == str(original.id)


class TestNonMemberCannotAccess:
    async def test_random_user_gets_404_for_history(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        eve = await _register(client, "eve@example.com", "Eve")
        conv = await find_or_create_direct(
            session, uuid.UUID(alice["user_id"]), uuid.UUID(bob["user_id"])
        )

        response = await client.get(
            f"/conversations/{conv.id}/messages",
            headers=_auth(eve["access_token"]),
        )

        assert response.status_code == 404
