import pytest

from app.ai.chunking import chunk_text, extract_markdown_chunks, extract_pdf_chunks


def _build_two_page_pdf(page_texts: list[str]) -> bytes:
    """Construct a minimal valid multi-page PDF byte payload with text streams."""
    objects: list[bytes] = []

    # 1: Catalog, 2: Pages (placeholder), then pairs of (Page, ContentStream), and Font at the end.
    font_obj_num = 3 + len(page_texts) * 2
    kids_refs = " ".join(f"{3 + i * 2} 0 R" for i in range(len(page_texts)))

    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    objects.append(
        f"2 0 obj\n<< /Type /Pages /Kids [{kids_refs}] "
        f"/Count {len(page_texts)} >>\nendobj\n".encode("ascii")
    )

    for i, text in enumerate(page_texts):
        page_num = 3 + i * 2
        content_num = page_num + 1
        escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        stream = f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1")
        objects.append(
            (
                f"{page_num} 0 obj\n"
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                f"/Resources << /Font << /F1 {font_obj_num} 0 R >> >> "
                f"/Contents {content_num} 0 R >>\nendobj\n"
            ).encode("ascii")
        )
        objects.append(
            f"{content_num} 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("ascii")
            + stream
            + b"\nendstream\nendobj\n"
        )

    objects.append(
        f"{font_obj_num} 0 obj\n<< /Type /Font /Subtype /Type1 "
        f"/BaseFont /Helvetica >>\nendobj\n".encode("ascii")
    )

    buffer = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(buffer))
        buffer.extend(obj)

    xref_pos = len(buffer)
    buffer.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("ascii"))
    for offset in offsets[1:]:
        buffer.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
    buffer.extend(
        (
            f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n"
        ).encode("ascii")
    )
    return bytes(buffer)


def test_chunk_text_splits_with_overlap_and_validates_args() -> None:
    """Verify chunking splits long text cleanly with overlap."""
    text = " ".join(f"word{i}" for i in range(60))
    chunks = chunk_text(text, max_chars=80, overlap_chars=15)
    assert len(chunks) > 2
    assert all(len(c) <= 80 for c in chunks)

    with pytest.raises(ValueError):
        chunk_text("hello", max_chars=0)
    with pytest.raises(ValueError):
        chunk_text("hello", max_chars=50, overlap_chars=50)


def test_extract_markdown_chunks_tracks_headings() -> None:
    """Verify Markdown extraction associates chunks with nearest heading."""
    md = (
        "# Introduction\n"
        "CiteVault provides verifiable citations.\n\n"
        "## Hybrid Search\n"
        "Combines pgvector cosine distance with full-text ranking.\n"
    )
    chunks = extract_markdown_chunks(md, max_chars=500, overlap_chars=50)
    assert len(chunks) == 2
    assert chunks[0].section_title == "Introduction"
    assert chunks[0].page_number is None
    assert chunks[0].chunk_index == 0
    assert chunks[1].section_title == "Hybrid Search"
    assert chunks[1].chunk_index == 1


def test_extract_pdf_chunks_tracks_page_numbers() -> None:
    """Verify PDF extraction preserves 1-based page numbers for citations."""
    pdf_bytes = _build_two_page_pdf(
        [
            "Page one introduces vector search.",
            "Page two covers reciprocal rank fusion.",
        ]
    )
    page_count, chunks = extract_pdf_chunks(pdf_bytes, max_chars=500, overlap_chars=50)
    assert page_count == 2
    assert len(chunks) == 2
    assert chunks[0].page_number == 1
    assert "vector search" in chunks[0].content
    assert chunks[1].page_number == 2
    assert "reciprocal rank fusion" in chunks[1].content
