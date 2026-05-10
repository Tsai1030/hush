import uuid

import pytest

from src.auth.jwt_service import (
    InvalidTokenError,
    decode_token,
    issue_access_token,
    issue_refresh_token,
)
from utils.ids import new_id


class TestIssueAccessToken:
    def test_decoded_claims_match_inputs(self) -> None:
        user_id = new_id()
        device_id = new_id()

        token = issue_access_token(user_id, device_id)
        claims = decode_token(token, expected_type="access")

        assert claims.sub == str(user_id)
        assert claims.device_id == str(device_id)
        assert claims.type == "access"
        assert claims.exp > claims.iat


class TestIssueRefreshToken:
    def test_jti_round_trip_matches(self) -> None:
        user_id = new_id()
        device_id = new_id()
        jti = new_id()

        token = issue_refresh_token(user_id, device_id, jti)
        claims = decode_token(token, expected_type="refresh")

        assert claims.jti == str(jti)
        assert claims.type == "refresh"


class TestDecodeToken:
    def test_rejects_token_of_wrong_type(self) -> None:
        token = issue_access_token(new_id(), new_id())

        with pytest.raises(InvalidTokenError):
            decode_token(token, expected_type="refresh")

    def test_rejects_garbage_token(self) -> None:
        with pytest.raises(InvalidTokenError):
            decode_token("not.a.real.jwt", expected_type="access")

    def test_rejects_token_signed_with_wrong_secret(self, monkeypatch: pytest.MonkeyPatch) -> None:
        from src.config import settings

        token = issue_access_token(new_id(), new_id())

        original_secret = settings.jwt_secret
        monkeypatch.setattr(settings, "jwt_secret", original_secret + "-tampered")

        with pytest.raises(InvalidTokenError):
            decode_token(token, expected_type="access")


class TestTokenIsolation:
    def test_two_access_tokens_differ_by_jti(self) -> None:
        user_id = uuid.UUID("00000000-0000-0000-0000-000000000001")
        device_id = uuid.UUID("00000000-0000-0000-0000-000000000002")

        token_a = issue_access_token(user_id, device_id)
        token_b = issue_access_token(user_id, device_id)

        claims_a = decode_token(token_a, expected_type="access")
        claims_b = decode_token(token_b, expected_type="access")

        assert claims_a.jti != claims_b.jti
