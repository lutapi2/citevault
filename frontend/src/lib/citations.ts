export type CitationSegment =
  | { type: "text"; value: string }
  | { type: "citation"; index: number; raw: string };

const CODE_SEGMENT_RE = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g;

// Matches [5], [1, 2, 3], [1,2], [1-3], [1–3] (hyphen or en-dash),
// avoiding markdown links `[1](url)` and reference defs `[1]: url`.
const CITATION_GROUP_RE =
  /\[(\d+(?:\s*(?:,|-|\u2013)\s*\d+)*)\](?!\s*\(|:\s+\S)/g;

const SPACE_BEFORE_PUNCT_RE =
  /(\[\d+(?:\s*(?:,|-|\u2013)\s*\d+)*\])[ \t\u00A0]+([.,;:!?)\]])/g;

const MAX_RANGE_EXPANSION = 25;

/**
 * Removes extraneous whitespace between a citation marker and trailing punctuation
 * (e.g. `[5] .` -> `[5].`), skipping fenced and inline code blocks.
 */
export function normalizeCitationSpacing(input: string): string {
  if (!input) return "";
  const parts = input.split(CODE_SEGMENT_RE);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      return part.replace(SPACE_BEFORE_PUNCT_RE, "$1$2");
    })
    .join("");
}

function expandCitationBody(body: string): number[] {
  const indices: number[] = [];
  const commaTokens = body.split(",");

  for (const rawToken of commaTokens) {
    const token = rawToken.trim();
    if (!token) continue;

    const rangeMatch = /^(\d+)\s*(?:-|\u2013)\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (end >= start && end - start <= MAX_RANGE_EXPANSION) {
        for (let n = start; n <= end; n += 1) {
          indices.push(n);
        }
      } else {
        indices.push(start, end);
      }
      continue;
    }

    if (/^\d+$/.test(token)) {
      indices.push(Number(token));
    }
  }

  return indices;
}

/**
 * Parses inline prose (outside code blocks) into text and individual citation
 * segments. Expands grouped `[1, 2, 3]`, `[1,2]`, `[1-3]`, `[1–3]` into
 * individual clickable citation segments.
 */
export function parseCitationSegments(text: string): CitationSegment[] {
  if (!text) return [];

  const normalized = text.replace(SPACE_BEFORE_PUNCT_RE, "$1$2");
  const segments: CitationSegment[] = [];
  let lastIndex = 0;

  CITATION_GROUP_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CITATION_GROUP_RE.exec(normalized)) !== null) {
    const matchStart = match.index;
    if (matchStart > lastIndex) {
      segments.push({
        type: "text",
        value: normalized.slice(lastIndex, matchStart),
      });
    }

    const body = match[1];
    const indices = expandCitationBody(body);
    if (indices.length === 0) {
      segments.push({ type: "text", value: match[0] });
    } else {
      for (const index of indices) {
        segments.push({
          type: "citation",
          index,
          raw: `[${index}]`,
        });
      }
    }

    lastIndex = matchStart + match[0].length;
  }

  if (lastIndex < normalized.length) {
    segments.push({
      type: "text",
      value: normalized.slice(lastIndex),
    });
  }

  return segments;
}

/**
 * Parses full Markdown text while ensuring fenced and inline code blocks
 * are preserved verbatim as `{ type: "text" }` segments.
 */
export function parseCitationsSafe(input: string): CitationSegment[] {
  if (!input) return [];
  const parts = input.split(CODE_SEGMENT_RE);
  const result: CitationSegment[] = [];

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    if (i % 2 === 1) {
      result.push({ type: "text", value: part });
    } else {
      result.push(...parseCitationSegments(part));
    }
  }

  return result;
}
