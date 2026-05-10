# Messenger-like 聊天應用 — 實作計畫書

> **版本**：v1.0
> **建立日期**：2026-05-09
> **目標**：以 Web 為主、PWA 上架的 Messenger 風格聊天應用

---

## 1. 技術堆疊（鎖定）

| 層級 | 技術 | 備註 |
|------|------|------|
| 前端 | Next.js 14 (App Router) + TypeScript + Tailwind + shadcn/ui | 套件管理：pnpm |
| 前端狀態 | Zustand + TanStack Query | 簡潔不過度設計 |
| 前端儲存 | IndexedDB (Dexie) | 訊息本地快取、離線可用 |
| E2EE | @openmls/openmls (WASM)，MLS RFC 9420 | 1-on-1 與群組統一協議 |
| 即時 | 原生 WebSocket | 客製 protocol |
| 視訊/語音 | LiveKit Server + livekit-client | 自架 SFU |
| 後端 | FastAPI + SQLAlchemy 2.0 async + Pydantic v2 | 套件管理：uv |
| Migration | Alembic | |
| Auth | 自製 JWT（access 15min + refresh 30day）| HttpOnly cookie |
| DB | PostgreSQL 16 | |
| Cache / Pub-Sub | Redis 7 | presence、跨實例廣播 |
| 物件儲存 | MinIO（S3 相容，本地） | 未來可換 R2 |
| 部署 | Docker Compose（本地）| 各服務獨立 container |
| PWA | Serwist | service worker、離線、推播 |

---

## 2. 目錄結構

```
chat/
├── docker-compose.yml
├── .env.example
├── .gitignore
├── README.md
├── IMPLEMENTATION_PLAN.md
│
├── backend/
│   ├── pyproject.toml             # uv 管理
│   ├── .python-version            # 3.12
│   ├── Dockerfile
│   ├── alembic.ini
│   ├── alembic/
│   │   └── versions/
│   ├── api/
│   │   ├── main.py                # 僅初始化、middleware、路由註冊
│   │   └── routers/
│   │       ├── auth.py
│   │       ├── users.py
│   │       ├── devices.py         # MLS KeyPackage 上傳/分發
│   │       ├── conversations.py
│   │       ├── groups.py
│   │       ├── mls.py             # MLS Welcome / Commit
│   │       ├── messages.py
│   │       ├── media.py           # MinIO presigned URL
│   │       ├── livekit.py
│   │       └── ws.py              # WebSocket endpoint（封裝獨立，未來可抽 Go）
│   ├── src/
│   │   ├── auth/
│   │   │   ├── jwt_service.py
│   │   │   ├── password_service.py
│   │   │   └── recovery_service.py
│   │   ├── messaging/
│   │   │   ├── ws_manager.py      # 連線池
│   │   │   ├── ws_protocol.py     # 訊息格式定義
│   │   │   ├── message_service.py
│   │   │   ├── delivery_service.py
│   │   │   └── presence_service.py
│   │   ├── mls/
│   │   │   ├── key_package_service.py
│   │   │   ├── group_state_service.py
│   │   │   └── welcome_service.py
│   │   ├── conversations/
│   │   │   └── conversation_service.py
│   │   ├── groups/
│   │   │   ├── group_service.py
│   │   │   └── membership_service.py
│   │   ├── media/
│   │   │   └── upload_service.py
│   │   ├── livekit/
│   │   │   └── token_service.py
│   │   └── db/
│   │       ├── session.py
│   │       └── models/            # SQLAlchemy ORM 類別
│   ├── utils/
│   │   ├── ids.py                 # UUIDv7
│   │   ├── time.py
│   │   └── crypto.py              # KDF / HMAC helpers
│   ├── model.py                   # Pydantic 統一請求/回應模型
│   ├── prompts.py                 # 預留（系統訊息模板）
│   └── tests/
│       ├── unit/
│       └── integration/
│
├── frontend/
│   ├── package.json
│   ├── pnpm-lock.yaml
│   ├── next.config.mjs
│   ├── tsconfig.json
│   ├── tailwind.config.ts
│   ├── public/
│   │   ├── manifest.json
│   │   └── icons/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── (auth)/
│   │   │   ├── login/page.tsx
│   │   │   ├── register/page.tsx
│   │   │   └── recovery/page.tsx
│   │   └── (chat)/
│   │       ├── layout.tsx
│   │       ├── page.tsx               # 對話列表
│   │       ├── conversations/[id]/page.tsx
│   │       ├── new-group/page.tsx
│   │       └── settings/page.tsx
│   ├── components/
│   │   ├── chat/
│   │   │   ├── message-list.tsx
│   │   │   ├── message-bubble.tsx
│   │   │   ├── composer.tsx
│   │   │   ├── typing-indicator.tsx
│   │   │   └── read-receipt.tsx
│   │   ├── group/
│   │   ├── media/
│   │   │   ├── image-uploader.tsx
│   │   │   ├── camera-capture.tsx
│   │   │   ├── voice-recorder.tsx
│   │   │   ├── sticker-picker.tsx
│   │   │   └── file-attachment.tsx
│   │   ├── call/
│   │   │   ├── call-overlay.tsx
│   │   │   └── livekit-room.tsx
│   │   └── ui/                       # shadcn/ui
│   ├── lib/
│   │   ├── api/                      # REST client（fetch wrapper）
│   │   ├── ws/                       # WebSocket client + reconnect
│   │   ├── mls/                      # @openmls 封裝
│   │   ├── storage/                  # IndexedDB (Dexie schema)
│   │   ├── crypto/                   # Web Crypto helpers
│   │   └── livekit/
│   ├── stores/                       # Zustand
│   │   ├── auth-store.ts
│   │   ├── conversation-store.ts
│   │   └── presence-store.ts
│   ├── hooks/
│   ├── utils/
│   └── types/
│
└── infra/
    ├── postgres/init.sql
    ├── livekit/livekit.yaml
    └── minio/policies.json
```

