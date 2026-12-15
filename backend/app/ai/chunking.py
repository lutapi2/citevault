import io
import re
from dataclasses import dataclass

from pypdf import PdfReader

_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$")


@dataclass(frozen=True, slots=True)
class TextChunk:
    """Extracted document chunk with page or heading citation metadata."""

    chunk_index: int
    content: str
    page_number: int | None
    section_title: str | None
    token_estimate: int


def estimate_tokens(text: str) -> int:
    """Estimate token count conservatively from character length."""
    return max(1, (len(text) + 3) // 4)


def normalize_text(text: str) -> str:
    """Normalize line endings and collapse excessive blank lines."""
    cleaned = text.replace("\r\n", "\n").replace("\r", "\n")
    cleaned = re.sub(r"[ \t]+\n", "\n", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def chunk_text(
    text: str,
    *,
    max_chars: int = 1200,
    overlap_chars: int = 200,
) -> list[str]:
    """Split text into overlapping chunks preferring paragraph or word boundaries."""
    if max_chars <= 0:
        raise ValueError("max_chars must be positive")
    if overlap_chars < 0 or overlap_chars >= max_chars:
        raise ValueError("overlap_chars must be >= 0 and < max_chars")

    normalized = normalize_text(text)
    if not normalized:
        return []
    if len(normalized) <= max_chars:
        return [normalized]

    chunks: list[str] = []
    start = 0
    total_len = len(normalized)

    while start < total_len:
        end = min(start + max_chars, total_len)
        if end < total_len:
            split_at = _find_split_boundary(normalized, start, end)
            if split_at > start:
                end = split_at

        piece = normalized[start:end].strip()
        if piece:
            chunks.append(piece)

        if end >= total_len:
            break

        next_start = max(end - overlap_chars, start + 1)
        if next_start < end:
            # Advance to a whitespace boundary so overlap doesn't begin mid-word.
            while next_start < end and not normalized[next_start].isspace():
                next_start += 1
            while next_start < end and normalized[next_start].isspace():
                next_start += 1
            if next_start >= end:
                next_start = max(end - overlap_chars, start + 1)
        start = next_start

    return chunks


def _find_split_boundary(text: str, start: int, end: int) -> int:
    """Locate the cleanest natural split point before `end`."""
    min_pos = start + (end - start) // 2
    for separator in ("\n\n", "\n", ". ", " "):
        idx = text.rfind(separator, min_pos, end)
        if idx != -1:
            return idx + (1 if separator == ". " else 0)
    return end


def extract_pdf_chunks(
    data: bytes,
    *,
    max_chars: int = 1200,
    overlap_chars: int = 200,
) -> tuple[int, list[TextChunk]]:
    """Extract page-attributed chunks from a PDF byte payload."""
    try:
        reader = PdfReader(io.BytesIO(data))
    except Exception as exc:  # noqa: BLE001
        raise ValueError(f"Failed to parse PDF document: {exc}") from exc

    page_count = len(reader.pages)
    chunks: list[TextChunk] = []

    for page_idx, page in enumerate(reader.pages, start=1):
        page_text = page.extract_text() or ""
        for piece in chunk_text(page_text, max_chars=max_chars, overlap_chars=overlap_chars):
            chunks.append(
                TextChunk(
                    chunk_index=len(chunks),
                    content=piece,
                    page_number=page_idx,
                    section_title=None,
                    token_estimate=estimate_tokens(piece),
                )
            )

    return page_count, chunks


def extract_markdown_chunks(
    text: str,
    *,
    max_chars: int = 1200,
    overlap_chars: int = 200,
) -> list[TextChunk]:
    """Extract heading-attributed chunks from Markdown or plain text."""
    normalized = normalize_text(text)
    if not normalized:
        return []

    sections: list[tuple[str | None, str]] = []
    current_heading: str | None = None
    buffer: list[str] = []

    for line in normalized.split("\n"):
        match = _HEADING_RE.match(line)
        if match:
            if buffer:
                body = "\n".join(buffer).strip()
                if body:
                    sections.append((current_heading, body))
                buffer = []
            current_heading = match.group(2).strip()[:255]
            buffer.append(line)
        else:
            buffer.append(line)

    if buffer:
        body = "\n".join(buffer).strip()
        if body:
            sections.append((current_heading, body))

    chunks: list[TextChunk] = []
    for section_title, section_body in sections:
        for piece in chunk_text(section_body, max_chars=max_chars, overlap_chars=overlap_chars):
            chunks.append(
                TextChunk(
                    chunk_index=len(chunks),
                    content=piece,
                    page_number=None,
                    section_title=section_title,
                    token_estimate=estimate_tokens(piece),
                )
            )

    return chunks
