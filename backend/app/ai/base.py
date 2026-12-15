from collections.abc import AsyncIterator
from typing import Protocol


class LLMProvider(Protocol):
    """Provider-agnostic contract for embeddings and streamed RAG generation."""

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        """Generate dense embedding vectors for a batch of text chunks."""
        ...

    def stream_answer(self, system_prompt: str, user_prompt: str) -> AsyncIterator[str]:
        """Stream response tokens for a grounded RAG prompt."""
        ...
