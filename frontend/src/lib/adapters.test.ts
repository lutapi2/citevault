import assert from "node:assert/strict";
import test from "node:test";

import {
  findPassageOffsets,
  normalizeCitation,
  shouldUseMonospace,
} from "./adapters.ts";
import type { Citation } from "./types.ts";

test("findPassageOffsets prefers explicit backend offsets when valid", () => {
  const range = findPassageOffsets("Hello world, this is CiteVault.", "ignored", 6, 11);
  assert.deepEqual(range, { start: 6, end: 11 });
});

test("findPassageOffsets locates excerpt with whitespace differences", () => {
  const content = "First line.\nSecond   line   of   the   passage.\nThird line.";
  const excerpt = "Second line of the passage...";
  const range = findPassageOffsets(content, excerpt);
  assert.ok(range !== null);
  assert.equal(content.slice(range.start, range.end), "Second   line   of   the   passage");
});

test("normalizeCitation adapts optional bm25_score, hybrid_score, and page", () => {
  const raw: Citation = {
    index: 1,
    chunk_id: "c1",
    document_id: "d1",
    filename: "guide.pdf",
    chunk_index: 0,
    page_number: null,
    section_title: null,
    excerpt: "important claim",
    content: "Prefix text. important claim Suffix text.",
    vector_score: 0.88,
    fts_score: null,
    rrf_score: 0.032,
    bm25_score: 0.45,
    hybrid_score: 0.91,
    page: 4,
  };
  const norm = normalizeCitation(raw);
  assert.equal(norm.pageNumber, 4);
  assert.equal(norm.bm25Score, 0.45);
  assert.equal(norm.hybridScore, 0.91);
  assert.deepEqual(norm.passageRange, { start: 13, end: 28 });
});

test("shouldUseMonospace detects pipe tables and chord charts, not prose", () => {
  assert.equal(shouldUseMonospace("Esta es una oración normal de un contrato legal."), false);
  assert.equal(
    shouldUseMonospace("| Col A | Col B |\n| --- | --- |\n| 1 | 2 |"),
    true
  );
  assert.equal(
    shouldUseMonospace("Am   G   F   E7\nLetra de prueba\nDm   G   C   Am"),
    true
  );
});
