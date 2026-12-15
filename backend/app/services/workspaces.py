import re
import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Document, DocumentChunk, Workspace

_NON_SLUG_RE = re.compile(r"[^a-z0-9]+")


class WorkspaceNotFoundError(LookupError):
    """Raised when a target workspace does not exist."""


class WorkspaceConflictError(ValueError):
    """Raised when a workspace slug already exists."""


def slugify_workspace_name(name: str) -> str:
    """Convert a human workspace name into a URL-safe slug."""
    slug = _NON_SLUG_RE.sub("-", name.strip().lower()).strip("-")
    if not slug:
        raise ValueError("Workspace name must contain alphanumeric characters.")
    return slug[:120]


async def create_workspace(
    session: AsyncSession,
    *,
    name: str,
    slug: str | None = None,
) -> Workspace:
    """Create and persist a new tenant workspace."""
    resolved_slug = slugify_workspace_name(slug or name)
    existing = await session.scalar(select(Workspace).where(Workspace.slug == resolved_slug))
    if existing is not None:
        raise WorkspaceConflictError(f"Workspace with slug '{resolved_slug}' already exists.")

    workspace = Workspace(name=name.strip(), slug=resolved_slug)
    session.add(workspace)
    await session.commit()
    await session.refresh(workspace)
    return workspace


async def list_workspaces(session: AsyncSession) -> Sequence[Workspace]:
    """List all workspaces ordered by creation time."""
    result = await session.scalars(select(Workspace).order_by(Workspace.created_at.desc()))
    return result.all()


async def get_workspace(session: AsyncSession, workspace_id: uuid.UUID) -> Workspace:
    """Fetch a workspace by ID or raise WorkspaceNotFoundError."""
    workspace = await session.get(Workspace, workspace_id)
    if workspace is None:
        raise WorkspaceNotFoundError(f"Workspace '{workspace_id}' not found.")
    return workspace


async def list_workspace_documents(
    session: AsyncSession,
    workspace_id: uuid.UUID,
) -> Sequence[Document]:
    """List documents strictly scoped to the given workspace."""
    await get_workspace(session, workspace_id)
    stmt = (
        select(Document)
        .where(Document.workspace_id == workspace_id)
        .order_by(Document.created_at.desc())
    )
    result = await session.scalars(stmt)
    return result.all()


async def get_workspace_document(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    document_id: uuid.UUID,
) -> Document | None:
    """Fetch a single document only if it belongs to `workspace_id`."""
    stmt = select(Document).where(
        Document.id == document_id,
        Document.workspace_id == workspace_id,
    )
    return await session.scalar(stmt)


async def delete_workspace_document(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    document_id: uuid.UUID,
) -> bool:
    """Delete a document scoped to `workspace_id`. Returns False if not found."""
    document = await get_workspace_document(session, workspace_id, document_id)
    if document is None:
        return False
    await session.delete(document)
    await session.commit()
    return True


async def list_document_chunks(
    session: AsyncSession,
    workspace_id: uuid.UUID,
    document_id: uuid.UUID,
) -> Sequence[DocumentChunk] | None:
    """List ordered chunks for a document scoped strictly to `workspace_id`."""
    document = await get_workspace_document(session, workspace_id, document_id)
    if document is None:
        return None
    stmt = (
        select(DocumentChunk)
        .where(
            DocumentChunk.workspace_id == workspace_id,
            DocumentChunk.document_id == document_id,
        )
        .order_by(DocumentChunk.chunk_index.asc())
    )
    result = await session.scalars(stmt)
    return result.all()
