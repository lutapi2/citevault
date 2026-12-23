import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.base import LLMProvider
from app.ai.gemini import LLMProviderError
from app.api.deps import get_document_storage_dep, get_llm_provider_dep, get_redis_cache_dep
from app.core.config import Settings, get_settings
from app.core.redis_cache import RedisCache
from app.core.storage import S3DocumentStorage
from app.db.session import get_db_session
from app.services.ingestion import (
    DocumentIngestionError,
    DuplicateDocumentError,
    ingest_document,
)
from app.services.workspaces import (
    delete_workspace_document,
    get_workspace_document,
    list_document_chunks,
    list_workspace_documents,
)

router = APIRouter(prefix="/workspaces/{workspace_id}/documents", tags=["documents"])


class DocumentResponse(BaseModel):
    """Serialized ingested document metadata."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    filename: str
    content_type: str
    sha256: str
    status: str
    page_count: int | None
    chunk_count: int
    created_at: datetime


class DocumentChunkResponse(BaseModel):
    """Serialized document chunk for the interactive source viewer."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    document_id: uuid.UUID
    chunk_index: int
    page_number: int | None
    section_title: str | None
    content: str
    token_estimate: int


class DocumentDownloadUrlResponse(BaseModel):
    """Time-limited presigned AWS S3 download URL for a source document."""

    document_id: uuid.UUID
    filename: str
    url: str
    expires_in_seconds: int


@router.post("", response_model=DocumentResponse, status_code=status.HTTP_201_CREATED)
async def upload_document_endpoint(
    workspace_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_db_session)],
    llm_provider: Annotated[LLMProvider, Depends(get_llm_provider_dep)],
    cache: Annotated[RedisCache, Depends(get_redis_cache_dep)],
    storage: Annotated[S3DocumentStorage, Depends(get_document_storage_dep)],
    settings: Annotated[Settings, Depends(get_settings)],
    file: Annotated[UploadFile, File()],
) -> DocumentResponse:
    """Upload, chunk, embed, and index a PDF or Markdown document in a workspace."""
    raw_bytes = await file.read()
    if len(raw_bytes) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed size of {settings.max_upload_bytes} bytes.",
        )

    try:
        document = await ingest_document(
            session,
            llm_provider,
            workspace_id=workspace_id,
            filename=file.filename or "untitled",
            content_type=file.content_type,
            raw_bytes=raw_bytes,
        )
    except DuplicateDocumentError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except DocumentIngestionError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except LLMProviderError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    if storage.enabled:
        storage.upload_document(
            workspace_id=workspace_id,
            sha256=document.sha256,
            filename=document.filename,
            content_type=document.content_type,
            raw_bytes=raw_bytes,
        )
    await cache.invalidate_workspace(workspace_id)
    return DocumentResponse.model_validate(document)


@router.get("", response_model=list[DocumentResponse])
async def list_documents_endpoint(
    workspace_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> list[DocumentResponse]:
    """List documents belonging to a workspace."""
    documents = await list_workspace_documents(session, workspace_id)
    return [DocumentResponse.model_validate(doc) for doc in documents]


@router.get("/{document_id}", response_model=DocumentResponse)
async def get_document_endpoint(
    workspace_id: uuid.UUID,
    document_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> DocumentResponse:
    """Fetch a document only if it resides in the specified workspace."""
    document = await get_workspace_document(session, workspace_id, document_id)
    if document is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    return DocumentResponse.model_validate(document)


@router.get("/{document_id}/chunks", response_model=list[DocumentChunkResponse])
async def list_document_chunks_endpoint(
    workspace_id: uuid.UUID,
    document_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> list[DocumentChunkResponse]:
    """Inspect ordered chunks for a document inside `workspace_id`."""
    chunks = await list_document_chunks(session, workspace_id, document_id)
    if chunks is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    return [DocumentChunkResponse.model_validate(chunk) for chunk in chunks]


@router.get("/{document_id}/download-url", response_model=DocumentDownloadUrlResponse)
async def get_document_download_url_endpoint(
    workspace_id: uuid.UUID,
    document_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_db_session)],
    storage: Annotated[S3DocumentStorage, Depends(get_document_storage_dep)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> DocumentDownloadUrlResponse:
    """Return a time-limited presigned AWS S3 URL to inspect the original document."""
    document = await get_workspace_document(session, workspace_id, document_id)
    if document is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    if not storage.enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AWS S3 document storage is not configured.",
        )
    url = storage.generate_download_url(
        workspace_id=workspace_id,
        sha256=document.sha256,
        filename=document.filename,
        expires_in_seconds=settings.s3_presigned_url_expires_seconds,
    )
    if not url:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to generate presigned download URL.",
        )
    return DocumentDownloadUrlResponse(
        document_id=document.id,
        filename=document.filename,
        url=url,
        expires_in_seconds=settings.s3_presigned_url_expires_seconds,
    )


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document_endpoint(
    workspace_id: uuid.UUID,
    document_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_db_session)],
    cache: Annotated[RedisCache, Depends(get_redis_cache_dep)],
    storage: Annotated[S3DocumentStorage, Depends(get_document_storage_dep)],
) -> Response:
    """Delete a document scoped to the specified workspace."""
    document = await get_workspace_document(session, workspace_id, document_id)
    if document is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    deleted = await delete_workspace_document(session, workspace_id, document_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    if storage.enabled:
        storage.delete_document(
            workspace_id=workspace_id,
            sha256=document.sha256,
            filename=document.filename,
        )
    await cache.invalidate_workspace(workspace_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
