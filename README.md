# Chat

End-to-end encrypted Messenger-style chat application.
Web first → PWA. MLS (RFC 9420) for E2EE, LiveKit for voice/video, FastAPI + Next.js stack.

詳見 [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)。

---

## 先決條件

- Docker Desktop
- Python 3.12（裝 [uv](https://docs.astral.sh/uv/)：`pip install uv` 或官方 installer）
- Node.js 20+（裝 [pnpm](https://pnpm.io/)：`npm i -g pnpm` 或 `corepack enable`）

## 一次性初始設定

```powershell
# 1. 複製環境變數
Copy-Item .env.example .env

# 2. 起基礎設施（postgres / redis / minio / livekit）
docker compose up -d postgres redis minio livekit

# 3. 建立測試資料庫（pytest 用）
docker compose exec postgres psql -U chat -c "CREATE DATABASE chat_test"

# 4. 後端依賴
cd backend
uv sync

# 5. 跑 migration 建表
uv run alembic upgrade head

# 6. 前端依賴
cd ..\frontend
pnpm install
```

## 日常開發

```powershell
# 終端 A — 基礎設施
docker compose up -d postgres redis minio livekit

# 終端 B — 後端 hot reload
cd backend
uv run uvicorn api.main:app --reload --port 8000

# 終端 C — 前端 hot reload
cd frontend
pnpm dev
```

打開 http://localhost:3000。

## 健康檢查

```powershell
curl http://localhost:8000/health   # → {"status":"ok"}
curl http://localhost:3000          # → Next.js 首頁
```

## 服務埠號

| 服務 | 埠 | 用途 |
|------|----|------|
| Frontend (Next.js) | 3000 | Web UI |
| Backend (FastAPI) | 8000 | REST + WebSocket |
| PostgreSQL | 5432 | 主資料庫 |
| Redis | 6379 | presence / pub-sub |
| MinIO API | 9000 | 物件儲存 (S3 相容) |
| MinIO Console | 9001 | 管理介面 (admin: minio / minio12345) |
| LiveKit | 7880 | WebRTC SFU |

## 測試

```powershell
# Backend
cd backend
uv run pytest

# Frontend
cd frontend
pnpm typecheck
pnpm lint
```