**架構紀律**：
- `api/main.py` 只放 endpoint 註冊與初始化，不寫任何業務邏輯
- 所有資料模型集中在 `model.py`，禁止重複定義
- WebSocket 邏輯全部封裝在 `src/messaging/`，未來抽離 Go gateway 無痛
- E2EE 操作只在客戶端 `frontend/lib/mls/`，伺服器零明文

---

## 3. Docker Compose 服務

```yaml
services:
  postgres:    # :5432  - 主資料庫
  redis:       # :6379  - presence / pub-sub
  minio:       # :9000  - S3 相容物件儲存（密文 blob）
  livekit:     # :7880  - WebRTC SFU
  backend:     # :8000  - FastAPI（dev hot reload）
  frontend:    # :3000  - Next.js（dev hot reload）
```

開發模式：基礎設施跑 Docker、前後端跑主機（hot reload 快）；
整合測試模式：全部跑 Docker。

---

## 4. PostgreSQL Schema 摘要

```sql
users (
  id UUID PK, email UNIQUE, password_hash,
  display_name, avatar_url,
  recovery_kdf_salt, recovery_kdf_params JSONB,
  created_at, updated_at
)

devices (
  id UUID PK, user_id FK,
  device_name, mls_credential BYTEA,        -- MLS Credential
  mls_signature_key_pub BYTEA,
  last_seen_at, created_at
)

key_packages (
  id UUID PK, device_id FK,
  key_package BYTEA,                         -- MLS KeyPackage 序列化
  used BOOL DEFAULT FALSE,
  created_at,
  INDEX (device_id, used)
)

conversations (
  id UUID PK,
  type ENUM('direct','group'),
  title, avatar_url,                         -- group only
  created_at, updated_at
)

conversation_members (
  conversation_id FK, user_id FK,
  role ENUM('admin','member'),
  joined_at, muted_until,
  PRIMARY KEY (conversation_id, user_id)
)

mls_groups (
  conversation_id PK FK,
  mls_group_id BYTEA UNIQUE,
  current_epoch BIGINT,
  ratchet_tree_blob BYTEA,                   -- 公開部分（OpenMLS 可重建）
  created_at, updated_at
)

mls_welcomes (
  id UUID PK,
  target_device_id FK, mls_group_id BYTEA,
  welcome_blob BYTEA,
  created_at,
  INDEX (target_device_id)
)

messages (
  id UUID PK (UUIDv7 → 自然排序),
  conversation_id FK,
  sender_user_id FK, sender_device_id FK,
  ciphertext BYTEA,                          -- MLS application message
  content_type VARCHAR,                      -- 'text'/'image'/'audio'/'video'/'sticker'/'file'/'system'
  server_received_at,
  INDEX (conversation_id, id DESC)
)

message_receipts (
  message_id FK, user_id FK,
  status ENUM('delivered','read'),
  updated_at,
  PRIMARY KEY (message_id, user_id)
)

media_objects (
  id UUID PK, owner_user_id FK,
  storage_key VARCHAR,                       -- MinIO object key
  encrypted_size BIGINT, content_type,
  created_at
)

recovery_backups (
  user_id PK FK,
  encrypted_blob BYTEA,                      -- 訊息歷史加密備份
  version INT, updated_at
)
```

