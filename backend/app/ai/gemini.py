import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta"
_EMBED_BATCH_SIZE = 100


class LLMProviderError(RuntimeError):
    """Raised when an upstream LLM provider call fails or is misconfigured."""


class GeminiLLMProvider:
    """Google Gemini REST API implementation of the LLMProvider contract."""

    def __init__(
        self,
        api_key: str,
        chat_model: str = "gemini-3.5-flash-lite",
        embedding_model: str = "gemini-embedding-001",
        embedding_dimensions: int = 768,
        base_url: str = GEMINI_API_BASE,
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
                "LLM_API_KEY is not configured. Set a Google AI Studio key in backend/.env."
            )
        return {
            "x-goog-api-key": self.api_key,
            "Content-Type": "application/json",
        }

    def _build_client(self) -> tuple[httpx.AsyncClient, bool]:
        if self._external_client is not None:
            return self._external_client, False
        return httpx.AsyncClient(timeout=self.timeout), True

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Generate dense embedding vectors in batches via Gemini batchEmbedContents."""
        if not texts:
            return []

        headers = self._headers()
        url = f"{self.base_url}/models/{self.embedding_model}:batchEmbedContents"
        all_vectors: list[list[float]] = []

        client, owns_client = self._build_client()
        try:
            for start in range(0, len(texts), _EMBED_BATCH_SIZE):
                batch = texts[start : start + _EMBED_BATCH_SIZE]
                payload = {
                    "requests": [
                        {
                            "model": f"models/{self.embedding_model}",
                            "content": {"parts": [{"text": text}]},
                            "outputDimensionality": self.embedding_dimensions,
                        }
                        for text in batch
                    ]
                }
                response = await client.post(url, headers=headers, json=payload)
                if response.status_code >= 400:
                    raise LLMProviderError(
                        f"Gemini embedding error ({response.status_code}): {response.text}"
                    )

                data: dict[str, Any] = response.json()
                embeddings = data.get("embeddings", [])
                if len(embeddings) != len(batch):
                    raise LLMProviderError(
                        f"Expected {len(batch)} embeddings from Gemini, got {len(embeddings)}"
                    )
                for item in embeddings:
                    values = item.get("values")
                    if not isinstance(values, list):
                        raise LLMProviderError("Malformed Gemini embedding payload: missing values")
                    all_vectors.append([float(v) for v in values])
        finally:
            if owns_client:
                await client.aclose()

        return all_vectors

    async def stream_answer(self, system_prompt: str, user_prompt: str) -> AsyncIterator[str]:
        """Stream generated answer tokens via Gemini SSE streamGenerateContent."""
        headers = self._headers()
        url = f"{self.base_url}/models/{self.chat_model}:streamGenerateContent?alt=sse"
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        }

        client, owns_client = self._build_client()
        try:
            async with client.stream("POST", url, headers=headers, json=payload) as response:
                if response.status_code >= 400:
                    body = await response.aread()
                    raise LLMProviderError(
                        f"Gemini stream error ({response.status_code}): "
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
                    for candidate in chunk.get("candidates", []):
                        parts = candidate.get("content", {}).get("parts", [])
                        for part in parts:
                            text = part.get("text")
                            if text:
                                yield text
        finally:
            if owns_client:
                await client.aclose()
