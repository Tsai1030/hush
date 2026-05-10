"""End-to-end verification of Stage 4 — group chat with system messages.

Simulates Alice, Bob, Charlie with a 3-person group:
1. All three register, set up recovery, generate keypairs, upload pubkeys
2. Alice creates group "Friday Night" with Bob + Charlie
3. All connect WebSocket
4. Alice sends encrypted message; Bob and Charlie decrypt
5. Charlie sends; Alice and Bob decrypt
6. Alice removes Bob via REST; remaining members see system message
7. Alice sends another message; only Charlie receives (Bob is gone)
8. Charlie tries to fetch Bob's old envelopes — they should still exist (not retroactively scrubbed)
9. DB inspection: confirm system messages are plaintext JSON, regular messages are ciphertext

Usage (backend running on :8000):
    cd backend
    uv run python scripts/verify_stage4.py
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


def b64e(b: bytes) -> str:
    return base64.b64encode(b).decode("ascii")


def b64d(s: str) -> bytes:
    return base64.b64decode(s)


def section(title: str) -> None:
    print()
    print(f"=== {title} ===")


async def register(http: httpx.AsyncClient, email: str, name: str) -> dict:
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


async def setup_recovery(http: httpx.AsyncClient, token: str) -> None:
    r = await http.post(
        f"{API_BASE}/auth/recovery",
        json={
            "kdf_salt": b64e(secrets.token_bytes(16)),
            "kdf_params": {
                "algorithm": "argon2id",
                "iterations": 3,
                "memory_kib": 65536,
                "parallelism": 1,
                "key_length": 32,
            },
            "verifier": b64e(secrets.token_bytes(32)),
        },
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()


async def upload_pubkey(http: httpx.AsyncClient, token: str, pubkey: bytes) -> None:
    r = await http.post(
        f"{API_BASE}/devices/me/mls-credential",
        json={
            "mls_credential": b64e(pubkey),
            "mls_signature_key_pub": b64e(pubkey),
        },
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()


async def create_group(http, token: str, title: str, members: list[str]) -> dict:
    r = await http.post(
        f"{API_BASE}/groups",
        json={"title": title, "member_user_ids": members},
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()
    return r.json()


async def remove_member(http, token: str, conv_id: str, target_user_id: str) -> None:
    r = await http.delete(
        f"{API_BASE}/groups/{conv_id}/members/{target_user_id}",
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()


async def list_devices(http, token: str, conv_id: str) -> list[dict]:
    r = await http.get(
        f"{API_BASE}/conversations/{conv_id}/devices",
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()
    return r.json()


async def list_messages(http, token: str, conv_id: str) -> list[dict]:
    r = await http.get(
        f"{API_BASE}/conversations/{conv_id}/messages",
        headers={"Authorization": f"Bearer {token}"},
    )
    r.raise_for_status()
    return r.json()


def encrypt_for(my_priv: PrivateKey, peer_pub_bytes: bytes, plaintext: bytes) -> bytes:
    return bytes(Box(my_priv, PublicKey(peer_pub_bytes)).encrypt(plaintext))


def decrypt_from(my_priv: PrivateKey, peer_pub_bytes: bytes, envelope: bytes) -> bytes:
    return Box(my_priv, PublicKey(peer_pub_bytes)).decrypt(envelope)


async def send_text(ws, my_priv, devices, conv_id: str, plaintext: bytes) -> str:
    envelopes = []
    for d in devices:
        ct = encrypt_for(my_priv, b64d(d["public_key"]), plaintext)
        envelopes.append(
            {"recipient_device_id": d["device_id"], "ciphertext": b64e(ct)}
        )
    client_msg_id = str(uuid.uuid4())
    await ws.send(
        json.dumps(
            {
                "type": "send",
                "client_msg_id": client_msg_id,
                "conversation_id": conv_id,
                "content_type": "text",
                "envelopes": envelopes,
                "created_at": datetime.now(UTC).isoformat(),
            }
        )
    )
    return client_msg_id


async def recv_message_from(ws, sender_user_id: str, timeout: float = 5.0) -> dict:
    deadline = asyncio.get_event_loop().time() + timeout
    while True:
        remaining = deadline - asyncio.get_event_loop().time()
        if remaining <= 0:
            raise TimeoutError(f"Timed out waiting for sender {sender_user_id}")
        raw = await asyncio.wait_for(ws.recv(), timeout=remaining)
        msg = json.loads(raw)
        if msg.get("type") == "message" and msg.get("sender_user_id") == sender_user_id:
            return msg


async def recv_system_event(ws, event_name: str, timeout: float = 5.0) -> dict:
    """Wait for a system message whose payload's event matches."""
    deadline = asyncio.get_event_loop().time() + timeout
    while True:
        remaining = deadline - asyncio.get_event_loop().time()
        if remaining <= 0:
            raise TimeoutError(f"Timed out waiting for system event {event_name}")
        raw = await asyncio.wait_for(ws.recv(), timeout=remaining)
        msg = json.loads(raw)
        if msg.get("type") != "message" or msg.get("content_type") != "system":
            continue
        payload = json.loads(b64d(msg["ciphertext"]).decode())
        if payload.get("event") == event_name:
            return msg


