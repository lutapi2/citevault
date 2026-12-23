from collections.abc import AsyncIterator

import httpx
import pytest

from app.ai.anthropic_provider import AnthropicLLMProvider
from app.ai.fallback import FallbackLLMProvider
from app.ai.gemini import LLMProviderError
from app.ai.openai_provider import OpenAILLMProvider


class _StubProvider:
    def __init__(
        self,
        *,
        chat_model: str,
        fail_embed: int = 0,
        fail_stream: int = 0,
        tokens: list[str] | None = None,
        partial_then_fail: bool = False,
    ) -> None:
        self.chat_model = chat_model
        self.fail_embed = fail_embed
        self.fail_stream = fail_stream
        self.tokens = tokens or ["ok"]
        self.partial_then_fail = partial_then_fail
        self.embed_calls = 0
        self.stream_calls = 0

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        self.embed_calls += 1
        if self.embed_calls <= self.fail_embed:
            raise LLMProviderError(f"{self.chat_model} embed failed")
        return [[float(len(t))] for t in texts]

    async def stream_answer(self, system_prompt: str, user_prompt: str) -> AsyncIterator[str]:
        self.stream_calls += 1
        if self.partial_then_fail:
            yield "partial"
            raise LLMProviderError("mid-stream disconnect")
        if self.stream_calls <= self.fail_stream:
            raise LLMProviderError(f"{self.chat_model} stream failed")
        for token in self.tokens:
            yield token


@pytest.mark.asyncio
async def test_fallback_stream_switches_to_secondary_provider() -> None:
    primary = _StubProvider(chat_model="primary-model", fail_stream=5)
    secondary = _StubProvider(chat_model="secondary-model", tokens=["hello ", "world"])
    gateway = FallbackLLMProvider(
        [primary, secondary],
        max_retries_per_provider=1,
        base_backoff_seconds=0.0,
    )

    output = "".join([tok async for tok in gateway.stream_answer("sys", "usr")])
    assert output == "hello world"
    assert primary.stream_calls == 2
    assert secondary.stream_calls == 1
    assert gateway.chat_model == "secondary-model"


@pytest.mark.asyncio
async def test_fallback_does_not_replay_after_partial_output() -> None:
    primary = _StubProvider(chat_model="primary-model", partial_then_fail=True)
    secondary = _StubProvider(chat_model="secondary-model", tokens=["backup"])
    gateway = FallbackLLMProvider(
        [primary, secondary],
        max_retries_per_provider=1,
        base_backoff_seconds=0.0,
    )

    with pytest.raises(LLMProviderError, match="partial output"):
        _ = [tok async for tok in gateway.stream_answer("sys", "usr")]
    assert secondary.stream_calls == 0


@pytest.mark.asyncio
async def test_fallback_embeddings_retries_then_fails_over() -> None:
    primary = _StubProvider(chat_model="gemini", fail_embed=3)
    secondary = _StubProvider(chat_model="openai")
    gateway = FallbackLLMProvider(
        [primary, secondary],
        max_retries_per_provider=1,
        base_backoff_seconds=0.0,
    )

    vectors = await gateway.embed_texts(["abc", "de"])
    assert vectors == [[3.0], [2.0]]
    assert primary.embed_calls == 2
    assert secondary.embed_calls == 1


@pytest.mark.asyncio
async def test_openai_provider_embed_and_stream() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/embeddings"):
            return httpx.Response(
                200,
                json={"data": [{"index": 0, "embedding": [0.1, 0.2, 0.3]}]},
            )
        sse_body = (
            'data: {"choices":[{"delta":{"content":"Cited "}}]}\n\n'
            'data: {"choices":[{"delta":{"content":"[1]."}}]}\n\n'
            "data: [DONE]\n\n"
        )
        return httpx.Response(200, text=sse_body, headers={"content-type": "text/event-stream"})

    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        provider = OpenAILLMProvider(api_key="sk-test", embedding_dimensions=3, client=client)
        vectors = await provider.embed_texts(["hello"])
        assert vectors == [[0.1, 0.2, 0.3]]
        tokens = [tok async for tok in provider.stream_answer("sys", "usr")]
        assert "".join(tokens) == "Cited [1]."


@pytest.mark.asyncio
async def test_anthropic_provider_streams_and_delegates_embeddings() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        sse_body = (
            'data: {"type":"content_block_delta",'
            '"delta":{"type":"text_delta","text":"Claude "}}\n\n'
            'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n\n'
        )
        return httpx.Response(200, text=sse_body, headers={"content-type": "text/event-stream"})

    helper = _StubProvider(chat_model="gemini-embed")
    transport = httpx.MockTransport(handler)
    async with httpx.AsyncClient(transport=transport) as client:
        provider = AnthropicLLMProvider(
            api_key="sk-ant-test",
            embedding_provider=helper,
            client=client,
        )
        tokens = [tok async for tok in provider.stream_answer("sys", "usr")]
        assert "".join(tokens) == "Claude ok"
        vectors = await provider.embed_texts(["abcd"])
        assert vectors == [[4.0]]
