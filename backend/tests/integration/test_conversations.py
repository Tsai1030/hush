import base64
import secrets

from httpx import AsyncClient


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


async def _upload_pubkey(client: AsyncClient, token: str, pubkey: bytes) -> None:
    response = await client.post(
        "/devices/me/mls-credential",
        json={
            "mls_credential": base64.b64encode(pubkey).decode(),
            "mls_signature_key_pub": base64.b64encode(secrets.token_bytes(32)).decode(),
        },
        headers=_auth(token),
    )
    assert response.status_code == 204


class TestUserSearch:
    async def test_finds_existing_user_by_email(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")

        response = await client.get(
            "/users/search?email=bob@example.com",
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 200
        body = response.json()
        assert body["found"] is True
        assert body["user"]["id"] == bob["user_id"]

    async def test_returns_not_found_for_unknown_email(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")

        response = await client.get(
            "/users/search?email=ghost@nowhere.test",
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 200
        assert response.json() == {"found": False, "user": None}


class TestCreateDirectConversation:
    async def test_creates_conversation_with_two_members(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")

        response = await client.post(
            "/conversations",
            json={"peer_user_id": bob["user_id"]},
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 200
        body = response.json()
        assert body["type"] == "direct"
        assert set(body["member_user_ids"]) == {alice["user_id"], bob["user_id"]}

    async def test_returns_existing_conversation_on_repeat_call(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")

        first = await client.post(
            "/conversations",
            json={"peer_user_id": bob["user_id"]},
            headers=_auth(alice["access_token"]),
        )
        second = await client.post(
            "/conversations",
            json={"peer_user_id": bob["user_id"]},
            headers=_auth(alice["access_token"]),
        )

        assert first.json()["id"] == second.json()["id"]

    async def test_self_conversation_rejected(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")

        response = await client.post(
            "/conversations",
            json={"peer_user_id": alice["user_id"]},
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 404


class TestListConversations:
    async def test_list_includes_created_conversation(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        created = await client.post(
            "/conversations",
            json={"peer_user_id": bob["user_id"]},
            headers=_auth(alice["access_token"]),
        )

        response = await client.get("/conversations", headers=_auth(alice["access_token"]))

        assert response.status_code == 200
        ids = [c["id"] for c in response.json()]
        assert created.json()["id"] in ids


class TestListConversationDevices:
    async def test_returns_devices_with_uploaded_public_keys(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        alice_pub = secrets.token_bytes(32)
        bob_pub = secrets.token_bytes(32)
        await _upload_pubkey(client, alice["access_token"], alice_pub)
        await _upload_pubkey(client, bob["access_token"], bob_pub)

        conv = await client.post(
            "/conversations",
            json={"peer_user_id": bob["user_id"]},
            headers=_auth(alice["access_token"]),
        )
        conv_id = conv.json()["id"]

        response = await client.get(
            f"/conversations/{conv_id}/devices",
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 200
        body = response.json()
        assert len(body) == 2
        keys_by_user = {d["user_id"]: base64.b64decode(d["public_key"]) for d in body}
        assert keys_by_user[alice["user_id"]] == alice_pub
        assert keys_by_user[bob["user_id"]] == bob_pub
