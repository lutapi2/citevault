from app.ai.anthropic_provider import AnthropicLLMProvider
from app.ai.base import LLMProvider
from app.ai.fallback import FallbackLLMProvider
from app.ai.gemini import GeminiLLMProvider, LLMProviderError
from app.ai.openai_provider import OpenAILLMProvider
from app.core.config import Settings


def _build_single_provider(
    name: str,
    settings: Settings,
    *,
    embedding_fallback: LLMProvider | None = None,
) -> LLMProvider:
    normalized = name.strip().lower()
    if normalized == "gemini":
        return GeminiLLMProvider(
            api_key=settings.llm_api_key,
            chat_model=settings.llm_chat_model,
            embedding_model=settings.llm_embedding_model,
            embedding_dimensions=settings.embedding_dimensions,
        )
    if normalized == "openai":
        return OpenAILLMProvider(
            api_key=settings.openai_api_key or settings.llm_api_key,
            chat_model=settings.openai_chat_model,
            embedding_model=settings.openai_embedding_model,
            embedding_dimensions=settings.embedding_dimensions,
        )
    if normalized == "anthropic":
        return AnthropicLLMProvider(
            api_key=settings.anthropic_api_key or settings.llm_api_key,
            chat_model=settings.anthropic_chat_model,
            embedding_provider=embedding_fallback,
        )
    raise LLMProviderError(f"Unsupported LLM provider: {name}")


def _has_credentials(name: str, settings: Settings) -> bool:
    normalized = name.strip().lower()
    if normalized == "gemini":
        return bool(settings.llm_api_key.strip())
    if normalized == "openai":
        return bool(settings.openai_api_key.strip())
    if normalized == "anthropic":
        return bool(settings.anthropic_api_key.strip())
    return False


def get_llm_provider(settings: Settings) -> LLMProvider:
    """Instantiate the primary LLM provider, optionally wrapped with fallback failover."""
    primary_name = settings.llm_provider.strip().lower()
    embedding_helper: LLMProvider | None = None
    if settings.llm_api_key.strip() and primary_name != "gemini":
        embedding_helper = _build_single_provider("gemini", settings)
    elif settings.openai_api_key.strip() and primary_name != "openai":
        embedding_helper = _build_single_provider("openai", settings)

    primary = _build_single_provider(
        primary_name,
        settings,
        embedding_fallback=embedding_helper,
    )

    fallbacks: list[LLMProvider] = []
    for candidate in settings.fallback_provider_list:
        if candidate == primary_name:
            continue
        if not _has_credentials(candidate, settings):
            continue
        fallbacks.append(
            _build_single_provider(
                candidate,
                settings,
                embedding_fallback=primary if primary_name != "anthropic" else embedding_helper,
            )
        )

    if not fallbacks:
        return primary
    return FallbackLLMProvider([primary, *fallbacks])
