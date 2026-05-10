# Hush · 私語

End-to-end encrypted Messenger-style chat with web + PWA presence.

**Status**: in active development — single-process backend, no horizontal scale yet, no production deploy. Threat model: server should never see plaintext messages or media.

---

## Stack

| Layer | What |
|------|------|
| Backend | FastAPI · asyncpg · Alembic · pydantic-settings · python-jose |
| Frontend | Next.js 15 · React 19 · TypeScript 5.9 · Zustand · Dexie · Serwist (PWA) |
| Infra | PostgreSQL 16 · Redis 7 · MinIO (S3) · LiveKit |
| Crypto | tweetnacl X25519 (per-device envelopes) · AES-256-GCM (media, with conv+object AAD) · BIP-39 + Argon2id (recovery key) |
| Tests | pytest (73) · vitest (34) |

## Security highlights

- **Multi-device fan-out**: each message is encrypted N times, one envelope per recipient device. Server holds only ciphertexts.
- **TOFU pinning** for peer device public keys, with rotation refusal by default.
- **JWT denylist** in Redis — logout revokes the access token immediately, not at expiry.
- **Rate limiting** on `/auth/login`, `/auth/register`, `/auth/refresh`, `/users/search`.
- **Media binding**: AES-GCM AAD ties each ciphertext to `(conversation_id, object_id)` so the server can't replay it elsewhere.
- **Recovery KDF clamp**: client refuses server-supplied params weaker than the pinned baseline.
- **Push notifications are content-free** — service worker hard-codes the body and ignores any text the server sends.
- **Production startup guard**: refuses to boot if any default secret is still in place.

## Prerequisites

- Docker Desktop
- Python 3.12 + [uv](https://docs.astral.sh/uv/)
- Node.js 20+ + pnpm (`npm i -g pnpm` or `corepack enable`)
- (HTTPS dev only) [mkcert](https://github.com/FiloSottile/mkcert)

## One-time setup

```powershell
# 1. Env file
Copy-Item .env.example .env

# 2. Bring up infra
docker compose up -d postgres redis minio livekit

# 3. Test database
docker compose exec postgres psql -U chat -c "CREATE DATABASE chat_test"

# 4. Backend deps + migrations
cd backend
uv sync
uv run alembic upgrade head

# 5. Frontend deps
cd ..\frontend
pnpm install
```

## Daily development (HTTP, localhost only)

```powershell
# Terminal A — infra
docker compose up -d postgres redis minio livekit

# Terminal B — backend
cd backend
uv run uvicorn api.main:app --reload --port 8000

# Terminal C — frontend
cd frontend
pnpm dev
```

Open http://localhost:3000. Web Crypto requires a secure context, so `localhost` works but bare LAN IPs over HTTP do not.

## HTTPS dev (for testing on phone over wifi)

Web Crypto's `crypto.subtle` is undefined on `http://192.168.x.x:3000`. To test on a phone, both servers need TLS.

```powershell
# 1. Install mkcert + local CA (one-time)
winget install FiloSottile.mkcert
mkcert -install

# 2. Find your LAN IP (e.g. 192.168.18.10)
ipconfig | Select-String IPv4

# 3. Generate cert covering localhost + LAN IP
mkdir frontend\certs, backend\certs
mkcert -key-file frontend\certs\key.pem -cert-file frontend\certs\cert.pem `
  localhost 127.0.0.1 ::1 192.168.18.10
copy frontend\certs\*.pem backend\certs\

# 4. Trust the root CA on the phone
mkcert -CAROOT
# transfer rootCA.pem to phone, install as trusted CA
```

Run with HTTPS:

```powershell
# Backend
cd backend
uv run uvicorn api.main:app --reload --host 0.0.0.0 --port 8000 `
  --ssl-keyfile certs\key.pem --ssl-certfile certs\cert.pem

# Frontend
cd frontend
pnpm dev:https
```

Phone visits `https://192.168.18.10:3000`. The frontend derives the API base URL from `window.location`, so the same code path serves PC and phone without env changes.

## Tests

```powershell
# Backend
cd backend
uv run pytest                   # 73 tests
uv run pytest tests/unit -q     # fast subset, no DB

# Frontend
cd frontend
pnpm test                       # 34 vitest tests
pnpm typecheck
```

## API type generation

Pydantic models in `backend/model.py` are the source of truth for HTTP types. The frontend imports them via codegen:

```powershell
cd frontend
pnpm gen-api      # writes types/api.generated.ts
```

Pipeline: `backend/scripts/dump_openapi.py` → OpenAPI 3.1 JSON → `openapi-typescript` → `types/api.generated.ts`. The wrapper `types/api.ts` re-exports stable aliases. Edit Pydantic, run `pnpm gen-api`, and `pnpm typecheck` will surface any drift.

WebSocket frames are not in OpenAPI; their types live in `lib/ws/protocol.ts` (still hand-mirrored against `backend/src/messaging/ws_protocol.py`). Runtime validation at `lib/ws/validate.ts` catches drift at the trust boundary.

## Service ports

| Service | Port | Purpose |
|---------|------|---------|
| Frontend (Next.js) | 3000 | Web UI |
| Backend (FastAPI) | 8000 | REST + WebSocket |
| PostgreSQL | 5432 | primary DB |
| Redis | 6379 | rate limit + JWT denylist (more later) |
| MinIO API | 9000 | object storage (S3-compatible) |
| MinIO Console | 9001 | admin (minio / minio12345) |
| LiveKit | 7880 | WebRTC SFU |

## Project layout

```
backend/
├── api/
│   ├── main.py              # app factory, CORS, lifespan
│   └── routers/             # one router per concern (auth, conversations, ...)
├── src/
│   ├── auth/                # JWT, password hashing, recovery flow
│   ├── conversations/       # membership + recipient device lookup
│   ├── devices/             # device + KeyPackage lifecycle
│   ├── messaging/           # store/fan-out, WS manager, WS protocol
│   ├── media/               # presigned URLs, AAD-bound objects
│   ├── push/                # Web Push (VAPID)
│   ├── security/            # rate limit, JWT denylist, Redis client
│   └── db/models/           # SQLAlchemy 2.0 ORM
├── alembic/versions/
└── tests/{unit,integration}/

frontend/
├── app/                     # Next.js App Router
│   ├── (auth)/              # login / register / recovery
│   ├── (chat)/              # main shell + conversation views
│   └── sw.ts                # service worker (Serwist + Web Push handlers)
├── components/{brand,chat,ui}/
├── lib/
│   ├── api/                 # thin fetch wrappers per backend router
│   ├── chat/                # send/receive pipeline, persistence, hooks
│   ├── crypto/              # tweetnacl + AES-GCM + recovery + TOFU
│   ├── ws/                  # client + protocol + runtime validator
│   └── storage/             # Dexie (IndexedDB)
├── stores/                  # Zustand
└── types/api.{ts,generated.ts}
```

## Health check

```powershell
curl http://localhost:8000/health   # → {"status":"ok"}
curl http://localhost:3000          # → Next.js home
```

## Conventions

Code style and project rules live in [.claude/CLAUDE.md](.claude/CLAUDE.md). Highlights:

- API main only registers routes — business logic lives in `src/`.
- All Pydantic models in `backend/model.py`; centralize, don't duplicate.
- Logger / raise messages on a single line.
- Conventional Commits for all commit messages.

## License

Private project — no license declared. Don't redistribute.
