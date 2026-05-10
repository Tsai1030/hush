"""End-to-end verification of Stage 3 against a running backend.

Simulates two clients (Alice + Bob) doing the full Stage 3 flow:
- register, set up recovery, generate X25519 keypair, upload pub key
- Alice creates conversation with Bob
- Both connect WebSocket
- Alice encrypts + sends, Bob receives + decrypts (and vice versa)
- Alice fetches history via REST, decrypts, prints
- Verifies DB has only ciphertext, never plaintext

Usage (backend must be running on :8000):
    cd backend
    uv run python scripts/verify_stage3.py
"""

from __future__ import annotations

import asyncio
import base64
import json
import secrets
import sys
import uuid
from datetime import UTC, datetime
from pathlib import Path

import asyncpg
import httpx
import websockets
from nacl.public import Box, PrivateKey, PublicKey

API_BASE = "http://localhost:8000"
WS_URL = "ws://localhost:8000/ws"
DB_URL = "postgresql://chat:chat@localhost:5432/chat"


def b64e(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def b64d(s: str) -> bytes:
    return base64.b64decode(s)


def section(title: str) -> None:
    print()
    print(f"=== {title} ===")


async def register(client: httpx.AsyncClient, email: str, name: str) -> dict:
    response = await client.post(
        f"{API_BASE}/auth/register",
        json={
            "email": email,
            "password": "test-password-1234",
            "display_name": name,
            "device_name": f"{name}'s test device",
        },
    )
    response.raise_for_status()
    return response.json()


async def setup_recovery(client: httpx.AsyncClient, token: str) -> None:
    payload = {
        "kdf_salt": b64e(secrets.token_bytes(16)),
        "kdf_params": {
            "algorithm": "argon2id",
            "iterations": 3,
            "memory_kib": 65536,
            "parallelism": 1,
            "key_length": 32,
        },
        "verifier": b64e(secrets.token_bytes(32)),
    }
    response = await client.post(
        f"{API_BASE}/auth/recovery",
        json=payload,
        headers={"Authorization": f"Bearer {token}"},
    )
    response.raise_for_status()


async def upload_pubkey(client: httpx.AsyncClient, token: str, pubkey: bytes) -> None:
    response = await client.post(
        f"{API_BASE}/devices/me/mls-credential",
        json={
            "mls_credential": b64e(pubkey),
            "mls_signature_key_pub": b64e(pubkey),
        },
        headers={"Authorization": f"Bearer {token}"},
    )
    response.raise_for_status()


async def create_conversation(client: httpx.AsyncClient, token: str, peer_user_id: str) -> dict:
    response = await client.post(
        f"{API_BASE}/conversations",
        json={"peer_user_id": peer_user_id},
        headers={"Authorization": f"Bearer {token}"},
    )
    response.raise_for_status()
    return response.json()


async def list_conversation_devices(
    client: httpx.AsyncClient, token: str, conversation_id: str
) -> list[dict]:
    response = await client.get(
        f"{API_BASE}/conversations/{conversation_id}/devices",
        headers={"Authorization": f"Bearer {token}"},
    )
    response.raise_for_status()
    return response.json()


def encrypt_for(my_priv: PrivateKey, peer_pub_bytes: bytes, plaintext: bytes) -> bytes:
    box = Box(my_priv, PublicKey(peer_pub_bytes))
    return bytes(box.encrypt(plaintext))


def decrypt_from(my_priv: PrivateKey, peer_pub_bytes: bytes, envelope: bytes) -> bytes:
    box = Box(my_priv, PublicKey(peer_pub_bytes))
    return box.decrypt(envelope)


async def send_message(
    ws,
    my_priv: PrivateKey,
    devices: list[dict],
    conversation_id: str,
    plaintext: bytes,
) -> str:
    envelopes = []
    for device in devices:
        ciphertext = encrypt_for(my_priv, b64d(device["public_key"]), plaintext)
        envelopes.append(
            {
                "recipient_device_id": device["device_id"],
                "ciphertext": b64e(ciphertext),
            }
        )
    client_msg_id = str(uuid.uuid4())
    await ws.send(
        json.dumps(
            {
                "type": "send",
                "client_msg_id": client_msg_id,
                "conversation_id": conversation_id,
                "content_type": "text",
                "envelopes": envelopes,
                "created_at": datetime.now(UTC).isoformat(),
            }
        )
    )
    return client_msg_id


async def recv_until(ws, expected_type: str, timeout: float = 5.0) -> dict:
    deadline = asyncio.get_event_loop().time() + timeout
    while True:
        remaining = deadline - asyncio.get_event_loop().time()
        if remaining <= 0:
            raise TimeoutError(f"Timed out waiting for {expected_type}")
        raw = await asyncio.wait_for(ws.recv(), timeout=remaining)
        msg = json.loads(raw)
        if msg.get("type") == expected_type:
            return msg


async def recv_message_from(ws, sender_user_id: str, timeout: float = 5.0) -> dict:
    """Wait for a `message` whose sender_user_id matches.

    Skips self-echo envelopes that arrive on a sender's own socket because of
    multi-device fan-out (the sender always encrypts to all devices in the
    conversation, including their own).
    """
    deadline = asyncio.get_event_loop().time() + timeout
    while True:
        remaining = deadline - asyncio.get_event_loop().time()
        if remaining <= 0:
            raise TimeoutError(f"Timed out waiting for message from {sender_user_id}")
        raw = await asyncio.wait_for(ws.recv(), timeout=remaining)
        msg = json.loads(raw)
        if msg.get("type") == "message" and msg.get("sender_user_id") == sender_user_id:
            return msg


async def main() -> int:
    suffix = secrets.token_hex(4)
    alice_email = f"alice-{suffix}@example.com"
    bob_email = f"bob-{suffix}@example.com"
    print(f"Using random emails to avoid conflicts: alice/bob with suffix {suffix}")

    alice_priv = PrivateKey.generate()
    bob_priv = PrivateKey.generate()
    alice_pub = bytes(alice_priv.public_key)
    bob_pub = bytes(bob_priv.public_key)

    async with httpx.AsyncClient(timeout=15.0) as http:
        section("1. Register Alice + Bob")
        alice = await register(http, alice_email, "Alice")
        bob = await register(http, bob_email, "Bob")
        print(f"  Alice: user_id={alice['user_id']}, device_id={alice['device_id']}")
        print(f"  Bob:   user_id={bob['user_id']}, device_id={bob['device_id']}")

        section("2. Setup recovery for both")
        await setup_recovery(http, alice["access_token"])
        await setup_recovery(http, bob["access_token"])
        print("  OK")

        section("3. Upload X25519 public keys")
        await upload_pubkey(http, alice["access_token"], alice_pub)
        await upload_pubkey(http, bob["access_token"], bob_pub)
        print(f"  Alice pubkey: {alice_pub.hex()}")
        print(f"  Bob   pubkey: {bob_pub.hex()}")

        section("4. Alice creates direct conversation with Bob")
        conv = await create_conversation(http, alice["access_token"], bob["user_id"])
        conversation_id = conv["id"]
        print(f"  conversation_id={conversation_id}, members={conv['member_user_ids']}")

        section("5. Both fetch conversation device list")
        alice_devices = await list_conversation_devices(http, alice["access_token"], conversation_id)
        bob_devices = await list_conversation_devices(http, bob["access_token"], conversation_id)
        assert len(alice_devices) == 2, f"Alice should see 2 devices, got {len(alice_devices)}"
        assert len(bob_devices) == 2, f"Bob should see 2 devices, got {len(bob_devices)}"
        device_pubs = {d["device_id"]: b64d(d["public_key"]) for d in alice_devices}
        for d in alice_devices:
            label = "Alice" if d["user_id"] == alice["user_id"] else "Bob"
            print(f"  {label}: device_id={d['device_id']}, pubkey={b64d(d['public_key']).hex()[:16]}…")

    section("6. Open both WebSocket connections")
    alice_ws_url = f"{WS_URL}?token={alice['access_token']}"
    bob_ws_url = f"{WS_URL}?token={bob['access_token']}"
    async with (
        websockets.connect(alice_ws_url) as alice_ws,
        websockets.connect(bob_ws_url) as bob_ws,
    ):
        print("  Both connected")

        section("7. Alice sends 'Hello Bob, this is end-to-end encrypted.'")
        alice_plaintext = "Hello Bob, this is end-to-end encrypted.".encode()
        alice_client_msg_id = await send_message(
            alice_ws, alice_priv, alice_devices, conversation_id, alice_plaintext
        )
        ack = await recv_until(alice_ws, "ack")
        assert ack["client_msg_id"] == alice_client_msg_id
        print(f"  Alice got ack: server_msg_id={ack['server_msg_id']}, seq={ack['seq']}")

        bob_in = await recv_message_from(bob_ws, alice["user_id"])
        sender_pub = device_pubs[bob_in["sender_device_id"]]
        decrypted_a = decrypt_from(bob_priv, sender_pub, b64d(bob_in["ciphertext"]))
        print(f"  Bob received & decrypted: {decrypted_a.decode()!r}")
        assert decrypted_a == alice_plaintext, "Decrypted plaintext mismatch!"

        section("8. Bob replies 'Got it, encrypted on my side too.'")
        bob_plaintext = "Got it, encrypted on my side too.".encode()
        bob_client_msg_id = await send_message(
            bob_ws, bob_priv, bob_devices, conversation_id, bob_plaintext
        )
        ack_b = await recv_until(bob_ws, "ack")
        assert ack_b["client_msg_id"] == bob_client_msg_id
        print(f"  Bob got ack: seq={ack_b['seq']}")

        alice_in = await recv_message_from(alice_ws, bob["user_id"])
        sender_pub_b = device_pubs[alice_in["sender_device_id"]]
        decrypted_b = decrypt_from(alice_priv, sender_pub_b, b64d(alice_in["ciphertext"]))
        print(f"  Alice received & decrypted: {decrypted_b.decode()!r}")
        assert decrypted_b == bob_plaintext

    section("9. After disconnect: Alice fetches history via REST")
    async with httpx.AsyncClient(timeout=15.0) as http:
        history_resp = await http.get(
            f"{API_BASE}/conversations/{conversation_id}/messages",
            headers={"Authorization": f"Bearer {alice['access_token']}"},
        )
        history_resp.raise_for_status()
        history = history_resp.json()
        print(f"  History contains {len(history)} messages (newest first)")
        for h in history:
            sender_pub = device_pubs[h["sender_device_id"]]
            plaintext = decrypt_from(alice_priv, sender_pub, b64d(h["ciphertext"]))
            sender_label = "Alice" if h["sender_user_id"] == alice["user_id"] else "Bob"
            print(f"    seq {h['seq']}: {sender_label} → {plaintext.decode()!r}")
        assert len(history) == 2, f"Expected 2 messages in history, got {len(history)}"

    section("10. DB inspection: server only stores ciphertext")
    db = await asyncpg.connect(DB_URL)
    try:
        message_rows = await db.fetch(
            """
            SELECT seq, sender_user_id, content_type
            FROM messages
            WHERE conversation_id = $1
            ORDER BY seq
            """,
            uuid.UUID(conversation_id),
        )
        print("  messages table (no plaintext column visible):")
        for row in message_rows:
            print(
                f"    seq={row['seq']}  sender={row['sender_user_id']}  "
                f"content_type={row['content_type']!r}"
            )

        envelope_rows = await db.fetch(
            """
            SELECT m.seq, e.recipient_device_id, octet_length(e.ciphertext) AS bytes,
                   encode(e.ciphertext, 'hex') AS hex_preview
            FROM message_envelopes e
            JOIN messages m ON m.id = e.message_id
            WHERE m.conversation_id = $1
            ORDER BY m.seq, e.recipient_device_id
            """,
            uuid.UUID(conversation_id),
        )
        print(f"\n  message_envelopes ({len(envelope_rows)} rows — 2 messages × 2 devices):")
        for row in envelope_rows:
            preview = row["hex_preview"][:32] + "…"
            print(
                f"    seq={row['seq']}  recipient_device={row['recipient_device_id']}  "
                f"bytes={row['bytes']}  ciphertext={preview}"
            )

        # Sanity: server can't see "Hello" or "Got it" anywhere in messages/envelopes
        leak_check = await db.fetchval(
            """
            SELECT COUNT(*)
            FROM message_envelopes e
            JOIN messages m ON m.id = e.message_id
            WHERE m.conversation_id = $1
              AND (
                position('Hello'::bytea IN e.ciphertext) > 0
                OR position('Got it'::bytea IN e.ciphertext) > 0
              )
            """,
            uuid.UUID(conversation_id),
        )
        assert leak_check == 0, "Plaintext fragment found in DB ciphertext column!"
        print("\n  Plaintext leak check: PASS (no 'Hello' / 'Got it' in any ciphertext blob)")
    finally:
        await db.close()

    print("\nALL CHECKS PASSED")
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    sys.exit(asyncio.run(main()))
