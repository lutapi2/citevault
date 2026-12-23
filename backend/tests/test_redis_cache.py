import fnmatch
import uuid

import pytest

from app.core.redis_cache import RedisCache


class _FakeRedis:
    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.ttls: dict[str, int] = {}

    async def get(self, key: str) -> str | None:
        return self.store.get(key)

    async def set(self, key: str, value: str, ex: int | None = None) -> bool:
        self.store[key] = value
        if ex is not None:
            self.ttls[key] = ex
        return True

    async def scan(
        self,
        cursor: int = 0,
        match: str | None = None,
        count: int = 100,
    ) -> tuple[int, list[str]]:
        keys = [k for k in self.store if not match or fnmatch.fnmatch(k, match)]
        return 0, keys

    async def delete(self, *keys: str) -> int:
        removed = 0
        for key in keys:
            if key in self.store:
                del self.store[key]
                removed += 1
        return removed

    async def incr(self, key: str) -> int:
        next_val = int(self.store.get(key, "0")) + 1
        self.store[key] = str(next_val)
        return next_val

    async def expire(self, key: str, seconds: int) -> bool:
        self.ttls[key] = seconds
        return True


@pytest.mark.asyncio
async def test_redis_cache_roundtrip_and_workspace_invalidation() -> None:
    fake = _FakeRedis()
    cache = RedisCache(client=fake)
    ws_a = uuid.uuid4()
    ws_b = uuid.uuid4()

    await cache.set_query_cache(
        workspace_id=ws_a,
        kind="query",
        query="What is RRF?",
        top_k=5,
        payload={"answer": "Reciprocal Rank Fusion [1]."},
        ttl_seconds=120,
    )
    await cache.set_query_cache(
        workspace_id=ws_b,
        kind="query",
        query="What is RRF?",
        top_k=5,
        payload={"answer": "Other tenant answer."},
        ttl_seconds=120,
    )

    hit = await cache.get_query_cache(
        workspace_id=ws_a,
        kind="query",
        query="  what is rrf? ",
        top_k=5,
    )
    assert hit == {"answer": "Reciprocal Rank Fusion [1]."}

    deleted = await cache.invalidate_workspace(ws_a)
    assert deleted == 1
    assert (
        await cache.get_query_cache(workspace_id=ws_a, kind="query", query="What is RRF?", top_k=5)
        is None
    )
    assert (
        await cache.get_query_cache(workspace_id=ws_b, kind="query", query="What is RRF?", top_k=5)
        is not None
    )


@pytest.mark.asyncio
async def test_redis_rate_limiter_enforces_window() -> None:
    fake = _FakeRedis()
    cache = RedisCache(client=fake)

    allowed_1, rem_1 = await cache.allow_request(scope="query", identifier="1.2.3.4", limit=2)
    allowed_2, rem_2 = await cache.allow_request(scope="query", identifier="1.2.3.4", limit=2)
    allowed_3, rem_3 = await cache.allow_request(scope="query", identifier="1.2.3.4", limit=2)

    assert (allowed_1, rem_1) == (True, 1)
    assert (allowed_2, rem_2) == (True, 0)
    assert (allowed_3, rem_3) == (False, 0)


@pytest.mark.asyncio
async def test_redis_cache_fails_open_when_unconfigured() -> None:
    cache = RedisCache(redis_url="")
    assert cache.enabled is False
    assert await cache.get_json("missing") is None
    assert await cache.set_json("missing", {"a": 1}) is False
    assert await cache.allow_request(scope="query", identifier="1.1.1.1", limit=1) == (True, 1)
