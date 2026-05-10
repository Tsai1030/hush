"""End-to-end verification of Stage 5 — encrypted media upload + download.

Flow:
1. Alice + Bob register, set up keypairs, become conversation members
2. Alice generates AES-GCM key + nonce, encrypts a fake "image" file
3. Alice POST /media/upload-url → presigned PUT URL
4. Alice PUTs ciphertext to MinIO via presigned URL (real network)
5. Alice POST /media/finalize
6. Alice builds descriptor JSON {object_id, key, nonce, mime, filename, size}
   and sends as a normal box-encrypted message with content_type='image'
7. Bob receives via WS, decrypts descriptor, calls /media/{id}/download-url
8. Bob downloads ciphertext, decrypts with key+nonce, asserts == original file
9. DB inspection: confirm MinIO blob is ciphertext, never plaintext

Usage (backend running on :8000, MinIO on :9000):
    cd backend
    uv run python scripts/verify_stage5.py
"""

from __future__ import annotations

import asyncio
import base64
import json
import os
import secrets
import sys
import uuid
from datetime import UTC, datetime
from pathlib import Path

import asyncpg
import httpx
import websockets
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from nacl.public import Box, PrivateKey, PublicKey

API_BASE = "http://localhost:8000"
WS_URL = "ws://localhost:8000/ws"
DB_URL = "postgresql://chat:chat@localhost:5432/chat"


def b64e(b: bytes) -> str:
    return base64.b64encode(b).decode("ascii")


def b64d(s: str) -> bytes:
    return base64.b64decode(s)


def section(title: str) -> None:
    print()
    print(f"=== {title} ===")


async def register(http, email, name):
    r = await http.post(
        f"{API_BASE}/auth/register",
        json={
            "email": email,
            "password": "test-password-1234",
            "display_name": name,
            "device_name": f"{name}'s test",
        },
    )
    r.raise_for_status()
    return r.json()


async def setup_recovery(http, token):
    await http.post(
        f"{API_BASE}/auth/recovery",
        json={
            "kdf_salt": b64e(secrets.token_bytes(16)),
            "kdf_params": {"algorithm": "argon2id"},
            "verifier": b64e(secrets.token_bytes(32)),
        },
        headers={"Authorization": f"Bearer {token}"},
    )


async def upload_pubkey(http, token, pubkey: bytes):
    await http.post(
        f"{API_BASE}/devices/me/mls-credential",
        json={
            "mls_credential": b64e(pubkey),
            "mls_signature_key_pub": b64e(pubkey),
        },
        headers={"Authorization": f"Bearer {token}"},
    )


