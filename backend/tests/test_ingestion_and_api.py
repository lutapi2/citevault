import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex, CreateTable

from app.api.deps import get_llm_provider_dep
from app.db.base import Base
from app.db.models import Document, DocumentChunk, Workspace
from app.db.session import DatabaseNotConfiguredError, get_db_session, to_async_database_url
from app.main import app


class FakeLLMProvider:
    """Deterministic in-memory LLMProvider stub for ingestion API tests."""

    def __init__(self) -> None:
        self.embedded_batches: list[list[str]] = []

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        self.embedded_batches.append(texts)
        return [[0.01] * 768 for _ in texts]

    async def stream_answer(self, system_prompt: str, user_prompt: str) -> AsyncIterator[str]:
        yield "stub"


class InMemoryStore:
    """Minimal in-memory persistence backing FakeAsyncSession."""

    def __init__(self) -> None:
        self.workspaces: dict[uuid.UUID, Workspace] = {}
        self.documents: dict[uuid.UUID, Document] = {}
        self.chunks: list[DocumentChunk] = []


class _FakeScalarResult:
    def __init__(self, items: list) -> None:
        self._items = items

    def all(self) -> list:
        return self._items


class FakeAsyncSession:
    """Lightweight AsyncSession double supporting workspace/document queries."""

    def __init__(self, store: InMemoryStore) -> None:
        self.store = store
        self._pending: list[object] = []

    def add(self, obj: object) -> None:
        self._pending.append(obj)

    def add_all(self, objs: list[object]) -> None:
        self._pending.extend(objs)

    async def flush(self) -> None:
        now = datetime.now(UTC)
        for obj in self._pending:
            if isinstance(obj, Workspace):
                obj.id = obj.id or uuid.uuid4()
                obj.created_at = obj.created_at or now
                self.store.workspaces[obj.id] = obj
            elif isinstance(obj, Document):
                obj.id = obj.id or uuid.uuid4()
                obj.created_at = obj.created_at or now
                self.store.documents[obj.id] = obj
            elif isinstance(obj, DocumentChunk):
                obj.id = obj.id or uuid.uuid4()
                obj.created_at = obj.created_at or now
                self.store.chunks.append(obj)
        self._pending.clear()

    async def commit(self) -> None:
        await self.flush()

    async def refresh(self, obj: object) -> None:
        return None

    async def get(self, model: type, ident: uuid.UUID):
        if model is Workspace:
            return self.store.workspaces.get(ident)
        if model is Document:
            return self.store.documents.get(ident)
        return None

    async def delete(self, obj: object) -> None:
        if isinstance(obj, Document):
            self.store.documents.pop(obj.id, None)
            self.store.chunks = [c for c in self.store.chunks if c.document_id != obj.id]

    async def scalar(self, stmt):
        items = (await self.scalars(stmt)).all()
        return items[0] if items else None

    async def scalars(self, stmt):
        entity = stmt.column_descriptions[0]["entity"]
        params = stmt.compile().params

        if entity is Workspace:
            results = list(self.store.workspaces.values())
            if "slug_1" in params:
                results = [w for w in results if w.slug == params["slug_1"]]
            return _FakeScalarResult(
                sorted(results, key=lambda w: w.created_at, reverse=True)
            )

        if entity is Document:
            results = list(self.store.documents.values())
            for key, val in params.items():
                if key.startswith("workspace_id"):
                    results = [d for d in results if d.workspace_id == val]
                elif key.startswith("sha256"):
                    results = [d for d in results if d.sha256 == val]
                elif key.startswith("id"):
                    results = [d for d in results if d.id == val]
            return _FakeScalarResult(
                sorted(results, key=lambda d: d.created_at, reverse=True)
            )

        return _FakeScalarResult([])


def test_database_url_normalization_for_asyncpg() -> None:
    """Verify PostgreSQL URLs normalize cleanly to asyncpg for Windows/asyncio."""
    import pytest

    assert (
        to_async_database_url("postgresql+psycopg://u:p@localhost:5432/db")
        == "postgresql+asyncpg://u:p@localhost:5432/db"
    )
    assert (
        to_async_database_url("postgresql://u:p@host:5432/db")
        == "postgresql+asyncpg://u:p@host:5432/db"
    )
    with pytest.raises(DatabaseNotConfiguredError):
        to_async_database_url("   ")


