import os

os.environ.setdefault("DEBUG", "true")

from collections.abc import AsyncIterator

import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from api.main import app
from src.config import settings
from src.db.models import Base
from src.db.session import get_session


def _build_test_database_url() -> str:
    explicit = os.getenv("TEST_DATABASE_URL")
    if explicit:
        return explicit
    base, _ = settings.database_url.rsplit("/", 1)
    return f"{base}/chat_test"


TEST_DATABASE_URL = _build_test_database_url()


@pytest_asyncio.fixture(scope="session", loop_scope="session")
async def engine() -> AsyncIterator:
    eng = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield eng
    await eng.dispose()


@pytest_asyncio.fixture(autouse=True, loop_scope="session")
async def _flush_rate_limit_keys() -> AsyncIterator[None]:
    """Wipe rate-limit and revoked-token Redis keys before each test so suite-wide
    request volume doesn't trip the limits."""
    from src.security.redis_client import get_redis

    try:
        client = get_redis()
        async for key in client.scan_iter(match="rl:*"):
            await client.delete(key)
        async for key in client.scan_iter(match="jwt:revoked:*"):
            await client.delete(key)
    except Exception:
        pass
    yield


@pytest_asyncio.fixture(loop_scope="session")
async def session(engine) -> AsyncIterator[AsyncSession]:
    session_factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
    async with session_factory() as s:
        yield s
    async with engine.begin() as conn:
        for table in reversed(Base.metadata.sorted_tables):
            await conn.execute(table.delete())


@pytest_asyncio.fixture(loop_scope="session")
async def client(engine) -> AsyncIterator[AsyncClient]:
    session_factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

    async def override_session() -> AsyncIterator[AsyncSession]:
        async with session_factory() as s:
            yield s

    app.dependency_overrides[get_session] = override_session
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
    app.dependency_overrides.clear()
    async with engine.begin() as conn:
        for table in reversed(Base.metadata.sorted_tables):
            await conn.execute(table.delete())
