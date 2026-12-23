import hashlib
import json
import logging
import uuid
from functools import lru_cache
from typing import Any

from app.core.config import get_settings

logger = logging.getLogger(__name__)

try:
    from redis.asyncio import Redis
    from redis.exceptions import RedisError
except ImportError:  # pragma: no cover - optional runtime dependency fallback
    Redis = Any  # type: ignore[misc, assignment]
    RedisError = Exception  # type: ignore[misc, assignment]


def _normalize_query_hash(
    *,
    workspace_id: uuid.UUID,
    kind: str,
    query: str,
    top_k: int,
    document_ids: list[uuid.UUID] | None = None,
) -> str:
    """Build a deterministic Redis cache key scoped to a workspace."""
    doc_part = ",".join(sorted(str(doc_id) for doc_id in (document_ids or [])))
    raw = f"{kind}:{top_k}:{doc_part}:{query.strip().lower()}"
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]
    return f"cv:ws:{workspace_id}:{kind}:{digest}"


class RedisCache:
    """Async Redis helper for query caching, workspace invalidation, and rate limiting."""

    def __init__(self, redis_url: str = "", *, client: Any | None = None) -> None:
        self.redis_url = redis_url.strip()
        self._client: Any | None = client
        self._initialized = client is not None

    @property
    def enabled(self) -> bool:
        """Return True when a Redis URL or injected client is configured."""
        return bool(self._client is not None or self.redis_url)

    def _get_client(self) -> Any | None:
        if self._client is not None:
            return self._client
        if not self.redis_url or self._initialized:
            return None
        self._initialized = True
        try:
            self._client = Redis.from_url(
                self.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=1.5,
            )
            return self._client
        except Exception as exc:  # pragma: no cover - defensive fallback
            logger.warning("Failed to initialize Redis client: %s", exc)
            return None

    async def get_json(self, key: str) -> dict[str, Any] | None:
        """Fetch and deserialize a cached JSON payload; fail open on Redis errors."""
        client = self._get_client()
        if client is None:
            return None
        try:
            raw = await client.get(key)
            if not raw:
                return None
            return json.loads(raw)
        except (RedisError, OSError, json.JSONDecodeError) as exc:
            logger.warning("Redis GET failed for key %s: %s", key, exc)
            return None

    async def set_json(self, key: str, payload: dict[str, Any], ttl_seconds: int = 300) -> bool:
        """Serialize and store a JSON payload with TTL; fail open on Redis errors."""
        client = self._get_client()
        if client is None or ttl_seconds <= 0:
            return False
        try:
            await client.set(key, json.dumps(payload, default=str), ex=ttl_seconds)
            return True
        except (RedisError, OSError, TypeError) as exc:
            logger.warning("Redis SET failed for key %s: %s", key, exc)
            return False

    async def get_query_cache(
        self,
        *,
        workspace_id: uuid.UUID,
        kind: str,
        query: str,
        top_k: int,
        document_ids: list[uuid.UUID] | None = None,
    ) -> dict[str, Any] | None:
        """Return cached search/query payload for the given workspace and parameters."""
        key = _normalize_query_hash(
            workspace_id=workspace_id,
            kind=kind,
            query=query,
            top_k=top_k,
            document_ids=document_ids,
        )
        return await self.get_json(key)

    async def set_query_cache(
        self,
        *,
        workspace_id: uuid.UUID,
        kind: str,
        query: str,
        top_k: int,
        payload: dict[str, Any],
        ttl_seconds: int = 300,
        document_ids: list[uuid.UUID] | None = None,
    ) -> bool:
        """Cache a search/query payload scoped to the given workspace."""
        key = _normalize_query_hash(
            workspace_id=workspace_id,
            kind=kind,
            query=query,
            top_k=top_k,
            document_ids=document_ids,
        )
        return await self.set_json(key, payload, ttl_seconds=ttl_seconds)

    async def invalidate_workspace(self, workspace_id: uuid.UUID) -> int:
        """Delete all cached entries belonging to `workspace_id`."""
        client = self._get_client()
        if client is None:
            return 0
        pattern = f"cv:ws:{workspace_id}:*"
        deleted = 0
        try:
            cursor = 0
            while True:
                cursor, keys = await client.scan(cursor=cursor, match=pattern, count=100)
                if keys:
                    deleted += int(await client.delete(*keys))
                if cursor == 0:
                    break
        except (RedisError, OSError) as exc:
            logger.warning("Redis invalidation failed for workspace %s: %s", workspace_id, exc)
        return deleted

    async def allow_request(
        self,
        *,
        scope: str,
        identifier: str,
        limit: int,
        window_seconds: int = 60,
    ) -> tuple[bool, int]:
        """Fixed-window atomic rate limiter. Returns (allowed, remaining)."""
        if limit <= 0:
            return True, 0
        client = self._get_client()
        if client is None:
            return True, limit
        key = f"cv:rl:{scope}:{identifier}"
        try:
            count = int(await client.incr(key))
            if count == 1:
                await client.expire(key, window_seconds)
            remaining = max(0, limit - count)
            return count <= limit, remaining
        except (RedisError, OSError) as exc:
            logger.warning("Redis rate-limit check failed for %s: %s", key, exc)
            return True, limit

    async def close(self) -> None:
        """Close the underlying Redis connection pool if initialized."""
        if self._client is not None and hasattr(self._client, "aclose"):
            await self._client.aclose()


@lru_cache
def get_redis_cache() -> RedisCache:
    """Return a cached RedisCache instance configured from Settings."""
    settings = get_settings()
    return RedisCache(redis_url=settings.redis_url)
