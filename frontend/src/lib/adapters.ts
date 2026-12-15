import type { Citation, DocumentItem } from "./types";

export interface PassageRange {
  start: number;
  end: number;
}

export interface NormalizedCitation extends Citation {
  pageNumber: number | null;
  vectorScore: number | null;
  bm25Score: number | null;
  hybridScore: number;
  passageRange: PassageRange | null;
}

export interface NormalizedDocument extends DocumentItem {
  sizeBytes: number | null;
  normalizedStatus: "processing" | "processed" | "error";
}

function clampOffset(value: number, max: number): number {
  return Math.max(0, Math.min(value, max));
}

/**
 * Resolves the character range [start, end) of the cited passage inside `content`.
 * Uses explicit backend offsets when valid; otherwise falls back to locating
 * `excerpt` inside `content` (exact or whitespace-normalized match).
 */
export function findPassageOffsets(
  content: string,
  excerpt: string,
  explicitStart?: number | null,
  explicitEnd?: number | null
): PassageRange | null {
  if (!content) return null;

  if (
    typeof explicitStart === "number" &&
    typeof explicitEnd === "number" &&
    Number.isFinite(explicitStart) &&
    Number.isFinite(explicitEnd) &&
    explicitEnd > explicitStart &&
    explicitStart >= 0 &&
    explicitStart < content.length
  ) {
    return {
      start: clampOffset(explicitStart, content.length),
      end: clampOffset(explicitEnd, content.length),
    };
  }

  const cleanedExcerpt = excerpt.replace(/\.\.\.$/, "").trim();
  if (!cleanedExcerpt) {
    return null;
  }

  // 1. Direct substring match
  const directIdx = content.indexOf(cleanedExcerpt);
  if (directIdx !== -1) {
    return { start: directIdx, end: directIdx + cleanedExcerpt.length };
  }

  // 2. Whitespace-collapsed search while mapping back to original indices
  const nonWsChars: string[] = [];
  const origIndices: number[] = [];
  for (let i = 0; i < content.length; i += 1) {
    if (!/\s/.test(content[i])) {
      nonWsChars.push(content[i].toLowerCase());
      origIndices.push(i);
    }
  }
  const haystack = nonWsChars.join("");
  const needle = cleanedExcerpt.replace(/\s+/g, "").toLowerCase();

  if (needle.length >= 12) {
    const matchPos = haystack.indexOf(needle);
    if (matchPos !== -1) {
      const start = origIndices[matchPos];
      const end = origIndices[matchPos + needle.length - 1] + 1;
      return { start, end };
    }

    // 3. Partial prefix match (first ~80 non-ws chars) if excerpt was truncated mid-word
    const prefix = needle.slice(0, Math.min(80, needle.length));
    const prefixPos = haystack.indexOf(prefix);
    if (prefixPos !== -1) {
      const start = origIndices[prefixPos];
      const endPos = Math.min(prefixPos + needle.length - 1, origIndices.length - 1);
      return { start, end: origIndices[endPos] + 1 };
    }
  }

  // 4. Fallback: highlight the opening sentence/segment up to 240 chars
  const fallbackEnd = Math.min(content.length, Math.max(cleanedExcerpt.length, 160));
  return { start: 0, end: fallbackEnd };
}

/**
 * Tolerant adapter that normalizes optional citation telemetry fields
 * (BM25/FTS score, hybrid/RRF score, page number, passage offsets).
 */
export function normalizeCitation(raw: Citation): NormalizedCitation {
  const pageNumber = raw.page_number ?? raw.page ?? null;
  const vectorScore =
    typeof raw.vector_score === "number" && Number.isFinite(raw.vector_score)
      ? raw.vector_score
      : null;
  const bm25Raw = raw.bm25_score ?? raw.fts_score;
  const bm25Score =
    typeof bm25Raw === "number" && Number.isFinite(bm25Raw) ? bm25Raw : null;
  const hybridRaw = raw.hybrid_score ?? raw.rrf_score;
  const hybridScore =
    typeof hybridRaw === "number" && Number.isFinite(hybridRaw) ? hybridRaw : 0;

  return {
    ...raw,
    pageNumber,
    vectorScore,
    bm25Score,
    hybridScore,
    passageRange: findPassageOffsets(
      raw.content,
      raw.excerpt,
      raw.passage_start,
      raw.passage_end
    ),
  };
}

/**
 * Tolerant adapter for DocumentItem metadata (size & canonical status).
 */
export function normalizeDocument(raw: DocumentItem): NormalizedDocument {
  const rawSize = raw.size_bytes ?? raw.file_size ?? null;
  const sizeBytes =
    typeof rawSize === "number" && Number.isFinite(rawSize) && rawSize >= 0
      ? rawSize
      : null;

  const lowerStatus = (raw.status ?? "").toLowerCase();
  let normalizedStatus: NormalizedDocument["normalizedStatus"] = "processed";
  if (
    lowerStatus.includes("err") ||
    lowerStatus.includes("fail")
  ) {
    normalizedStatus = "error";
  } else if (
    lowerStatus.includes("proc") &&
    !lowerStatus.includes("processed") &&
    !lowerStatus.includes("ready") &&
    !lowerStatus.includes("indexed")
  ) {
    normalizedStatus = "processing";
  } else if (
    lowerStatus === "pending" ||
    lowerStatus === "indexing" ||
    lowerStatus === "queued"
  ) {
    normalizedStatus = "processing";
  }

  return {
    ...raw,
    sizeBytes,
    normalizedStatus,
  };
}

const CHORD_LINE_RE =
  /^\s*(?:[A-G](?:#|b)?(?:m|maj|min|dim|aug|sus[24]?|add\d+|\d+)?(?:\/[A-G](?:#|b)?)?\s+){2,}[A-G](?:#|b)?(?:m|maj|min|dim|aug|sus[24]?|add\d+|\d+)?(?:\/[A-G](?:#|b)?)?\s*$/;

/**
 * Uses monospace typography only when content contains tabular alignment,
 * box-drawing ASCII art, fenced code, or chord charts.
 */
export function shouldUseMonospace(content: string): boolean {
  if (!content) return false;
  const lines = content.split(/\r?\n/);

  let pipeTableLines = 0;
  let alignedSpaceLines = 0;
  let chordLines = 0;

  for (const line of lines) {
    if (/^\s*\|.*\|\s*$/.test(line)) {
      pipeTableLines += 1;
    }
    if (/\S[ \t]{3,}\S/.test(line)) {
      alignedSpaceLines += 1;
    }
    if (CHORD_LINE_RE.test(line)) {
      chordLines += 1;
    }
    if (/[┌┐└┘├┤┬┴┼─│]/.test(line)) {
      return true;
    }
  }

  return pipeTableLines >= 2 || alignedSpaceLines >= 3 || chordLines >= 2;
}