def test_postgresql_pgvector_ddl_compiles() -> None:
    """Verify SQLAlchemy models compile PostgreSQL pgvector, HNSW, and GIN DDL."""
    dialect = postgresql.dialect()
    ddl_statements: list[str] = []
    for table in Base.metadata.sorted_tables:
        ddl_statements.append(str(CreateTable(table).compile(dialect=dialect)))
        for idx in table.indexes:
            ddl_statements.append(str(CreateIndex(idx).compile(dialect=dialect)))

    full_ddl = "\n".join(ddl_statements)
    assert "VECTOR(768)" in full_ddl
    assert "TSVECTOR" in full_ddl
    assert "USING gin" in full_ddl
    assert "USING hnsw" in full_ddl
    assert "vector_cosine_ops" in full_ddl


def test_unconfigured_database_returns_503_and_openapi_routes_registered() -> None:
    """Verify 503 handler when DATABASE_URL is empty and Milestone 2 routes exist."""
    from app.core.config import Settings, get_settings

    app.dependency_overrides[get_settings] = lambda: Settings(database_url="")
    try:
        client = TestClient(app)
        openapi = client.get("/openapi.json")
        assert openapi.status_code == 200
        paths = openapi.json()["paths"]
        assert "/api/v1/workspaces" in paths
        assert "/api/v1/workspaces/{workspace_id}/documents" in paths

        res = client.get("/api/v1/workspaces")
        assert res.status_code == 503
        assert "DATABASE_URL" in res.json()["detail"]
    finally:
        app.dependency_overrides.clear()


def test_workspace_isolation_and_document_ingestion_api() -> None:
    """Verify workspace creation, ingestion, deduplication, and tenant isolation."""
    store = InMemoryStore()
    fake_llm = FakeLLMProvider()

    async def override_db():
        yield FakeAsyncSession(store)

    app.dependency_overrides[get_db_session] = override_db
    app.dependency_overrides[get_llm_provider_dep] = lambda: fake_llm

    try:
        client = TestClient(app)

        ws_a = client.post("/api/v1/workspaces", json={"name": "Alpha Team"})
        assert ws_a.status_code == 201
        ws_a_id = ws_a.json()["id"]
        assert ws_a.json()["slug"] == "alpha-team"

        ws_dup = client.post("/api/v1/workspaces", json={"name": "Alpha Team"})
        assert ws_dup.status_code == 409

        ws_b = client.post("/api/v1/workspaces", json={"name": "Beta Team"})
        assert ws_b.status_code == 201
        ws_b_id = ws_b.json()["id"]

        md_bytes = b"# Architecture\nCiteVault isolates tenant documents by workspace.\n"
        upload_a = client.post(
            f"/api/v1/workspaces/{ws_a_id}/documents",
            files={"file": ("arch.md", md_bytes, "text/markdown")},
        )
        assert upload_a.status_code == 201
        doc_a = upload_a.json()
        assert doc_a["filename"] == "arch.md"
        assert doc_a["chunk_count"] == 1
        assert doc_a["status"] == "processed"
        assert len(fake_llm.embedded_batches) == 1

        # Same content in same workspace -> 409 Conflict
        upload_dup = client.post(
            f"/api/v1/workspaces/{ws_a_id}/documents",
            files={"file": ("arch-copy.md", md_bytes, "text/markdown")},
        )
        assert upload_dup.status_code == 409

        # Same content in a different workspace -> allowed (isolated per tenant)
        upload_b = client.post(
            f"/api/v1/workspaces/{ws_b_id}/documents",
            files={"file": ("arch.md", md_bytes, "text/markdown")},
        )
        assert upload_b.status_code == 201

        # Cross-workspace read/delete must return 404
        cross_get = client.get(f"/api/v1/workspaces/{ws_b_id}/documents/{doc_a['id']}")
        assert cross_get.status_code == 404
        cross_del = client.delete(f"/api/v1/workspaces/{ws_b_id}/documents/{doc_a['id']}")
        assert cross_del.status_code == 404

        # Unsupported extension -> 400
        bad_upload = client.post(
            f"/api/v1/workspaces/{ws_a_id}/documents",
            files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
        )
        assert bad_upload.status_code == 400

        # Own-workspace delete -> 204
        own_del = client.delete(f"/api/v1/workspaces/{ws_a_id}/documents/{doc_a['id']}")
        assert own_del.status_code == 204
        assert len(store.chunks) == 1  # Only ws_b's chunk remains
    finally:
        app.dependency_overrides.clear()
