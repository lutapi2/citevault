import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db_session
from app.services.workspaces import (
    WorkspaceConflictError,
    create_workspace,
    get_workspace,
    list_workspaces,
)

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


class WorkspaceCreateRequest(BaseModel):
    """Payload to create an isolated tenant workspace."""

    name: str = Field(min_length=1, max_length=120)
    slug: str | None = Field(default=None, min_length=1, max_length=120)


class WorkspaceResponse(BaseModel):
    """Serialized workspace metadata."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    created_at: datetime


@router.post("", response_model=WorkspaceResponse, status_code=status.HTTP_201_CREATED)
async def create_workspace_endpoint(
    payload: WorkspaceCreateRequest,
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> WorkspaceResponse:
    """Create a new workspace with a unique slug."""
    try:
        workspace = await create_workspace(
            session,
            name=payload.name,
            slug=payload.slug,
        )
    except WorkspaceConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return WorkspaceResponse.model_validate(workspace)


@router.get("", response_model=list[WorkspaceResponse])
async def list_workspaces_endpoint(
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> list[WorkspaceResponse]:
    """List available workspaces."""
    workspaces = await list_workspaces(session)
    return [WorkspaceResponse.model_validate(ws) for ws in workspaces]


@router.get("/{workspace_id}", response_model=WorkspaceResponse)
async def get_workspace_endpoint(
    workspace_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_db_session)],
) -> WorkspaceResponse:
    """Retrieve metadata for a single workspace."""
    workspace = await get_workspace(session, workspace_id)
    return WorkspaceResponse.model_validate(workspace)
