"""Idempotent seed script creating a public Guest Demo workspace for recruiters."""

import asyncio

from sqlalchemy import select

from app.ai.factory import get_llm_provider
from app.core.config import get_settings
from app.core.storage import get_document_storage
from app.db.models import Workspace
from app.db.session import get_session_factory
from app.services.ingestion import DuplicateDocumentError, ingest_document
from app.services.workspaces import create_workspace

DEMO_WORKSPACE_NAME = "Public Demo Workspace"
DEMO_WORKSPACE_SLUG = "demo-workspace"
DEMO_DOC_FILENAME = "citevault-architecture.md"

DEMO_DOCUMENT_CONTENT = """# CiteVault Architecture Dossier

## 1. Hybrid Retrieval with Reciprocal Rank Fusion (RRF)
CiteVault combines dense semantic vector similarity in PostgreSQL (`pgvector`) with
PostgreSQL full-text search (`tsvector` / GIN index) using Reciprocal Rank Fusion (RRF).
This resolves keyword blind spots where pure embeddings miss exact acronyms, error codes,
or policy identifiers.

## 2. Multi-LLM Failover Gateway
The backend uses a provider-agnostic adapter supporting Google Gemini, OpenAI, and
Anthropic Claude. If a primary provider experiences timeouts or HTTP 429 rate limits
before emitting any response tokens, `FallbackLLMProvider` applies exponential backoff
retries and fails over transparently to the next configured provider.

## 3. Caching, Rate Limiting, and Tenant Isolation
Redis caches workspace-scoped search and RAG query responses with configurable TTL and
automatic invalidation whenever a document is uploaded or deleted. A fixed-window atomic
rate limiter protects endpoints against abuse while failing open if Redis is unavailable.
Every database query and S3 object key is scoped strictly to a tenant `workspace_id`.

## 4. Citation Grounding, Honest Refusal, and Evaluations
Answers stream over Server-Sent Events (SSE) with clickable inline citations (`[1]`).
If retrieved context does not support a question, CiteVault returns an explicit refusal
rather than fabricating facts. The automated evaluation harness computes Recall@K,
citation coverage, lexical groundedness, and optional LLM-as-a-Judge verification.

## 5. Cloud Object Storage
Original PDF and Markdown documents are uploaded to AWS S3 (`boto3`) under deterministic
tenant-scoped keys and served to the interactive source viewer via time-limited presigned
URLs (default 15 minutes).
"""


async def seed_demo() -> None:
    """Create the demo workspace and ingest the architecture dossier idempotently."""
    settings = get_settings()
    session_factory = get_session_factory(settings.database_url)
    llm_provider = get_llm_provider(settings)
    storage = get_document_storage()

    async with session_factory() as session:
        workspace = await session.scalar(
            select(Workspace).where(Workspace.slug == DEMO_WORKSPACE_SLUG)
        )
        if workspace is None:
            workspace = await create_workspace(
                session,
                name=DEMO_WORKSPACE_NAME,
                slug=DEMO_WORKSPACE_SLUG,
            )
            print(f"Created demo workspace: {workspace.id} ({workspace.slug})")
        else:
            print(f"Using existing demo workspace: {workspace.id} ({workspace.slug})")

        raw_bytes = DEMO_DOCUMENT_CONTENT.encode("utf-8")
        try:
            document = await ingest_document(
                session,
                llm_provider,
                workspace_id=workspace.id,
                filename=DEMO_DOC_FILENAME,
                content_type="text/markdown",
                raw_bytes=raw_bytes,
            )
            if storage.enabled:
                storage.upload_document(
                    workspace_id=workspace.id,
                    sha256=document.sha256,
                    filename=document.filename,
                    content_type=document.content_type,
                    raw_bytes=raw_bytes,
                )
            print(f"Ingested demo document: {document.id} ({document.filename})")
        except DuplicateDocumentError:
            print(f"Demo document '{DEMO_DOC_FILENAME}' already ingested.")

        print(
            "\nRun the golden eval benchmark with:\n"
            f"  python -m benchmarks.run_eval --workspace-id {workspace.id} --k 5"
        )


def main() -> None:
    asyncio.run(seed_demo())


if __name__ == "__main__":
    main()
