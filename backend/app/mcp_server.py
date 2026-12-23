"""Model Context Protocol (MCP) server exposing CiteVault hybrid RAG tools."""

import uuid
from typing import Any

from pydantic import BaseModel, Field

from app.ai.evals import compute_heuristic_groundedness, judge_groundedness_with_llm
from app.ai.factory import get_llm_provider
from app.core.config import get_settings
from app.db.session import get_session_factory
from app.services.query import run_hybrid_search
from app.services.workspaces import list_workspaces as db_list_workspaces


class WorkspaceSummaryToolOutput(BaseModel):
    """Serialized workspace summary returned to MCP clients."""

    id: str
    name: str
    slug: str


class CitationToolOutput(BaseModel):
    """Grounded citation fragment returned by hybrid RRF search."""

    index: int
    document_id: str
    filename: str
    page_number: int | None
    section_title: str | None
    excerpt: str
    rrf_score: float


class GroundednessCheckOutput(BaseModel):
    """Verification report checking whether a claim is supported by workspace evidence."""

    claim: str
    workspace_id: str
    groundedness_score: float = Field(ge=0.0, le=1.0)
    citation_coverage: float = Field(ge=0.0, le=1.0)
    judge_reason: str | None = None
    citations: list[CitationToolOutput]


async def list_workspaces_tool() -> list[dict[str, Any]]:
    """List available CiteVault document workspaces."""
    settings = get_settings()
    session_factory = get_session_factory(settings.database_url)
    async with session_factory() as session:
        workspaces = await db_list_workspaces(session)
        return [
            WorkspaceSummaryToolOutput(
                id=str(ws.id),
                name=ws.name,
                slug=ws.slug,
            ).model_dump()
            for ws in workspaces
        ]


async def hybrid_search_citations_tool(
    workspace_id: str,
    query: str,
    top_k: int = 5,
) -> list[dict[str, Any]]:
    """Run hybrid vector + full-text RRF search and return page-level citations."""
    parsed_workspace_id = uuid.UUID(workspace_id)
    clamped_k = max(1, min(top_k, 20))
    settings = get_settings()
    llm_provider = get_llm_provider(settings)

    session_factory = get_session_factory(settings.database_url)
    async with session_factory() as session:
        citations = await run_hybrid_search(
            session,
            llm_provider,
            workspace_id=parsed_workspace_id,
            query=query,
            top_k=clamped_k,
        )
        return [
            CitationToolOutput(
                index=c.index,
                document_id=str(c.document_id),
                filename=c.filename,
                page_number=c.page_number,
                section_title=c.section_title,
                excerpt=c.excerpt,
                rrf_score=round(c.rrf_score, 6),
            ).model_dump()
            for c in citations
        ]


async def verify_claim_groundedness_tool(
    workspace_id: str,
    claim: str,
    top_k: int = 5,
    use_llm_judge: bool = False,
) -> dict[str, Any]:
    """Verify whether a factual claim is grounded in workspace documents."""
    parsed_workspace_id = uuid.UUID(workspace_id)
    clamped_k = max(1, min(top_k, 15))
    settings = get_settings()
    llm_provider = get_llm_provider(settings)

    session_factory = get_session_factory(settings.database_url)
    async with session_factory() as session:
        citations = await run_hybrid_search(
            session,
            llm_provider,
            workspace_id=parsed_workspace_id,
            query=claim,
            top_k=clamped_k,
        )
        groundedness, coverage = compute_heuristic_groundedness(claim, citations)
        judge_reason: str | None = None
        if use_llm_judge and citations:
            judged = await judge_groundedness_with_llm(
                llm_provider,
                question="Is the following claim strictly supported by the sources?",
                answer=claim,
                citations=citations,
            )
            if judged is not None:
                groundedness, judge_reason = judged

        return GroundednessCheckOutput(
            claim=claim,
            workspace_id=str(parsed_workspace_id),
            groundedness_score=groundedness,
            citation_coverage=coverage,
            judge_reason=judge_reason,
            citations=[
                CitationToolOutput(
                    index=c.index,
                    document_id=str(c.document_id),
                    filename=c.filename,
                    page_number=c.page_number,
                    section_title=c.section_title,
                    excerpt=c.excerpt,
                    rrf_score=round(c.rrf_score, 6),
                )
                for c in citations
            ],
        ).model_dump()


def create_mcp_server() -> Any:
    """Instantiate the FastMCP server exposing CiteVault RAG tools."""
    from mcp.server.fastmcp import FastMCP

    mcp = FastMCP("CiteVault")
    mcp.tool(name="list_workspaces")(list_workspaces_tool)
    mcp.tool(name="hybrid_search_citations")(hybrid_search_citations_tool)
    mcp.tool(name="verify_claim_groundedness")(verify_claim_groundedness_tool)
    return mcp


def main() -> None:
    """Run the CiteVault MCP server over stdio."""
    server = create_mcp_server()
    server.run()


if __name__ == "__main__":
    main()
