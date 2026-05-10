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


class TestAddContact:
    async def test_add_by_email_returns_user_info(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")

        response = await client.post(
            "/contacts",
            json={"email": "bob@example.com", "alias": "Bobby"},
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 201
        body = response.json()
        assert body["user"]["id"] == bob["user_id"]
        assert body["user"]["display_name"] == "Bob"
        assert body["alias"] == "Bobby"

    async def test_add_unknown_email_returns_404(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")

        response = await client.post(
            "/contacts",
            json={"email": "nobody@example.com"},
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 404

    async def test_add_self_rejected(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")

        response = await client.post(
            "/contacts",
            json={"email": "alice@example.com"},
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 400

    async def test_add_duplicate_is_idempotent_and_updates_alias(
        self, client: AsyncClient
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        await _register(client, "bob@example.com", "Bob")

        first = await client.post(
            "/contacts",
            json={"email": "bob@example.com"},
            headers=_auth(alice["access_token"]),
        )
        second = await client.post(
            "/contacts",
            json={"email": "bob@example.com", "alias": "B"},
            headers=_auth(alice["access_token"]),
        )

        assert first.status_code == 201
        assert second.status_code == 201
        assert second.json()["alias"] == "B"


class TestListContacts:
    async def test_returns_added_contacts_only(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        await _register(client, "charlie@example.com", "Charlie")

        await client.post(
            "/contacts",
            json={"email": "bob@example.com"},
            headers=_auth(alice["access_token"]),
        )

        response = await client.get("/contacts", headers=_auth(alice["access_token"]))

        assert response.status_code == 200
        body = response.json()
        assert len(body) == 1
        assert body[0]["user"]["id"] == bob["user_id"]


class TestRemoveContact:
    async def test_remove_then_list_excludes_user(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")

        await client.post(
            "/contacts",
            json={"email": "bob@example.com"},
            headers=_auth(alice["access_token"]),
        )

        delete = await client.delete(
            f"/contacts/{bob['user_id']}", headers=_auth(alice["access_token"])
        )
        assert delete.status_code == 204

        listing = await client.get("/contacts", headers=_auth(alice["access_token"]))
        assert listing.json() == []

    async def test_remove_unknown_returns_404(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")

        response = await client.delete(
            "/contacts/00000000-0000-0000-0000-000000000000",
            headers=_auth(alice["access_token"]),
        )
        assert response.status_code == 404
