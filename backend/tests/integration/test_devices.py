import base64
import secrets

from httpx import AsyncClient


REGISTER_PAYLOAD = {
    "email": "bob@example.com",
    "password": "bob-password-1234",
    "display_name": "Bob",
    "device_name": "Web - Chrome on Windows",
}


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _register(client: AsyncClient) -> dict:
    response = await client.post("/auth/register", json=REGISTER_PAYLOAD)
    assert response.status_code == 201
    return response.json()


class TestListDevices:
    async def test_returns_at_least_the_registering_device(self, client: AsyncClient) -> None:
        tokens = await _register(client)

        response = await client.get("/devices", headers=_auth(tokens["access_token"]))

        assert response.status_code == 200
        body = response.json()
        assert len(body) == 1
        assert body[0]["id"] == tokens["device_id"]


class TestKeyPackageFlow:
    async def test_upload_then_claim_returns_uploaded_package(self, client: AsyncClient) -> None:
        tokens = await _register(client)
        package_a = secrets.token_bytes(64)
        package_b = secrets.token_bytes(64)

        upload = await client.post(
            "/devices/me/key-packages",
            json={
                "packages": [
                    base64.b64encode(package_a).decode(),
                    base64.b64encode(package_b).decode(),
                ]
            },
            headers=_auth(tokens["access_token"]),
        )

        assert upload.status_code == 200
        assert upload.json() == {"accepted": 2, "unused_total": 2}

        claim = await client.get(
            f"/devices/{tokens['device_id']}/key-package",
            headers=_auth(tokens["access_token"]),
        )

        assert claim.status_code == 200
        assert base64.b64decode(claim.json()["key_package"]) in {package_a, package_b}

    async def test_claim_fails_when_no_packages_left(self, client: AsyncClient) -> None:
        tokens = await _register(client)

        response = await client.get(
            f"/devices/{tokens['device_id']}/key-package",
            headers=_auth(tokens["access_token"]),
        )

        assert response.status_code == 409


class TestMlsCredential:
    async def test_register_credential_marks_device_as_mls_capable(
        self, client: AsyncClient
    ) -> None:
        tokens = await _register(client)
        credential = secrets.token_bytes(128)
        signature_pub = secrets.token_bytes(32)

        register = await client.post(
            "/devices/me/mls-credential",
            json={
                "mls_credential": base64.b64encode(credential).decode(),
                "mls_signature_key_pub": base64.b64encode(signature_pub).decode(),
            },
            headers=_auth(tokens["access_token"]),
        )
        assert register.status_code == 204

        listed = await client.get("/devices", headers=_auth(tokens["access_token"]))
        assert listed.json()[0]["has_mls_credential"] is True
