import assert from "node:assert/strict";
import test from "node:test";

import { formatConversationMarkdown } from "./exportMarkdown.ts";
import type { ChatMessage } from "./types.ts";

test("formats conversation messages and citations into Markdown", () => {
  const messages: ChatMessage[] = [
    {
      id: "m1",
      question: "¿Cuál es el límite de carga?",
      answer: "El límite es 10 MB [1].",
      citations: [
        {
          index: 1,
          chunk_id: "c1",
          document_id: "d1",
          filename: "manual.pdf",
          chunk_index: 0,
          page_number: 3,
          section_title: null,
          excerpt: "El límite máximo de carga es 10 MB.",
          content: "El límite máximo de carga es 10 MB.",
          vector_score: 0.9,
          fts_score: 0.5,
          rrf_score: 0.03,
        },
      ],
      usedCitations: [1],
      latencyMs: 1200,
      totalTokensEstimate: 120,
      isStreaming: false,
      error: null,
    },
  ];

  const md = formatConversationMarkdown(messages, "Legal");
  assert.match(md, /# CiteVault — Legal/);
  assert.match(md, /## 1\. ¿Cuál es el límite de carga\?/);
  assert.match(md, /El límite es 10 MB \[1\]\./);
  assert.match(md, /\*\*\[1\] manual\.pdf\*\* \(p\. 3\): El límite máximo/);
});
