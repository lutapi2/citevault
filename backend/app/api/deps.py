from typing import Annotated

from fastapi import Depends

from app.ai.base import LLMProvider
from app.ai.factory import get_llm_provider
from app.core.config import Settings, get_settings


def get_llm_provider_dep(
    settings: Annotated[Settings, Depends(get_settings)],
) -> LLMProvider:
    """FastAPI dependency returning the configured LLMProvider instance."""
    return get_llm_provider(settings)
