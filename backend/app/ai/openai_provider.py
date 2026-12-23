import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.ai.gemini import LLMProviderError

OPENAI_API_BASE = "https://api.openai.com/v1"
_EMBED_BATCH_SIZE = 100


class OpenAILLMProvider:
    """OpenAI REST API implementation of the LLMProvider contract."""

    def __init__(
        self,
        api_key: str,
        chat_model: str = "gpt-4o-mini",
        embedding_model: str = "text-embedding-3-small",
        embedding_dimensions: int = 768,
        base_url: str = OPENAI_API_BASE,
        client: httpx.AsyncClient | None = None,
        timeout: float = 60.0,
    ) -> None:
        self.api_key = api_key.strip()
        self.chat_model = chat_model
        self.embedding_model = embedding_model
        self.embedding_dimensions = embedding_dimensions
        self.base_url = base_url.rstrip("/")
        self._external_client = client
        self.timeout = timeout

    def _headers(self) -> dict[str, str]:
        if not self.api_key:
            raise LLMProviderError(
                "OPENAI_API_KEY is not configured. Set it in backend/.env."
            )
        return {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

    def _build_client(self) -> tuple[httpx.AsyncClient, bool]:
        if self._external_client is not None:
            return self._external_client, False
        return httpx.AsyncClient(timeout=self.timeout), True

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Generate dense embedding vectors via OpenAI /embeddings."""
        if not texts:
            return []

        headers = self._headers()
        url = f"{self.base_url}/embeddings"
        all_vectors: list[list[float]] = []

        client, owns_client = self._build_client()
        try:
            for start in range(0, len(texts), _EMBED_BATCH_SIZE):
                batch = texts[start : start + _EMBED_BATCH_SIZE]
                payload: dict[str, Any] = {
                    "model": self.embedding_model,
                    "input": batch,
                    "dimensions": self.embedding_dimensions,
                }
                response = await client.post(url, headers=headers, json=payload)
                if response.status_code >= 400:
                    raise LLMProviderError(
                        f"OpenAI embedding error ({response.status_code}): {response.text}"
                    )

                data: dict[str, Any] = response.json()
                items = sorted(data.get("data", []), key=lambda item: item.get("index", 0))
                if len(items) != len(batch):
                    raise LLMProviderError(
                        f"Expected {len(batch)} embeddings from OpenAI, got {len(items)}"
                    )
                for item in items:
                    values = item.get("embedding")
                    if not isinstance(values, list):
                        raise LLMProviderError(
                            "Malformed OpenAI embedding payload: missing embedding"
                        )
                    all_vectors.append([float(v) for v in values])
        finally:
            if owns_client:
                await client.aclose()

        return all_vectors

    async def stream_answer(self, system_prompt: str, user_prompt: str) -> AsyncIterator[str]:
        """Stream generated answer tokens via OpenAI SSE chat completions."""
        headers = self._headers()
        url = f"{self.base_url}/chat/completions"
        payload = {
            "model": self.chat_model,
            "stream": True,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }

        client, owns_client = self._build_client()
        try:
            async with client.stream("POST", url, headers=headers, json=payload) as response:
                if response.status_code >= 400:
                    body = await response.aread()
                    raise LLMProviderError(
                        f"OpenAI stream error ({response.status_code}): "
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
                    for choice in chunk.get("choices", []):
                        delta = choice.get("delta", {})
                        content = delta.get("content")
                        if content:
                            yield content
        finally:
            if owns_client:
                await client.aclose()