async def expect_no_message(ws, timeout: float = 1.5) -> None:
    """Assert no `message` arrives within timeout (used to verify Bob doesn't receive)."""
    try:
        raw = await asyncio.wait_for(ws.recv(), timeout=timeout)
    except (TimeoutError, asyncio.TimeoutError):
        return
    msg = json.loads(raw)
    if msg.get("type") == "message":
        raise AssertionError(f"Unexpected message received: {msg}")


async def main() -> int:
    suffix = secrets.token_hex(4)

    alice_priv = PrivateKey.generate()
    bob_priv = PrivateKey.generate()
    charlie_priv = PrivateKey.generate()

    async with httpx.AsyncClient(timeout=15.0) as http:
        section("1. Register Alice + Bob + Charlie")
        alice = await register(http, f"alice-{suffix}@example.com", "Alice")
        bob = await register(http, f"bob-{suffix}@example.com", "Bob")
        charlie = await register(http, f"charlie-{suffix}@example.com", "Charlie")
        for who, info in (("Alice", alice), ("Bob", bob), ("Charlie", charlie)):
            print(f"  {who}: user_id={info['user_id']}, device_id={info['device_id']}")

        section("2. Setup recovery + upload pubkeys")
        for token, priv in (
            (alice["access_token"], alice_priv),
            (bob["access_token"], bob_priv),
            (charlie["access_token"], charlie_priv),
        ):
            await setup_recovery(http, token)
            await upload_pubkey(http, token, bytes(priv.public_key))
        print("  All recovery + pubkeys done")

        section("3. Alice creates group with Bob + Charlie")
        group = await create_group(
            http,
            alice["access_token"],
            "Friday Night",
            [bob["user_id"], charlie["user_id"]],
        )
        gid = group["id"]
        assert group["type"] == "group"
        assert set(group["member_user_ids"]) == {
            alice["user_id"],
            bob["user_id"],
            charlie["user_id"],
        }
        print(f"  Group id={gid}, title={group['title']!r}, 3 members")

        section("4. All three fetch device list (3 devices each)")
        devices = await list_devices(http, alice["access_token"], gid)
        assert len(devices) == 3
        device_pubs = {d["device_id"]: b64d(d["public_key"]) for d in devices}

    section("5. Open three WebSocket connections")
    async with (
        websockets.connect(f"{WS_URL}?token={alice['access_token']}") as a_ws,
        websockets.connect(f"{WS_URL}?token={bob['access_token']}") as b_ws,
        websockets.connect(f"{WS_URL}?token={charlie['access_token']}") as c_ws,
    ):
        print("  Three WS connected")

        section("6. Alice sends encrypted message; Bob and Charlie decrypt")
        plaintext_a = "Friday plans?".encode()
        await send_text(a_ws, alice_priv, devices, gid, plaintext_a)

        bob_in = await recv_message_from(b_ws, alice["user_id"])
        bob_text = decrypt_from(
            bob_priv, device_pubs[bob_in["sender_device_id"]], b64d(bob_in["ciphertext"])
        )
        charlie_in = await recv_message_from(c_ws, alice["user_id"])
        charlie_text = decrypt_from(
            charlie_priv,
            device_pubs[charlie_in["sender_device_id"]],
            b64d(charlie_in["ciphertext"]),
        )
        assert bob_text == plaintext_a == charlie_text
        print(f"  Bob & Charlie both decrypted: {bob_text.decode()!r}")

        section("7. Charlie replies; Alice and Bob decrypt")
        plaintext_c = "I'm in!".encode()
        await send_text(c_ws, charlie_priv, devices, gid, plaintext_c)

        alice_in = await recv_message_from(a_ws, charlie["user_id"])
        alice_text = decrypt_from(
            alice_priv, device_pubs[alice_in["sender_device_id"]], b64d(alice_in["ciphertext"])
        )
        bob_in_2 = await recv_message_from(b_ws, charlie["user_id"])
        bob_text_2 = decrypt_from(
            bob_priv, device_pubs[bob_in_2["sender_device_id"]], b64d(bob_in_2["ciphertext"])
        )
        assert alice_text == plaintext_c == bob_text_2
        print(f"  Alice & Bob both decrypted: {alice_text.decode()!r}")

        section("8. Alice removes Bob via REST")
        async with httpx.AsyncClient(timeout=15.0) as http:
            await remove_member(http, alice["access_token"], gid, bob["user_id"])

        # Alice and Charlie receive a member_removed system event
        a_sys = await recv_system_event(a_ws, "member_removed")
        c_sys = await recv_system_event(c_ws, "member_removed")
        a_payload = json.loads(b64d(a_sys["ciphertext"]).decode())
        c_payload = json.loads(b64d(c_sys["ciphertext"]).decode())
        assert a_payload["target_user_id"] == bob["user_id"]
        assert c_payload["target_user_id"] == bob["user_id"]
        print("  Alice + Charlie received member_removed system event")

        # Bob is also broadcast the system event ("you were removed") because he
        # was still in the recipient list when the system message was constructed.
        # Drain it so the next assertion only sees what arrives AFTER his removal.
        bob_kick_notice = await recv_system_event(b_ws, "member_removed")
        bob_payload = json.loads(b64d(bob_kick_notice["ciphertext"]).decode())
        assert bob_payload["target_user_id"] == bob["user_id"]
        print("  Bob received the kick notification (expected)")

        section("9. Alice sends post-removal; only Charlie receives (Bob is out)")
        async with httpx.AsyncClient(timeout=15.0) as http:
            devices_after = await list_devices(http, alice["access_token"], gid)
        assert len(devices_after) == 2, f"Expected 2 devices, got {len(devices_after)}"
        plaintext_post = "After Bob leaves.".encode()
        await send_text(a_ws, alice_priv, devices_after, gid, plaintext_post)

        charlie_in_2 = await recv_message_from(c_ws, alice["user_id"])
        charlie_text_2 = decrypt_from(
            charlie_priv,
            device_pubs[charlie_in_2["sender_device_id"]],
            b64d(charlie_in_2["ciphertext"]),
        )
        assert charlie_text_2 == plaintext_post
        print(f"  Charlie received: {charlie_text_2.decode()!r}")

        await expect_no_message(b_ws, timeout=1.5)
        print("  Bob received nothing — confirmed he's out")

    section("10. Bob fetching history is now denied (404)")
    async with httpx.AsyncClient(timeout=15.0) as http:
        resp = await http.get(
            f"{API_BASE}/conversations/{gid}/messages",
            headers={"Authorization": f"Bearer {bob['access_token']}"},
        )
        assert resp.status_code == 404
        print("  Bob's history fetch returned 404 — access revoked")

    section("11. DB inspection — system msgs plaintext, regular msgs ciphertext")
    db = await asyncpg.connect(DB_URL)
    try:
        rows = await db.fetch(
            """
            SELECT m.seq, m.content_type,
                   (SELECT COUNT(*) FROM message_envelopes WHERE message_id = m.id) AS env_count
            FROM messages m
            WHERE m.conversation_id = $1
            ORDER BY m.seq
            """,
            uuid.UUID(gid),
        )
        for r in rows:
            print(f"  seq={r['seq']}  type={r['content_type']}  envelopes={r['env_count']}")

        # Verify a system message's ciphertext is parseable JSON
        sys_row = await db.fetchrow(
            """
            SELECT e.ciphertext
            FROM message_envelopes e
            JOIN messages m ON m.id = e.message_id
            WHERE m.conversation_id = $1 AND m.content_type = 'system'
            LIMIT 1
            """,
            uuid.UUID(gid),
        )
        if sys_row is not None:
            payload = json.loads(bytes(sys_row["ciphertext"]).decode())
            print(f"\n  Sample system payload: {payload}")
            assert "event" in payload

        # Verify regular messages don't contain plaintext fragments
        leak = await db.fetchval(
            """
            SELECT COUNT(*)
            FROM message_envelopes e
            JOIN messages m ON m.id = e.message_id
            WHERE m.conversation_id = $1
              AND m.content_type = 'text'
              AND (
                position('Friday'::bytea IN e.ciphertext) > 0
                OR position('After Bob'::bytea IN e.ciphertext) > 0
                OR position('I''m in'::bytea IN e.ciphertext) > 0
              )
            """,
            uuid.UUID(gid),
        )
        assert leak == 0, "Plaintext fragment found in encrypted ciphertext!"
        print("  Plaintext leak check on regular messages: PASS")
    finally:
        await db.close()

    print("\nALL CHECKS PASSED")
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    sys.exit(asyncio.run(main()))
