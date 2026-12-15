import json

import httpx
import pytest

from app.ai.factory import get_llm_provider
from app.ai.gemini import GeminiLLMProvider, LLMProviderError
from app.core.config import Settings


@pytest.mark.asyncio
async def test_gemini_embed_texts_batches_and_sends_api_key_header() -> None:
    """Verify batchEmbedContents payload, headers, and >100 item batching."""
    captured_requests: list[tuple[str, str, dict]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        captured_requests.append(
            (
                str(request.url),
                request.headers.get("x-goog-api-key", ""),
                body,
            )
        )
        embeddings = [
            {"values": [float(idx), 0.5, 0.25]}
            for idx, _ in enumerate(body["requests"])
        ]
        return httpx.Response(200, json={"embeddings": embeddings})

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        provider = GeminiLLMProvider(
            api_key="test-gemini-key",
            embedding_model="gemini-embedding-001",
            embedding_dimensions=768,
            client=client,
        )
        assert await provider.embed_texts([]) == []
        assert len(captured_requests) == 0

        texts = [f"chunk {i}" for i in range(105)]
        vectors = await provider.embed_texts(texts)

    assert len(vectors) == 105
    assert len(captured_requests) == 2
    assert len(captured_requests[0][2]["requests"]) == 100
    assert len(captured_requests[1][2]["requests"]) == 5

    first_url, first_key, first_body = captured_requests[0]
    assert first_url.endswith("/models/gemini-embedding-001:batchEmbedContents")
    assert first_key == "test-gemini-key"
    assert first_body["requests"][0]["outputDimensionality"] == 768


@pytest.mark.asyncio
async def test_gemini_stream_answer_yields_sse_text_chunks() -> None:
    """Verify SSE parsing from Gemini streamGenerateContent."""
    sse_payload = (
        'data: {"candidates":[{"content":{"parts":[{"text":"CiteVault "}]}}]}\n\n'
        'data: {"candidates":[{"content":{"parts":[{"text":"uses Gemini."}]}}]}\n\n'
        "data: [DONE]\n\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/models/gemini-3.5-flash-lite:streamGenerateContent")
        assert request.url.params.get("alt") == "sse"
        assert request.headers.get("x-goog-api-key") == "test-gemini-key"
        body = json.loads(request.content.decode("utf-8"))
        assert body["systemInstruction"]["parts"][0]["text"] == "Be concise."
        assert body["contents"][0]["parts"][0]["text"] == "What is this?"
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=sse_payload.encode("utf-8"),
        )

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        provider = GeminiLLMProvider(
            api_key="test-gemini-key",
            chat_model="gemini-3.5-flash-lite",
            client=client,
        )
        tokens = [
            token
            async for token in provider.stream_answer("Be concise.", "What is this?")
        ]

    assert tokens == ["CiteVault ", "uses Gemini."]


@pytest.mark.asyncio
async def test_gemini_provider_raises_on_missing_key_or_http_error() -> None:
    """Verify explicit LLMProviderError on missing key and upstream HTTP errors."""
    missing_key_provider = GeminiLLMProvider(api_key="   ")
    with pytest.raises(LLMProviderError, match="LLM_API_KEY is not configured"):
        await missing_key_provider.embed_texts(["hello"])

    def error_handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": {"message": "API key not valid"}})

    transport = httpx.MockTransport(error_handler)
    async with httpx.AsyncClient(transport=transport) as client:
        provider = GeminiLLMProvider(api_key="bad-key", client=client)
        with pytest.raises(LLMProviderError, match="401"):
            await provider.embed_texts(["hello"])


def test_llm_factory_resolves_gemini_and_rejects_unknown() -> None:
    """Verify get_llm_provider selects Gemini and rejects unknown providers."""
    settings = Settings(llm_provider="gemini", llm_api_key="abc")
    provider = get_llm_provider(settings)
    assert isinstance(provider, GeminiLLMProvider)

    bad_settings = Settings(llm_provider="unknown")
    with pytest.raises(LLMProviderError, match="Unsupported LLM provider"):
        get_llm_provider(bad_settings)