---

## 5. API 路由總覽

### REST

| Method | Path | 用途 |
|--------|------|------|
| POST | `/auth/register` | 註冊 |
| POST | `/auth/login` | 登入（回 access + 設定 refresh cookie） |
| POST | `/auth/refresh` | 換 token |
| POST | `/auth/logout` | 登出 |
| POST | `/auth/recovery/setup` | 設定 24 字 recovery phrase |
| POST | `/auth/recovery/restore` | 還原訊息歷史 |
| GET | `/users/me` | 自己資料 |
| PATCH | `/users/me` | 更新 |
| GET | `/users/search` | 搜尋使用者 |
| GET | `/devices` | 我的裝置列表 |
| POST | `/devices` | 註冊新裝置（上傳 identity key） |
| DELETE | `/devices/{id}` | 撤銷裝置 |
| POST | `/devices/key-packages` | 補充 KeyPackage |
| GET | `/devices/{id}/key-package` | 取對方一個 KeyPackage |
| GET | `/conversations` | 對話列表 |
| POST | `/conversations` | 開 1-on-1 |
| GET | `/conversations/{id}/messages` | 取歷史（分頁） |
| POST | `/groups` | 建群組 |
| POST | `/groups/{id}/members` | 邀請（產 MLS Welcome） |
| DELETE | `/groups/{id}/members/{user_id}` | 踢人 |
| POST | `/mls/groups/{id}/commit` | 上傳 MLS Commit |
| GET | `/mls/welcomes` | 領取待處理 Welcome |
| POST | `/media/presigned-upload` | 取得上傳 URL |
| GET | `/media/{id}/presigned-download` | 取下載 URL |
| POST | `/calls/{conversation_id}/token` | 取 LiveKit token |
| GET | `/health` | 健康檢查 |

### WebSocket（單一端點 `/ws?token=<jwt>`）

**Client → Server**

```ts
{ type: "ping" }
{ type: "send_message", conversation_id, ciphertext, content_type, client_msg_id }
{ type: "read_receipt", conversation_id, message_id }
{ type: "typing", conversation_id, is_typing }
{ type: "presence", status: "online" | "away" }
```

**Server → Client**

```ts
{ type: "pong" }
{ type: "message", message: {...} }
{ type: "message_ack", client_msg_id, server_msg_id }
{ type: "read_receipt", message_id, user_id }
{ type: "typing", conversation_id, user_id, is_typing }
{ type: "presence_update", user_id, status }
{ type: "mls_welcome", group_id, welcome_blob }
{ type: "mls_commit", group_id, commit_blob, sender_device_id }
{ type: "call_invite", conversation_id, livekit_room, caller_id }
```

---

## 6. MLS E2EE 流程

### 裝置註冊

```
Client                                   Server
  | 產生 identity keypair (Ed25519)         |
  | 產生 N 個 KeyPackage                    |
  |  POST /devices  ──────────────────────► |
  |   { identity_pub, key_packages[] }      |  存入 devices + key_packages
  | ◄──────────  device_id                  |
```

### 建立 1-on-1 對話

```
Alice                                    Server                              Bob
  | POST /conversations  ───────────────► |
  | ◄── conversation_id                   |
  | GET /devices/{bob_id}/key-package ──► |  挑一個未用的回傳
  | ◄── KeyPackage                        |
  | OpenMLS: 建立 group, add Bob          |
  |   → commit + welcome                  |
  | POST /mls/groups/{id}/commit ────────►|
  |    { commit, welcome }                |  存 mls_groups + mls_welcomes
  |                                       |  推 WS: mls_welcome ──────────►|
  |                                       |                       OpenMLS: process welcome
  | ◄══════════════ 開始送密文 ═══════════════════════════════════════════►|
```

### 群組新增成員

```
Admin: 取對方 KeyPackage → MLS Add proposal + Commit → 對所有現存裝置推 commit、對新裝置推 welcome
所有 member 同步 advance epoch
```

### 訊息傳送

