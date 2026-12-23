import asyncio
import logging
from collections.abc import AsyncIterator, Sequence

import httpx

from app.ai.base import LLMProvider
from app.ai.gemini import LLMProviderError

logger = logging.getLogger(__name__)


class FallbackLLMProvider:
    """Multi-provider LLM gateway with retries, exponential backoff, and automatic failover."""

    def __init__(
        self,
        providers: Sequence[LLMProvider],
        *,
        max_retries_per_provider: int = 1,
        base_backoff_seconds: float = 0.25,
    ) -> None:
        if not providers:
            raise LLMProviderError("FallbackLLMProvider requires at least one provider.")
        self.providers: list[LLMProvider] = list(providers)
        self.max_retries_per_provider = max(0, max_retries_per_provider)
        self.base_backoff_seconds = max(0.0, base_backoff_seconds)
        self.active_model: str = str(getattr(self.providers[0], "chat_model", "unknown"))

    @property
    def chat_model(self) -> str:
        """Expose the model name of the most recently active provider for telemetry."""
        return self.active_model

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Try each provider in order until embeddings succeed."""
        if not texts:
            return []

        errors: list[str] = []
        for idx, provider in enumerate(self.providers):
            name = type(provider).__name__
            for attempt in range(self.max_retries_per_provider + 1):
                try:
                    return await provider.embed_texts(texts)
                except (LLMProviderError, httpx.HTTPError, TimeoutError) as exc:
                    errors.append(f"{name}[attempt {attempt + 1}]: {exc}")
                    logger.warning(
                        "Embedding call failed on %s (attempt %d/%d): %s",
                        name,
                        attempt + 1,
                        self.max_retries_per_provider + 1,
                        exc,
                    )
                    if attempt < self.max_retries_per_provider and self.base_backoff_seconds > 0:
                        await asyncio.sleep(self.base_backoff_seconds * (2**attempt))
            if idx < len(self.providers) - 1:
                logger.info("Failing over embeddings to next configured provider.")

        raise LLMProviderError("All LLM providers failed for embeddings: " + " | ".join(errors))

    async def stream_answer(self, system_prompt: str, user_prompt: str) -> AsyncIterator[str]:
        """Stream from the primary provider; fail over cleanly if an error occurs before output."""
        errors: list[str] = []
        for idx, provider in enumerate(self.providers):
            name = type(provider).__name__
            model = str(getattr(provider, "chat_model", "unknown"))
            for attempt in range(self.max_retries_per_provider + 1):
                emitted_any = False
                try:
                    async for token in provider.stream_answer(system_prompt, user_prompt):
                        if not emitted_any:
                            emitted_any = True
                            self.active_model = model
                        yield token
                    self.active_model = model
                    return
                except (LLMProviderError, httpx.HTTPError, TimeoutError) as exc:
                    errors.append(f"{name}[attempt {attempt + 1}]: {exc}")
                    logger.warning(
                        "Streaming call failed on %s (attempt %d/%d, emitted=%s): %s",
                        name,
                        attempt + 1,
                        self.max_retries_per_provider + 1,
                        emitted_any,
                        exc,
                    )
                    # Do not duplicate partial output across providers once tokens were yielded.
                    if emitted_any:
                        raise LLMProviderError(
                            f"Stream interrupted after partial output on {name}: {exc}"
                        ) from exc
                    if attempt < self.max_retries_per_provider and self.base_backoff_seconds > 0:
                        await asyncio.sleep(self.base_backoff_seconds * (2**attempt))
            if idx < len(self.providers) - 1:
                logger.info("Failing over generation to next configured provider.")

        raise LLMProviderError("All LLM providers failed for generation: " + " | ".join(errors))
