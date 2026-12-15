import assert from "node:assert/strict";
import test from "node:test";

import { normalizeMarkdown } from "./markdown.ts";

test("converts unicode bullets to standard markdown lists", () => {
  const input = "• Primer punto\n◦ Segundo punto\n▪ Tercer punto";
  assert.equal(
    normalizeMarkdown(input),
    "- Primer punto\n- Segundo punto\n- Tercer punto"
  );
});

test("disambiguates * *\"...\"* nested/literal asterisk bullets", () => {
  const input = '* *"Texto citado literalmente."*\n* *"Otro pasaje."*';
  const expected = '- *"Texto citado literalmente."*\n- *"Otro pasaje."*';
  assert.equal(normalizeMarkdown(input), expected);
});

test("fixes spaces inside bold and italic emphasis markers", () => {
  assert.equal(normalizeMarkdown("Esto es ** muy importante ** hoy."), "Esto es **muy importante** hoy.");
  assert.equal(normalizeMarkdown('- * "Cita" *'), '- *"Cita"*');
});

test("fixes missing space after dash list bullet without touching horizontal rules", () => {
  assert.equal(normalizeMarkdown("-Elemento uno\n---\n-5 grados"), "- Elemento uno\n---\n-5 grados");
});

test("closes dangling bold marker while streaming", () => {
  assert.equal(normalizeMarkdown("Texto **en curso", { isStreaming: true }), "Texto **en curso**");
  assert.equal(normalizeMarkdown("Texto **completo**", { isStreaming: true }), "Texto **completo**");
});

test("never modifies code blocks or inline code", () => {
  const input = "Usa `* *\"no tocar\"*` y:\n```md\n* *\"literal\"*\n• bullet\n```";
  assert.equal(normalizeMarkdown(input), input);
});
