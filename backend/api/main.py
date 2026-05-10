import asyncio
import logging
from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.routers import (
    auth,
    calls,
    contacts,
    conversations,
    devices,
    groups,
    media,
    push,
    reactions,
    users,
    ws,
)
from model import HealthResponse, RootResponse
from src.config import settings
from src.media.storage_client import ensure_bucket
from src.security.redis_client import close_redis

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    try:
        await asyncio.get_event_loop().run_in_executor(None, ensure_bucket)
    except Exception as exc:
        logger.warning("Could not ensure S3 bucket at startup: %s", exc)
    yield
    await close_redis()


app = FastAPI(title="Chat API", version="0.1.0", lifespan=lifespan)

# Dev-mode convenience: in addition to whatever's pinned in CORS_ORIGINS, accept
# any localhost / loopback / private-LAN origin so devs can test from another
# device on the same wifi without editing .env. Production keeps the strict list.
_DEV_LAN_ORIGIN_REGEX = (
    r"^https?://("
    r"localhost|127\.0\.0\.1|\[::1\]|"
    r"192\.168\.\d{1,3}\.\d{1,3}|"
    r"10\.\d{1,3}\.\d{1,3}\.\d{1,3}|"
    r"172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}"
    r")(:\d+)?$"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=_DEV_LAN_ORIGIN_REGEX if settings.debug else None,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(devices.router)
app.include_router(conversations.router)
app.include_router(groups.router)
app.include_router(media.router)
app.include_router(calls.router)
app.include_router(contacts.router)
app.include_router(reactions.router)
app.include_router(push.router)
app.include_router(ws.router)


@app.get("/", response_model=RootResponse)
async def root() -> RootResponse:
    return RootResponse(name="chat-api", version="0.1.0")


@app.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(status="ok")
