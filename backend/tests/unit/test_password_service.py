import pytest

from src.auth.password_service import hash_password, verify_password


class TestHashPassword:
    def test_produces_argon2_format(self) -> None:
        plaintext = "correct horse battery staple"

        hashed = hash_password(plaintext)

        assert hashed.startswith("$argon2")

    def test_two_hashes_of_same_password_differ_due_to_salt(self) -> None:
        plaintext = "correct horse battery staple"

        first = hash_password(plaintext)
        second = hash_password(plaintext)

        assert first != second


class TestVerifyPassword:
    def test_round_trip_returns_true_for_matching_password(self) -> None:
        plaintext = "s3cret-passphrase"

        hashed = hash_password(plaintext)

        assert verify_password(plaintext, hashed) is True

    def test_returns_false_for_wrong_password(self) -> None:
        hashed = hash_password("real-password")

        assert verify_password("wrong-password", hashed) is False

    @pytest.mark.parametrize("malformed", ["", "not-a-hash", "$argon2id$bogus"])
    def test_returns_false_for_malformed_hash(self, malformed: str) -> None:
        assert verify_password("any", malformed) is False
