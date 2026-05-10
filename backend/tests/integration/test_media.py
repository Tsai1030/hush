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


async def _direct_conversation(client: AsyncClient, owner: dict, peer: dict) -> str:
    response = await client.post(
        "/conversations",
        json={"peer_user_id": peer["user_id"]},
        headers=_auth(owner["access_token"]),
    )
    assert response.status_code == 200
    return response.json()["id"]


class TestRequestUploadUrl:
    async def test_returns_signed_put_url_and_object_id(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        conv_id = await _direct_conversation(client, alice, bob)

        response = await client.post(
            "/media/upload-url",
            json={"mime": "image/jpeg", "encrypted_size": 12345, "conversation_id": conv_id},
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 200
        body = response.json()
        assert body["object_id"]
        assert body["upload_url"].startswith("http://localhost:9000/")
        assert "X-Amz-Signature" in body["upload_url"]
        assert body["storage_key"].startswith("media/")

    async def test_rejects_oversize_request(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        conv_id = await _direct_conversation(client, alice, bob)

        response = await client.post(
            "/media/upload-url",
            json={"mime": "video/mp4", "encrypted_size": 64 * 1024 * 1024 + 1, "conversation_id": conv_id},
            headers=_auth(alice["access_token"]),
        )

        assert response.status_code == 413

    async def test_requires_auth(self, client: AsyncClient) -> None:
        response = await client.post(
            "/media/upload-url",
            json={"mime": "image/jpeg", "encrypted_size": 100, "conversation_id": "00000000-0000-0000-0000-000000000000"},
        )
        assert response.status_code == 401


class TestDownloadUrl:
    async def test_round_trips_object_metadata_and_returns_signed_get_url(
        self, client: AsyncClient
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        conv_id = await _direct_conversation(client, alice, bob)

        upload = await client.post(
            "/media/upload-url",
            json={"mime": "image/png", "encrypted_size": 4096, "conversation_id": conv_id},
            headers=_auth(alice["access_token"]),
        )
        object_id = upload.json()["object_id"]

        download = await client.get(
            f"/media/{object_id}/download-url",
            headers=_auth(alice["access_token"]),
        )

        assert download.status_code == 200
        body = download.json()
        assert body["object_id"] == object_id
        assert body["mime"] == "image/png"
        assert body["encrypted_size"] == 4096
        assert body["download_url"].startswith("http://localhost:9000/")

    async def test_returns_404_for_unknown_object(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        response = await client.get(
            "/media/00000000-0000-0000-0000-000000000000/download-url",
            headers=_auth(alice["access_token"]),
        )
        assert response.status_code == 404

    async def test_outsider_cannot_download(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        carol = await _register(client, "carol@example.com", "Carol")
        conv_id = await _direct_conversation(client, alice, bob)

        upload = await client.post(
            "/media/upload-url",
            json={"mime": "image/png", "encrypted_size": 4096, "conversation_id": conv_id},
            headers=_auth(alice["access_token"]),
        )
        object_id = upload.json()["object_id"]

        response = await client.get(
            f"/media/{object_id}/download-url",
            headers=_auth(carol["access_token"]),
        )
        assert response.status_code == 403


class TestFinalize:
    async def test_owner_can_finalize_then_subsequent_finalize_idempotent(
        self, client: AsyncClient
    ) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        conv_id = await _direct_conversation(client, alice, bob)
        upload = await client.post(
            "/media/upload-url",
            json={"mime": "image/jpeg", "encrypted_size": 100, "conversation_id": conv_id},
            headers=_auth(alice["access_token"]),
        )
        object_id = upload.json()["object_id"]

        first = await client.post(
            "/media/finalize",
            json={"object_id": object_id},
            headers=_auth(alice["access_token"]),
        )
        assert first.status_code == 204

        second = await client.post(
            "/media/finalize",
            json={"object_id": object_id},
            headers=_auth(alice["access_token"]),
        )
        assert second.status_code == 204

    async def test_non_owner_cannot_finalize(self, client: AsyncClient) -> None:
        alice = await _register(client, "alice@example.com", "Alice")
        bob = await _register(client, "bob@example.com", "Bob")
        conv_id = await _direct_conversation(client, alice, bob)

        upload = await client.post(
            "/media/upload-url",
            json={"mime": "image/jpeg", "encrypted_size": 100, "conversation_id": conv_id},
            headers=_auth(alice["access_token"]),
        )

        response = await client.post(
            "/media/finalize",
            json={"object_id": upload.json()["object_id"]},
            headers=_auth(bob["access_token"]),
        )
        assert response.status_code == 404
