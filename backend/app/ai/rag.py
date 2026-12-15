import re
import uuid
from dataclasses import dataclass

from app.ai.retrieval import RetrievedChunk

_BRACKET_CITATION_RE = re.compile(r"\[([0-9,\s]+)\]")

NO_CONTEXT_MESSAGE = (
    "No relevant passages were found in this workspace's indexed documents "
    "to answer that question."
)

SYSTEM_PROMPT = (
    "You are CiteVault, a verifiable technical document assistant.\n"
    "Answer the user's question using ONLY the numbered source excerpts provided below.\n\n"
    "Strict citation rules:\n"
    "1. Cite supporting sources inline using square brackets like [1] or [2] "
    "immediately after the claim they support.\n"
    "2. Only cite source numbers that exist in the provided context ([1] through [N]).\n"
    "3. Never fabricate facts, numbers, or citations. If the provided sources do not "
    "contain enough information to answer, state clearly what is missing.\n"
    "4. Respond in the same language as the user's question."
)


@dataclass(frozen=True, slots=True)
class CitationItem:
    """Numbered source citation mapped 1-to-1 with inline [N] markers."""

    index: int
    chunk_id: uuid.UUID
    document_id: uuid.UUID
    filename: str
    chunk_index: int
    page_number: int | None
    section_title: str | None
    excerpt: str
    content: str
    vector_score: float | None
    fts_score: float | None
    rrf_score: float


def _make_excerpt(content: str, max_chars: int = 240) -> str:
    """Create a single-line preview excerpt for citation cards."""
    compact = " ".join(content.split())
    if len(compact) <= max_chars:
        return compact
    return compact[: max_chars - 3].rstrip() + "..."


def build_citations(chunks: list[RetrievedChunk]) -> list[CitationItem]:
    """Assign 1-based citation numbers to fused retrieval chunks."""
    return [
        CitationItem(
            index=idx,
            chunk_id=chunk.chunk_id,
            document_id=chunk.document_id,
            filename=chunk.filename,
            chunk_index=chunk.chunk_index,
            page_number=chunk.page_number,
            section_title=chunk.section_title,
            excerpt=_make_excerpt(chunk.content),
            content=chunk.content,
            vector_score=chunk.vector_score,
            fts_score=chunk.fts_score,
            rrf_score=chunk.rrf_score,
        )
        for idx, chunk in enumerate(chunks, start=1)
    ]


def format_source_header(citation: CitationItem) -> str:
    """Format human-readable source location metadata for prompts."""
    location_parts: list[str] = [citation.filename]
    if citation.page_number is not None:
        location_parts.append(f"p. {citation.page_number}")
    if citation.section_title:
        location_parts.append(f"section: {citation.section_title}")
    return " | ".join(location_parts)


def build_rag_prompts(
    question: str,
    chunks: list[RetrievedChunk],
) -> tuple[str, str, list[CitationItem]]:
    """Build grounded system/user prompts and matching [1..N] citations."""
    citations = build_citations(chunks)
    context_blocks = [
        f"[{c.index}] ({format_source_header(c)})\n{c.content}"
        for c in citations
    ]
    context_text = "\n\n---\n\n".join(context_blocks)
    user_prompt = (
        f"Sources:\n{context_text}\n\n"
        f"Question: {question.strip()}\n\n"
        "Provide a clear, accurate answer with inline [n] citations."
    )
    return SYSTEM_PROMPT, user_prompt, citations


def extract_used_citation_indices(answer: str, max_index: int) -> list[int]:
    """Extract unique, valid 1-based citation numbers referenced in `answer`."""
    if max_index <= 0 or not answer:
        return []

    seen: set[int] = set()
    ordered: list[int] = []
    for match in _BRACKET_CITATION_RE.finditer(answer):
        raw_group = match.group(1)
        for token in raw_group.split(","):
            token = token.strip()
            if not token.isdigit():
                continue
            num = int(token)
            if 1 <= num <= max_index and num not in seen:
                seen.add(num)
                ordered.append(num)
    return ordered