```
Sender                                   Server                              Receivers
  | MLS encrypt(plaintext)                |
  | WS: send_message                ─────►|
  |                                       |  存 messages 表（密文）
  |                                       |  WS broadcast 給所有 member 的所有裝置 ─►
  | ◄── message_ack                       |
                                                                              | MLS decrypt
                                                                              | 顯示
```

### Recovery（多裝置同步）

```
首次登入：
  client 產 24 字 recovery phrase（BIP-39）
  → derive recovery key (Argon2id)
  → 加密目前所有訊息歷史 → 上傳 server (recovery_backups)

換裝置：
  使用者輸入 recovery phrase
  → 從 server 抓 encrypted_blob
  → 客戶端解密 → 還原 IndexedDB
  注意：未來新訊息仍須由其他在線裝置補送（透過裝置 key sync）
```

---

## 7. Stage List（實作順序）

> 每個 stage 完成都要能 demo、要有測試、要 commit。
> 慣例：完成後在本檔案把 Status 改為 Complete。

---

### Stage 1：環境建置與骨架

**Goal**：所有服務能 `docker compose up` 跑起來，前後端各自顯示 Hello。
**Status**：Complete

**包含**：
- `docker-compose.yml`（postgres/redis/minio/livekit）
- backend：uv init、FastAPI 最小 app、`/health` endpoint、Alembic 設定
- frontend：`pnpm create next-app`、Tailwind、shadcn/ui 安裝、`/` Hello 頁
- `.env.example`、README 環境啟動步驟

**Success Criteria**：
- `docker compose up -d` 全部健康
- `curl localhost:8000/health` 回 200
- `localhost:3000` 顯示首頁

**Tests**：
- backend：pytest 可跑、`/health` 整合測試
- frontend：vitest 設定可跑

---

### Stage 2：認證與裝置註冊

**Goal**：使用者能註冊、登入、設定 24 字 recovery phrase，並完成「裝置」概念。
**Status**：Complete（後端 32/32 測試通過、前端 typecheck + build 綠燈，待手動 UI 驗證）

**包含**：
- `users` / `devices` / `key_packages` / `recovery_backups` migration
- `/auth/*` 全套（含 refresh cookie、登出 token blacklist via Redis）
- `/devices`、`/devices/key-packages` API（先存 dummy bytes，下一階段才接 MLS）
- frontend：登入/註冊頁、recovery phrase 顯示頁（強制使用者抄寫）
- IndexedDB schema 初始化、Zustand auth store

**Success Criteria**：
- 註冊→登入→拿到 access token→打受保護 endpoint 成功
- recovery phrase 產生、顯示、要求二次輸入確認
- 多裝置登入時每個裝置取得獨立 device_id

**Tests**：
- 單元：JWT 簽發/驗證、Argon2id 密碼雜湊、recovery phrase 產生與驗證
- 整合：完整 register→login→/users/me 流程

---

### Stage 3：1-on-1 文字聊天（E2EE via NaCl/X25519）

**Goal**：兩個使用者能用兩個瀏覽器互傳加密文字訊息，重整後歷史仍在。
**Status**：In Progress（程式碼完成，待手動驗證雙瀏覽器互傳）

**E2EE 協議調整**：原計畫的 `@openmls/openmls` 在 npm 不存在；確認可用方案後改為 **tweetnacl (X25519 + Salsa20-Poly1305)** 多裝置 fan-out，介面化在 `lib/crypto/` 與 `src/messaging/`，未來可平移到 MLS（Wire core-crypto）。

**包含**：
- `conversations` / `conversation_members` / `mls_groups` / `mls_welcomes` / `messages` / `message_receipts` migration
- frontend：整合 `@openmls/openmls` WASM、實作 KeyPackage 產生、Welcome 處理、Commit 處理
- `/conversations` REST、`/mls/*` REST
- WebSocket：連線、send_message、message ack、broadcast
- 訊息持久化：server 存密文、client 存 IndexedDB（解密後）
- 已讀回條、輸入中提示
- UI：對話列表、聊天視窗、訊息氣泡、composer

**Success Criteria**：
- A、B 兩個帳號能對聊
- 訊息是真實 E2EE（DB 裡看得到只有密文）
- 重整網頁訊息歷史不丟
- WS 斷線自動重連，未送出訊息有 retry

**Tests**：
- 單元：MLS encrypt/decrypt round-trip、WS protocol parser
- 整合：完整 send→receive→read 流程
- E2EE 驗證測試：直接讀 DB 確認沒有明文

---

### Stage 4：群組聊天

