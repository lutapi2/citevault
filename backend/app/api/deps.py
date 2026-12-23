from typing import Annotated

from fastapi import Depends

from app.ai.base import LLMProvider
from app.ai.factory import get_llm_provider
from app.core.config import Settings, get_settings
from app.core.redis_cache import RedisCache, get_redis_cache
from app.core.storage import S3DocumentStorage, get_document_storage


def get_llm_provider_dep(
    settings: Annotated[Settings, Depends(get_settings)],
) -> LLMProvider:
    """FastAPI dependency returning the configured LLMProvider instance."""
    return get_llm_provider(settings)


def get_redis_cache_dep() -> RedisCache:
    """FastAPI dependency returning the shared RedisCache helper."""
    return get_redis_cache()


def get_document_storage_dep() -> S3DocumentStorage:
    """FastAPI dependency returning the configured S3DocumentStorage helper."""
    return get_document_storage()
