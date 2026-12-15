import assert from "node:assert/strict";
import test from "node:test";

import { normalizeCitationSpacing, parseCitationsSafe } from "./citations.ts";

test("1. parses single citation [5]", () => {
  const segs = parseCitationsSafe("Según el reporte [5].");
  assert.deepEqual(segs, [
    { type: "text", value: "Según el reporte " },
    { type: "citation", index: 5, raw: "[5]" },
    { type: "text", value: "." },
  ]);
});

test("2. removes whitespace before trailing punctuation ([5] . -> [5].)", () => {
  const segs = parseCitationsSafe("Dato verificado [5] . Otra frase [2] , y [3] ; fin [4] !");
  assert.deepEqual(segs, [
    { type: "text", value: "Dato verificado " },
    { type: "citation", index: 5, raw: "[5]" },
    { type: "text", value: ". Otra frase " },
    { type: "citation", index: 2, raw: "[2]" },
    { type: "text", value: ", y " },
    { type: "citation", index: 3, raw: "[3]" },
    { type: "text", value: "; fin " },
    { type: "citation", index: 4, raw: "[4]" },
    { type: "text", value: "!" },
  ]);
});

test("3. expands comma-separated citations [1, 2, 3] and [1,2]", () => {
  const segs = parseCitationsSafe("Fuentes [1, 2, 3] y [1,2].");
  assert.deepEqual(segs, [
    { type: "text", value: "Fuentes " },
    { type: "citation", index: 1, raw: "[1]" },
    { type: "citation", index: 2, raw: "[2]" },
    { type: "citation", index: 3, raw: "[3]" },
    { type: "text", value: " y " },
    { type: "citation", index: 1, raw: "[1]" },
    { type: "citation", index: 2, raw: "[2]" },
    { type: "text", value: "." },
  ]);
});

test("4. expands hyphen range [1-3] into individual chips", () => {
  const segs = parseCitationsSafe("Ver [1-3].");
  assert.deepEqual(segs, [
    { type: "text", value: "Ver " },
    { type: "citation", index: 1, raw: "[1]" },
    { type: "citation", index: 2, raw: "[2]" },
    { type: "citation", index: 3, raw: "[3]" },
    { type: "text", value: "." },
  ]);
});

test("5. expands en-dash range [1–3] into individual chips", () => {
  const segs = parseCitationsSafe("Ver [1\u20133].");
  assert.deepEqual(segs, [
    { type: "text", value: "Ver " },
    { type: "citation", index: 1, raw: "[1]" },
    { type: "citation", index: 2, raw: "[2]" },
    { type: "citation", index: 3, raw: "[3]" },
    { type: "text", value: "." },
  ]);
});

test("6. handles adjacent citations [1][2]", () => {
  const segs = parseCitationsSafe("Confirmado [1][2].");
  assert.deepEqual(segs, [
    { type: "text", value: "Confirmado " },
    { type: "citation", index: 1, raw: "[1]" },
    { type: "citation", index: 2, raw: "[2]" },
    { type: "text", value: "." },
  ]);
});

test("7. preserves edge indices [0] and [99] as citation tokens so UI can render disabled chip", () => {
  const segs = parseCitationsSafe("Borde [0] y fantasma [99].");
  assert.deepEqual(segs, [
    { type: "text", value: "Borde " },
    { type: "citation", index: 0, raw: "[0]" },
    { type: "text", value: " y fantasma " },
    { type: "citation", index: 99, raw: "[99]" },
    { type: "text", value: "." },
  ]);
});

test("8. does NOT touch [n] inside fenced code blocks", () => {
  const input = "Texto [1]\n```ts\nconst arr = items[1];\nconst b = map[2, 3];\n```\nFin [2].";
  const segs = parseCitationsSafe(input);
  assert.deepEqual(segs, [
    { type: "text", value: "Texto " },
    { type: "citation", index: 1, raw: "[1]" },
    { type: "text", value: "\n" },
    { type: "text", value: "```ts\nconst arr = items[1];\nconst b = map[2, 3];\n```" },
    { type: "text", value: "\nFin " },
    { type: "citation", index: 2, raw: "[2]" },
    { type: "text", value: "." },
  ]);
});

test("9. does NOT touch [n] inside inline code", () => {
  const segs = parseCitationsSafe("El índice `items[5] .` no cambia [1] .");
  assert.deepEqual(segs, [
    { type: "text", value: "El índice " },
    { type: "text", value: "`items[5] .`" },
    { type: "text", value: " no cambia " },
    { type: "citation", index: 1, raw: "[1]" },
    { type: "text", value: "." },
  ]);
});

test("10. ignores markdown links [1](https://example.com) and non-numeric brackets [abc]", () => {
  const segs = parseCitationsSafe("Ver [1](https://example.com) y [nota] en [2].");
  assert.deepEqual(segs, [
    { type: "text", value: "Ver [1](https://example.com) y [nota] en " },
    { type: "citation", index: 2, raw: "[2]" },
    { type: "text", value: "." },
  ]);
});

test("11. normalizeCitationSpacing cleans spacing outside code only", () => {
  assert.equal(
    normalizeCitationSpacing("Texto [1] . Y `arr[2] .` aquí [3, 4] , listo."),
    "Texto [1]. Y `arr[2] .` aquí [3, 4], listo."
  );
});
