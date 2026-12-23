import json
from collections.abc import AsyncIterator

import httpx

from app.ai.base import LLMProvider
from app.ai.gemini import LLMProviderError

ANTHROPIC_API_BASE = "https://api.anthropic.com/v1"
ANTHROPIC_VERSION = "2023-06-01"


class AnthropicLLMProvider:
    """Anthropic Claude Messages API implementation with optional embedding delegation."""

    def __init__(
        self,
        api_key: str,
        chat_model: str = "claude-3-5-haiku-latest",
        max_tokens: int = 1024,
        base_url: str = ANTHROPIC_API_BASE,
        embedding_provider: LLMProvider | None = None,
        client: httpx.AsyncClient | None = None,
        timeout: float = 60.0,
    ) -> None:
        self.api_key = api_key.strip()
        self.chat_model = chat_model
        self.max_tokens = max_tokens
        self.base_url = base_url.rstrip("/")
        self._embedding_provider = embedding_provider
        self._external_client = client
        self.timeout = timeout

    def _headers(self) -> dict[str, str]:
        if not self.api_key:
            raise LLMProviderError(
                "ANTHROPIC_API_KEY is not configured. Set it in backend/.env."
            )
        return {
            "x-api-key": self.api_key,
            "anthropic-version": ANTHROPIC_VERSION,
            "Content-Type": "application/json",
        }

    def _build_client(self) -> tuple[httpx.AsyncClient, bool]:
        if self._external_client is not None:
            return self._external_client, False
        return httpx.AsyncClient(timeout=self.timeout), True

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Delegate embeddings to a paired provider since Anthropic has no native endpoint."""
        if not texts:
            return []
        if self._embedding_provider is None:
            raise LLMProviderError(
                "Anthropic does not provide a native embeddings API. "
                "Pair it with Gemini or OpenAI for embeddings."
            )
        return await self._embedding_provider.embed_texts(texts)

    async def stream_answer(self, system_prompt: str, user_prompt: str) -> AsyncIterator[str]:
        """Stream generated answer tokens via Anthropic Messages SSE."""
        headers = self._headers()
        url = f"{self.base_url}/messages"
        payload = {
            "model": self.chat_model,
            "max_tokens": self.max_tokens,
            "stream": True,
            "system": system_prompt,
            "messages": [{"role": "user", "content": user_prompt}],
        }

        client, owns_client = self._build_client()
        try:
            async with client.stream("POST", url, headers=headers, json=payload) as response:
                if response.status_code >= 400:
                    body = await response.aread()
                    raise LLMProviderError(
                        f"Anthropic stream error ({response.status_code}): "
                        f"{body.decode('utf-8', errors='replace')}"
                    )

                async for line in response.aiter_lines():
                    stripped = line.strip()
                    if not stripped or not stripped.startswith("data:"):
                        continue
                    raw_json = stripped[5:].strip()
                    if not raw_json or raw_json == "[DONE]":
                        continue
                    chunk = json.loads(raw_json)
                    if chunk.get("type") == "content_block_delta":
                        delta = chunk.get("delta", {})
                        if delta.get("type") == "text_delta" and delta.get("text"):
                            yield delta["text"]
        finally:
            if owns_client:
                await client.aclose()
