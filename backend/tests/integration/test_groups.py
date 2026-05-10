import base64
import json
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


async def _upload_pubkey(client: AsyncClient, token: str) -> bytes:
    pub = secrets.token_bytes(32)
    response = await client.post(
        "/devices/me/mls-credential",
        json={
            "mls_credential": base64.b64encode(pub).decode(),
            "mls_signature_key_pub": base64.b64encode(pub).decode(),
        },
        headers=_auth(token),
    )
    assert response.status_code == 204
    return pub


def _system_payload(message: dict) -> dict:
    """System messages carry plaintext JSON in the ciphertext column."""
    assert message["content_type"] == "system"
    return json.loads(base64.b64decode(message["ciphertext"]).decode())


class TestCreateGroup:
    async def test_creates_group_with_creator_and_members(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        charlie = await _register(client, "charlie@example.com", "Charlie")
        await _upload_pubkey(client, alice["access_token"])
        await _upload_pubkey(client, bob["access_token"])
        await _upload_pubkey(client, charlie["access_token"])

        response = await client.post(
            "/groups",
            json={
                "title": "Friday Night",
                "member_user_ids": [bob["user_id"], charlie["user_id"]],
            },
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 201
        body = response.json()
        assert body["type"] == "group"
        assert body["title"] == "Friday Night"
        assert set(body["member_user_ids"]) == {
            alice["user_id"],
            bob["user_id"],
            charlie["user_id"],
        }

    async def test_emits_group_created_system_message(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        await _upload_pubkey(client, alice["access_token"])
        await _upload_pubkey(client, bob["access_token"])

        group = await client.post(
            "/groups",
            json={"title": "Test", "member_user_ids": [bob["user_id"]]},
            headers=_auth(alice["access_token"]),
        )

        history = await client.get(
            f"/conversations/{group.json()['id']}/messages",
            headers=_auth(alice["access_token"]),
        )
        assert history.status_code == 200
        body = history.json()
        assert len(body) == 1
        payload = _system_payload(body[0])
        assert payload["event"] == "group_created"
        assert payload["actor_user_id"] == alice["user_id"]
        assert payload["title"] == "Test"

    async def test_rejects_unknown_user(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        await _upload_pubkey(client, alice["access_token"])

        response = await client.post(
            "/groups",
            json={
                "title": "Solo",
                "member_user_ids": ["00000000-0000-0000-0000-000000000000"],
            },
            headers=_auth(alice["access_token"]),
        )
        assert response.status_code == 404


class TestAddRemoveMembers:
    async def test_add_members_emits_system_message_and_updates_devices_list(
        self, client: AsyncClient
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        charlie = await _register(client, "charlie@example.com", "Charlie")
        await _upload_pubkey(client, alice["access_token"])
        await _upload_pubkey(client, bob["access_token"])
        await _upload_pubkey(client, charlie["access_token"])

        group = await client.post(
            "/groups",
            json={"title": "Pair", "member_user_ids": [bob["user_id"]]},
            headers=_auth(alice["access_token"]),
        )
        gid = group.json()["id"]

        add = await client.post(
            f"/groups/{gid}/members",
            json={"user_ids": [charlie["user_id"]]},
            headers=_auth(alice["access_token"]),
        )
        assert add.status_code == 204

        devices = await client.get(
            f"/conversations/{gid}/devices",
            headers=_auth(alice["access_token"]),
        )
        owners = {d["user_id"] for d in devices.json()}
        assert owners == {alice["user_id"], bob["user_id"], charlie["user_id"]}

        history = await client.get(
            f"/conversations/{gid}/messages",
            headers=_auth(alice["access_token"]),
        )
        body = history.json()
        # Newest first: members_added, then group_created
        assert _system_payload(body[0])["event"] == "members_added"
        assert _system_payload(body[0])["added_user_ids"] == [charlie["user_id"]]

    async def test_remove_member_blocks_them_from_future_messages(
        self, client: AsyncClient
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        await _upload_pubkey(client, alice["access_token"])
        await _upload_pubkey(client, bob["access_token"])

        group = await client.post(
            "/groups",
            json={"title": "Pair", "member_user_ids": [bob["user_id"]]},
            headers=_auth(alice["access_token"]),
        )
        gid = group.json()["id"]

        # Bob can read history while a member
        ok = await client.get(
            f"/conversations/{gid}/messages",
            headers=_auth(bob["access_token"]),
        )
        assert ok.status_code == 200

        remove = await client.delete(
            f"/groups/{gid}/members/{bob['user_id']}",
            headers=_auth(alice["access_token"]),
        )
        assert remove.status_code == 204

        # After removal Bob loses access entirely
        denied = await client.get(
            f"/conversations/{gid}/messages",
            headers=_auth(bob["access_token"]),
        )
        assert denied.status_code == 404

    async def test_remove_emits_system_message_for_remaining_members(
        self, client: AsyncClient
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        charlie = await _register(client, "charlie@example.com", "Charlie")
        await _upload_pubkey(client, alice["access_token"])
        await _upload_pubkey(client, bob["access_token"])
        await _upload_pubkey(client, charlie["access_token"])

        group = await client.post(
            "/groups",
            json={
                "title": "Trio",
                "member_user_ids": [bob["user_id"], charlie["user_id"]],
            },
            headers=_auth(alice["access_token"]),
        )
        gid = group.json()["id"]

        await client.delete(
            f"/groups/{gid}/members/{charlie['user_id']}",
            headers=_auth(alice["access_token"]),
        )

        history = await client.get(
            f"/conversations/{gid}/messages",
            headers=_auth(alice["access_token"]),
        )
        latest = _system_payload(history.json()[0])
        assert latest["event"] == "member_removed"
        assert latest["target_user_id"] == charlie["user_id"]
        assert latest["actor_user_id"] == alice["user_id"]
        assert latest["self_left"] is False


class TestUpdateGroupTitle:
    async def test_rename_persists_and_emits_system_message(
        self, client: AsyncClient
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        await _upload_pubkey(client, alice["access_token"])
        await _upload_pubkey(client, bob["access_token"])

        group = await client.post(
            "/groups",
            json={"title": "Old", "member_user_ids": [bob["user_id"]]},
            headers=_auth(alice["access_token"]),
        )
        gid = group.json()["id"]

        renamed = await client.patch(
            f"/groups/{gid}",
            json={"title": "New"},
            headers=_auth(alice["access_token"]),
        )
        assert renamed.status_code == 200
        assert renamed.json()["title"] == "New"

        history = await client.get(
            f"/conversations/{gid}/messages",
            headers=_auth(alice["access_token"]),
        )
        latest = _system_payload(history.json()[0])
        assert latest["event"] == "group_renamed"
        assert latest["title"] == "New"


class TestDirectConversationsRejectGroupOps:
    async def test_add_member_to_direct_returns_400(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        charlie = await _register(client, "charlie@example.com", "Charlie")
        await _upload_pubkey(client, alice["access_token"])
        await _upload_pubkey(client, bob["access_token"])
        await _upload_pubkey(client, charlie["access_token"])

        direct = await client.post(
            "/conversations",
            json={"peer_user_id": bob["user_id"]},
            headers=_auth(alice["access_token"]),
        )

        response = await client.post(
            f"/groups/{direct.json()['id']}/members",
            json={"user_ids": [charlie["user_id"]]},
            headers=_auth(alice["access_token"]),
        )
        assert response.status_code == 400
