import base64
import secrets

from httpx import AsyncClient


REGISTER_PAYLOAD = {
    "email": "alice@example.com",
    "password": "alice-password-1234",
    "display_name": "Alice",
    "device_name": "Web - Chrome on Windows",
}


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


class TestRegister:
    async def test_register_returns_token_pair(self, client: AsyncClient) -> None:
        response = await client.post("/auth/register", json=REGISTER_PAYLOAD)

        assert response.status_code == 201
        body = response.json()
        assert {"access_token", "refresh_token", "device_id", "user_id"} <= body.keys()
        assert body["recovery_setup_complete"] is False

    async def test_register_rejects_duplicate_email(self, client: AsyncClient) -> None:
        await client.post("/auth/register", json=REGISTER_PAYLOAD)

        second = await client.post("/auth/register", json=REGISTER_PAYLOAD)

        assert second.status_code == 409


class TestLogin:
    async def test_login_with_correct_credentials_succeeds(self, client: AsyncClient) -> None:
        await client.post("/auth/register", json=REGISTER_PAYLOAD)

        response = await client.post(
            "/auth/login",
            json={
                "email": REGISTER_PAYLOAD["email"],
                "password": REGISTER_PAYLOAD["password"],
                "device_name": "Web",
            },
        )

        assert response.status_code == 200
        assert response.json()["access_token"]

    async def test_login_with_wrong_password_fails(self, client: AsyncClient) -> None:
        await client.post("/auth/register", json=REGISTER_PAYLOAD)

        response = await client.post(
            "/auth/login",
            json={
                "email": REGISTER_PAYLOAD["email"],
                "password": "wrong-password-zzzz",
                "device_name": "Web",
            },
        )

        assert response.status_code == 401

    async def test_login_reuses_device_when_device_id_matches(self, client: AsyncClient) -> None:
        register = await client.post("/auth/register", json=REGISTER_PAYLOAD)
        original_device_id = register.json()["device_id"]

        login = await client.post(
            "/auth/login",
            json={
                "email": REGISTER_PAYLOAD["email"],
                "password": REGISTER_PAYLOAD["password"],
                "device_id": original_device_id,
                "device_name": "Web",
            },
        )

        assert login.json()["device_id"] == original_device_id

    async def test_login_creates_new_device_when_device_id_absent(self, client: AsyncClient) -> None:
        register = await client.post("/auth/register", json=REGISTER_PAYLOAD)
        original_device_id = register.json()["device_id"]

        login = await client.post(
            "/auth/login",
            json={
                "email": REGISTER_PAYLOAD["email"],
                "password": REGISTER_PAYLOAD["password"],
                "device_name": "Mobile",
            },
        )

        assert login.json()["device_id"] != original_device_id


class TestRefresh:
    async def test_refresh_rotates_refresh_token(self, client: AsyncClient) -> None:
        register = await client.post("/auth/register", json=REGISTER_PAYLOAD)
        original_refresh = register.json()["refresh_token"]

        refresh = await client.post("/auth/refresh", json={"refresh_token": original_refresh})

        assert refresh.status_code == 200
        assert refresh.json()["refresh_token"] != original_refresh

    async def test_old_refresh_token_invalid_after_rotation(self, client: AsyncClient) -> None:
        register = await client.post("/auth/register", json=REGISTER_PAYLOAD)
        original_refresh = register.json()["refresh_token"]

        await client.post("/auth/refresh", json={"refresh_token": original_refresh})
        replay = await client.post("/auth/refresh", json={"refresh_token": original_refresh})

        assert replay.status_code == 401


class TestProtectedEndpoint:
    async def test_users_me_returns_registered_user(self, client: AsyncClient) -> None:
        register = await client.post("/auth/register", json=REGISTER_PAYLOAD)
        access_token = register.json()["access_token"]

        me = await client.get("/users/me", headers=_auth_header(access_token))

        assert me.status_code == 200
        assert me.json()["email"] == REGISTER_PAYLOAD["email"]

    async def test_users_me_rejects_missing_token(self, client: AsyncClient) -> None:
        response = await client.get("/users/me")

        assert response.status_code == 401

    async def test_users_me_rejects_garbage_token(self, client: AsyncClient) -> None:
        response = await client.get("/users/me", headers=_auth_header("not.a.real.jwt"))

        assert response.status_code == 401


class TestLogoutAndRecovery:
    async def test_logout_revokes_refresh_token(self, client: AsyncClient) -> None:
        register = await client.post("/auth/register", json=REGISTER_PAYLOAD)
        access_token = register.json()["access_token"]
        refresh_token = register.json()["refresh_token"]

        logout = await client.post("/auth/logout", headers=_auth_header(access_token))
        assert logout.status_code == 204

        replay = await client.post("/auth/refresh", json={"refresh_token": refresh_token})
        assert replay.status_code == 401

    async def test_recovery_setup_marks_user_complete_and_payload_round_trips(
        self, client: AsyncClient
    ) -> None:
        register = await client.post("/auth/register", json=REGISTER_PAYLOAD)
        access_token = register.json()["access_token"]

        salt = secrets.token_bytes(16)
        verifier = secrets.token_bytes(32)
        payload = {
            "kdf_salt": base64.b64encode(salt).decode(),
            "kdf_params": {"algorithm": "argon2id", "memory_kib": 65536, "iterations": 3},
            "verifier": base64.b64encode(verifier).decode(),
        }

        setup = await client.post(
            "/auth/recovery",
            json=payload,
            headers=_auth_header(access_token),
        )
        assert setup.status_code == 204

        me = await client.get("/users/me", headers=_auth_header(access_token))
        assert me.json()["recovery_setup_complete"] is True

        fetched = await client.get("/auth/recovery", headers=_auth_header(access_token))
        body = fetched.json()
        assert base64.b64decode(body["kdf_salt"]) == salt
        assert base64.b64decode(body["verifier"]) == verifier
        assert body["encrypted_blob"] is None