**Goal**：建群組、邀請、踢人、群組訊息全 E2EE。
**Status**：Complete（後端 50/50 + 群組 8/8 整合測試、`scripts/verify_stage4.py` 11/11 端對端通過、前端 typecheck + build 綠燈）

**設計重點**：
- 群組訊息加密複用 1-on-1 fan-out 設計：對 N 個成員裝置各自加密一份
- 系統事件（建立 / 加成員 / 移除 / 改名）由 server 寫成 `content_type='system'` 的訊息，ciphertext 欄位放 plaintext JSON（會員變更非機密）
- 移除成員：先 emit 系統訊息 → 再刪 membership，被踢者最後一次收到「你被移除」通知
- 前向保密：新成員看不到加入前的訊息（沒有他/她的 envelope）；被踢者看不到後續訊息（不在 list_recipient_devices 結果裡）

**包含**：
- 群組建立 UI、成員管理 UI
- `/groups` API、MLS Add/Remove proposal + Commit 流程
- 「群組事件訊息」（XX 加入了群組）以 system content_type 寫入
- 多人同時送訊息的 epoch 衝突處理（OpenMLS 內建 ordering，但 server 要排他鎖 commit）

**Success Criteria**：
- 3 人以上群組可正常聊天
- 新成員加入後看不到加入前的訊息（forward secrecy 正確）
- 被踢成員無法再解密新訊息

**Tests**：
- 整合：建群、邀請、訊息、踢人、確認被踢者收不到後續密文
- 並發：兩人同時 commit 的競爭條件

---

### Stage 5：多媒體訊息

**Goal**：照片、拍照、貼圖、語音訊息、影片、檔案傳輸。
**Status**：Complete（後端 57/57 + 7 個媒體 endpoint 整合測試 + `verify_stage5.py` 9/9 端對端通過、前端 typecheck + build 綠燈）

**設計重點**：
- 每個檔案用獨立 AES-256-GCM 金鑰加密上傳到 MinIO
- 金鑰 + nonce + object_id + filename + mime + size 包成 JSON descriptor，透過 X25519 fan-out 加密分送給每位收件裝置
- MinIO 使用 presigned PUT/GET URL（10 分鐘有效），客戶端瀏覽器直接 PUT/GET，不過 backend 中繼
- 貼圖：8 個內建 SVG 在 `/public/stickers/`，公開資產，訊息只送 `sticker_id` 加密 reference
- 媒體 bubble 是 lazy decrypt：開啟對話不會立刻下載，圖片/影片進入畫面才取下載 URL → 下載 → 解密 → 顯示
- 檔案上限 32 MiB encrypted

**包含**：
- 客戶端：用 Web Crypto AES-GCM 加密檔案 → 上傳 MinIO（presigned URL）→ 訊息 ciphertext 內含金鑰與物件 key
- `/media/presigned-*` API（MinIO SDK）
- 元件：
  - `image-uploader.tsx`（縮圖、壓縮）
  - `camera-capture.tsx`（getUserMedia）
  - `voice-recorder.tsx`（MediaRecorder API、波形顯示）
  - `sticker-picker.tsx`（內建貼圖包，貼圖本身為公開資產）
  - `file-attachment.tsx`
- 媒體解密與 blob URL 顯示

**Success Criteria**：
- 五種媒體都能傳/收/顯示
- MinIO 內物件全部是密文（直接下載打不開）
- 大檔有上傳進度條、可取消

**Tests**：
- 單元：檔案加解密 round-trip
- 整合：上傳→下載→解密流程

---

### Stage 6：語音 / 視訊通話（LiveKit）

**Goal**：1-on-1 與群組可發起音訊與視訊通話。
**Status**：Complete（Stage 6 通話 + Stage 6.5 媒體 E2EE 都接好了。後端 60/60、前端 typecheck + build 綠燈，視訊已實測通）

**Stage 6 設計**：
- POST `/calls/{conversation_id}/token` → 簽 LiveKit JWT，room_name = `conv-{conversation_id}`
- WS `call_invite` / `call_cancel` 廣播給對方所有裝置
- 前端 CallOverlay 用 `livekit-client` 連線、訂閱 RoomEvent 自動處理參與者加入/離開
- 群組通話自動支援（所有成員加入同一 room）

