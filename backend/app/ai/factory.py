from app.ai.base import LLMProvider
from app.ai.gemini import GeminiLLMProvider, LLMProviderError
from app.core.config import Settings


def get_llm_provider(settings: Settings) -> LLMProvider:
    """Instantiate the configured LLM provider adapter from application settings."""
    provider_name = settings.llm_provider.strip().lower()
    if provider_name == "gemini":
        return GeminiLLMProvider(
            api_key=settings.llm_api_key,
            chat_model=settings.llm_chat_model,
            embedding_model=settings.llm_embedding_model,
            embedding_dimensions=settings.embedding_dimensions,
        )
    raise LLMProviderError(f"Unsupported LLM provider: {settings.llm_provider}")
