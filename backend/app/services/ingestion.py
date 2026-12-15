import hashlib
import uuid
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import LLMProvider
from app.ai.chunking import TextChunk, extract_markdown_chunks, extract_pdf_chunks
from app.db.models import Document, DocumentChunk
from app.services.workspaces import get_workspace

_PDF_EXTENSIONS = {".pdf"}
_TEXT_EXTENSIONS = {".md", ".markdown", ".txt"}


class DocumentIngestionError(ValueError):
    """Raised when an uploaded file cannot be parsed or validated."""


class DuplicateDocumentError(ValueError):
    """Raised when the exact file content already exists in the workspace."""


def _resolve_document_format(filename: str, content_type: str | None) -> str:
    """Normalize supported document format to 'pdf' or 'markdown'."""
    ext = Path(filename).suffix.lower()
    mime = (content_type or "").split(";")[0].strip().lower()

    if ext in _PDF_EXTENSIONS or mime == "application/pdf":
        return "pdf"
    if ext in _TEXT_EXTENSIONS or mime in {"text/markdown", "text/x-markdown", "text/plain"}:
        return "markdown"

    raise DocumentIngestionError(
        f"Unsupported file type '{filename}'. "
        "Only PDF (.pdf) and Markdown/text (.md, .txt) are supported."
    )


def _extract_chunks(
    doc_format: str,
    raw_bytes: bytes,
) -> tuple[int | None, list[TextChunk]]:
    """Extract page count and normalized chunks from raw uploaded bytes."""
    if doc_format == "pdf":
        try:
            page_count, chunks = extract_pdf_chunks(raw_bytes)
        except ValueError as exc:
            raise DocumentIngestionError(str(exc)) from exc
        if not chunks:
            raise DocumentIngestionError("PDF contains no extractable text.")
        return page_count, chunks

    try:
        text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise DocumentIngestionError("Markdown/text file must be valid UTF-8.") from exc

    chunks = extract_markdown_chunks(text)
    if not chunks:
        raise DocumentIngestionError("Document contains no extractable text.")
    return None, chunks


async def ingest_document(
    session: AsyncSession,
    llm_provider: LLMProvider,
    *,
    workspace_id: uuid.UUID,
    filename: str,
    content_type: str | None,
    raw_bytes: bytes,
) -> Document:
    """Validate, chunk, embed, and store a document within an isolated workspace."""
    await get_workspace(session, workspace_id)

    if not raw_bytes:
        raise DocumentIngestionError("Uploaded file is empty.")

    doc_format = _resolve_document_format(filename, content_type)
    sha256 = hashlib.sha256(raw_bytes).hexdigest()

    existing = await session.scalar(
        select(Document).where(
            Document.workspace_id == workspace_id,
            Document.sha256 == sha256,
        )
    )
    if existing is not None:
        raise DuplicateDocumentError(
            f"Document '{existing.filename}' with identical content "
            "already exists in this workspace."
        )

    page_count, chunks = _extract_chunks(doc_format, raw_bytes)
    vectors = await llm_provider.embed_texts([chunk.content for chunk in chunks])

    if len(vectors) != len(chunks):
        raise DocumentIngestionError(
            f"Embedding count mismatch: expected {len(chunks)}, received {len(vectors)}."
        )

    resolved_content_type = (
        "application/pdf" if doc_format == "pdf" else (content_type or "text/markdown")
    )
    document = Document(
        workspace_id=workspace_id,
        filename=Path(filename).name[:255] or "untitled",
        content_type=resolved_content_type[:100],
        sha256=sha256,
        status="processed",
        page_count=page_count,
        chunk_count=len(chunks),
    )
    session.add(document)
    await session.flush()

    chunk_rows = [
        DocumentChunk(
            workspace_id=workspace_id,
            document_id=document.id,
            chunk_index=chunk.chunk_index,
            page_number=chunk.page_number,
            section_title=chunk.section_title,
            content=chunk.content,
            token_estimate=chunk.token_estimate,
            embedding=vector,
        )
        for chunk, vector in zip(chunks, vectors, strict=True)
    ]
    session.add_all(chunk_rows)
    await session.commit()
    await session.refresh(document)
    return document