**Stage 6.5 媒體 E2EE 設計**：
- 通話發起方產隨機 32 bytes 媒體金鑰
- 用既有 X25519 fan-out 把金鑰加密分送給每位收件裝置（裝在 `call_invite` WS 事件的 `envelopes`）
- 收件方解密金鑰、存入 call store，按「接聽」時帶進去
- LiveKit Room 啟用 `e2ee` 模式：載入 `livekit-client/e2ee-worker` Web Worker、用 `ExternalE2EEKeyProvider.setKey(...)` 設金鑰
- 媒體流經過 SFrame 加密轉送，LiveKit SFU 看到的是密文媒體封包
- CallOverlay header 顯示 🔒 / ⚠ 即時表示當下通話的媒體加密狀態

**包含**：
- LiveKit server 設定（infra/livekit/livekit.yaml）
- `/calls/{id}/token` 後端產生 JWT token
- frontend：`livekit-client` 整合、通話 UI、來電通知（透過 WS `call_invite`）
- 媒體 E2EE：啟用 LiveKit Insertable Streams + 我們從 MLS 派生的 SFrame 金鑰
- 畫面分享、靜音、開關鏡頭、群組通話 grid 版面

**Success Criteria**：
- 1-on-1 視訊穩定 30 分鐘以上
- 群組 4 人以上 grid 可運作
- LiveKit 看不到明文媒體（E2EE 模式）

**Tests**：
- 手動 QA 為主（多瀏覽器、多裝置）
- 自動：token 產生與權限測試

---

### Stage 7：PWA 與多裝置同步

**Goal**：可加到主畫面、離線可看歷史、能用 recovery phrase 在新裝置還原。
**Status**：In Progress（後端 60/60 + backup blob endpoint、前端 typecheck + build 綠燈、SW `public/sw.js` 產出。Web Push 推播留下次。待手動驗證 PWA 安裝 + 飛航離線 + 新裝置還原）

**設計**：
- Serwist (`@serwist/next`) precache app shell + Next.js 靜態資產，dev mode 自動關閉
- `manifest.json` 完整化 + 預留 PNG icon 位（目前 SVG，要安裝在 Android 才需補 PNG）
- 收到的訊息透過 `lib/chat/persistence.ts` 同步寫入 IndexedDB（Dexie schema v2 加 seq 索引）
- 對話頁先讀 Dexie → 再 fetch server 同步；fetch 失敗時若已有快取則沉默忽略 → **離線可瀏覽**
- Recovery key 在 setup 後保留在記憶體（`lib/chat/recovery-key.ts`），讓背景備份不需重打 phrase
- 每 5 分鐘自動把 IndexedDB 訊息序列化、AES-256-GCM 加密、PUT 到新的 `/auth/recovery/blob`
- 新裝置登入時：layout 偵測 IndexedDB 為空 + server 有 `encrypted_blob` → 跳出 `RestorePrompt` → 使用者輸入 24 字 → 解 verifier 驗證 → 解 blob → bulkPut 回 Dexie → 整頁刷新

**包含**：
- Serwist：service worker、precache、offline fallback
- `manifest.json`、icons、安裝提示
- 訊息歷史加密備份排程（client 定期 incremental backup → `/auth/recovery/setup` 更新）
- 新裝置流程：登入 → 偵測無歷史 → 提示輸入 recovery phrase → 還原
- Web Push 通知（VAPID）— 通知內容只顯示「您有新訊息」（E2EE 限制）

**Success Criteria**：
- Lighthouse PWA 得分 > 90
- 飛航模式下仍可瀏覽過往訊息
- 新裝置用 recovery phrase 還原成功

**Tests**：
- Lighthouse CI
- 手動：飛航模式、安裝到主畫面、推播

---

## 8. 開發紀律（對應 CLAUDE.md）

- **每個 stage 結束**都要 commit、跑全部測試、更新此檔案 Status
- **Conventional Commits**：`feat(messaging): add ws reconnect logic`、`fix(mls): handle epoch mismatch`
- **TDD**：先 scaffold → 寫失敗測試 → 實作 → 重構
- **每個 commit 必過**：型別、lint、測試
- **任何主要函式 / 測試**收尾前跑 Function / Test Quality Checklist
- **卡關 3 次** → 停下記錄、查 2-3 個類似實作、換角度
- 不放未編號 TODO、不寫 AI tool 字樣於 commit message

---

## 9. 第一步要做的事

1. 你 review 這份計畫，挑要改的地方
2. 確認後我開始 Stage 1：建立目錄、`docker-compose.yml`、前後端 skeleton

如果有任何 stage 想換順序、想合併、或想加東西（例如：訊息 reactions、回覆引用、訊息轉發），現在改最便宜。
