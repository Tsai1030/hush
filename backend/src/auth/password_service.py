from passlib.context import CryptContext

_context = CryptContext(schemes=["argon2"], deprecated="auto")

# Pre-computed argon2 hash of a fixed throwaway value, used to keep wall-clock
# time symmetric between "user not found" and "wrong password" paths.
_DUMMY_HASH = _context.hash("dummy-password-for-timing-equalization")


def hash_password(plaintext: str) -> str:
    return _context.hash(plaintext)


def verify_password(plaintext: str, hashed: str) -> bool:
    try:
        return _context.verify(plaintext, hashed)
    except ValueError:
        return False


def dummy_verify() -> None:
    try:
        _context.verify("dummy-password-for-timing-equalization", _DUMMY_HASH)
    except ValueError:
        pass