async def create_direct(http, token, peer_user_id):
    r = await http.post(
        f"{API_BASE}/conversations",
        json={"peer_user_id": peer_user_id},
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()
    return r.json()


async def request_upload(http, token, mime, encrypted_size):
    r = await http.post(
        f"{API_BASE}/media/upload-url",
        json={"mime": mime, "encrypted_size": encrypted_size},
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()
    return r.json()


async def finalize(http, token, object_id):
    r = await http.post(
        f"{API_BASE}/media/finalize",
        json={"object_id": object_id},
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()


async def request_download(http, token, object_id):
    r = await http.get(
        f"{API_BASE}/media/{object_id}/download-url",
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()
    return r.json()


async def list_devices(http, token, conv_id):
    r = await http.get(
        f"{API_BASE}/conversations/{conv_id}/devices",
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()
    return r.json()


def encrypt_aes_gcm(plaintext: bytes) -> tuple[bytes, bytes, bytes]:
    key = AESGCM.generate_key(bit_length=256)
    nonce = os.urandom(12)
    ciphertext = AESGCM(key).encrypt(nonce, plaintext, None)
    return key, nonce, ciphertext


def decrypt_aes_gcm(key: bytes, nonce: bytes, ciphertext: bytes) -> bytes:
    return AESGCM(key).decrypt(nonce, ciphertext, None)


async def send_box_message(ws, my_priv, devices, conv_id, content_type, payload_bytes):
    envelopes = []
    for d in devices:
        ct = bytes(Box(my_priv, PublicKey(b64d(d["public_key"]))).encrypt(payload_bytes))
        envelopes.append({"recipient_device_id": d["device_id"], "ciphertext": b64e(ct)})
    cmid = str(uuid.uuid4())
    await ws.send(
        json.dumps(
            {
                "type": "send",
                "client_msg_id": cmid,
                "conversation_id": conv_id,
                "content_type": content_type,
                "envelopes": envelopes,
                "created_at": datetime.now(UTC).isoformat(),
            }
        )
    )
    return cmid


async def recv_message_from(ws, sender_user_id, timeout=5.0):
    deadline = asyncio.get_event_loop().time() + timeout
    while True:
        remaining = deadline - asyncio.get_event_loop().time()
        if remaining <= 0:
            raise TimeoutError("timeout")
        raw = await asyncio.wait_for(ws.recv(), timeout=remaining)
        msg = json.loads(raw)
        if msg.get("type") == "message" and msg.get("sender_user_id") == sender_user_id:
            return msg


async def main() -> int:
    suffix = secrets.token_hex(4)
    alice_priv = PrivateKey.generate()
    bob_priv = PrivateKey.generate()

    async with httpx.AsyncClient(timeout=30.0) as http:
        section("1. Register Alice + Bob")
        alice = await register(http, f"alice-{suffix}@example.com", "Alice")
        bob = await register(http, f"bob-{suffix}@example.com", "Bob")
        await setup_recovery(http, alice["access_token"])
        await setup_recovery(http, bob["access_token"])
        await upload_pubkey(http, alice["access_token"], bytes(alice_priv.public_key))
        await upload_pubkey(http, bob["access_token"], bytes(bob_priv.public_key))
        print("  Both registered + identity keys uploaded")

        section("2. Alice opens 1-on-1 with Bob")
        conv = await create_direct(http, alice["access_token"], bob["user_id"])
        cid = conv["id"]
        devices = await list_devices(http, alice["access_token"], cid)
        device_pubs = {d["device_id"]: b64d(d["public_key"]) for d in devices}
        print(f"  conversation_id={cid}, 2 devices")

        section("3. Alice prepares 'photo' (random bytes), encrypts with AES-GCM")
        original = b"FAKE_JPEG:" + secrets.token_bytes(2048)
        media_key, media_nonce, ciphertext = encrypt_aes_gcm(original)
        print(
            f"  plaintext={len(original)} bytes, ciphertext={len(ciphertext)} bytes "
            f"(includes 16-byte AES-GCM tag)"
        )

        section("4. Alice requests presigned upload URL")
        ticket = await request_upload(
            http, alice["access_token"], "image/jpeg", len(ciphertext)
        )
        print(f"  object_id={ticket['object_id']}")
        print(f"  storage_key={ticket['storage_key']}")
        print(f"  upload_url={ticket['upload_url'][:80]}…")

        section("5. Alice PUTs ciphertext to MinIO via presigned URL")
        upload_resp = await http.put(
            ticket["upload_url"],
            content=ciphertext,
            headers={"Content-Type": "image/jpeg"},
        )
        assert upload_resp.status_code in (200, 204), (
            f"Upload failed: {upload_resp.status_code} {upload_resp.text}"
        )
        print(f"  PUT ok: {upload_resp.status_code}")

        await finalize(http, alice["access_token"], ticket["object_id"])
        print("  Finalize ok")

        section("6. Alice sends descriptor as box-encrypted message via WS")
        descriptor = {
            "object_id": ticket["object_id"],
            "key": b64e(media_key),
            "nonce": b64e(media_nonce),
            "mime": "image/jpeg",
            "filename": "photo.jpg",
            "size": len(original),
        }
        descriptor_bytes = json.dumps(descriptor).encode("utf-8")

    async with (
        websockets.connect(f"{WS_URL}?token={alice['access_token']}") as a_ws,
        websockets.connect(f"{WS_URL}?token={bob['access_token']}") as b_ws,
    ):
        await send_box_message(a_ws, alice_priv, devices, cid, "image", descriptor_bytes)
        bob_msg = await recv_message_from(b_ws, alice["user_id"])
        assert bob_msg["content_type"] == "image"

        section("7. Bob decrypts descriptor, hits /media/{id}/download-url, fetches ciphertext")
        sender_pub = device_pubs[bob_msg["sender_device_id"]]
        descriptor_recovered = json.loads(
            Box(bob_priv, PublicKey(sender_pub))
            .decrypt(b64d(bob_msg["ciphertext"]))
            .decode()
        )
        assert descriptor_recovered == descriptor
        print(f"  Bob recovered descriptor: object_id={descriptor_recovered['object_id']}")

        async with httpx.AsyncClient(timeout=30.0) as http:
            dl_ticket = await request_download(
                http, bob["access_token"], descriptor_recovered["object_id"]
            )
            dl_resp = await http.get(dl_ticket["download_url"])
            dl_resp.raise_for_status()
            downloaded = dl_resp.content
        print(f"  Downloaded {len(downloaded)} bytes from MinIO")
        assert downloaded == ciphertext, "Downloaded ciphertext doesn't match!"

        section("8. Bob decrypts media with key+nonce → original plaintext")
        recovered = decrypt_aes_gcm(
            b64d(descriptor_recovered["key"]),
            b64d(descriptor_recovered["nonce"]),
            downloaded,
        )
        assert recovered == original, "Decrypted bytes don't match original!"
        print(f"  Round-trip success: {len(recovered)} bytes match exactly")

    section("9. DB inspection — message has only ciphertext descriptor, blob in MinIO is ciphertext")
    db = await asyncpg.connect(DB_URL)
    try:
        msg_row = await db.fetchrow(
            """
            SELECT m.content_type, octet_length(e.ciphertext) AS env_bytes
            FROM messages m
            JOIN message_envelopes e ON e.message_id = m.id
            WHERE m.conversation_id = $1 AND m.content_type = 'image'
            ORDER BY m.seq DESC
            LIMIT 1
            """,
            uuid.UUID(cid),
        )
        assert msg_row is not None
        print(
            f"  messages.content_type='{msg_row['content_type']}', "
            f"envelope size={msg_row['env_bytes']} bytes (encrypted descriptor)"
        )

        media_row = await db.fetchrow(
            """
            SELECT mime, encrypted_size, finalized_at, storage_key
            FROM media_objects
            WHERE id = $1
            """,
            uuid.UUID(ticket["object_id"]),
        )
        assert media_row is not None
        print(
            f"  media_objects: mime={media_row['mime']}, size={media_row['encrypted_size']}, "
            f"finalized_at={media_row['finalized_at']}"
        )
        print(f"  storage_key={media_row['storage_key']}")
    finally:
        await db.close()

    print("\nALL CHECKS PASSED")
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    sys.exit(asyncio.run(main()))
