export interface NormalizeMarkdownOptions {
  isStreaming?: boolean;
}

const CODE_SEGMENT_RE = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g;

function fixProseSegment(segment: string, isStreaming: boolean): string {
  let out = segment.replace(/\r\n/g, "\n");

  // Convert Unicode bullet characters (e.g. from PDF extraction) to standard Markdown bullets.
  out = out.replace(/^([ \t]*)[•◦▪‣]\s+/gm, "$1- ");

  // Disambiguate `* *"..."*` or `* *text*` at line start into `- *"..."*` so CommonMark
  // does not misparse `* *` as a nested list or double-emphasis opener.
  out = out.replace(/^([ \t]*)\*([ \t]+\*)/gm, "$1-$2");

  // Fix missing space after bullet `-` (not `---` hr, not `--`, not negative numbers like `-5`).
  out = out.replace(/^([ \t]*)-([^\s\-\d])/gm, "$1- $2");

  // Fix spaces immediately inside bold delimiters: `** text **` -> `**text**`.
  out = out.replace(/\*\* ([^\n*]+?) \*\*/g, "**$1**");

  // Fix spaces immediately inside italic delimiters right after list bullets: `- * "text" *` -> `- *"text"*`.
  out = out.replace(
    /^([ \t]*[-*+][ \t]+)\*[ \t]+([^\n*]+?)[ \t]+\*(?=[ \t]*(?:[.,;:!?)]|$))/gm,
    "$1*$2*"
  );

  // Fix mismatched `**text*` or `*text**` on a single line.
  out = out.replace(/(^|[\s(>])\*\*([^*\n]+?)\*(?!\*)/gm, "$1**$2**");

  // During streaming, gently close an unclosed trailing `**` so raw asterisks don't flash.
  if (isStreaming) {
    const lastLineStart = out.lastIndexOf("\n") + 1;
    const tail = out.slice(lastLineStart);
    const boldMarkers = tail.match(/\*\*/g);
    if (boldMarkers && boldMarkers.length % 2 === 1) {
      out += "**";
    }
  }

  return out;
}

/**
 * Normalizes malformed LLM Markdown (stray asterisks, broken nested bullets,
 * PDF Unicode bullets, and incomplete streaming emphasis) while preserving
 * fenced and inline code blocks untouched.
 */
export function normalizeMarkdown(
  raw: string,
  options: NormalizeMarkdownOptions = {}
): string {
  if (!raw) return "";
  const isStreaming = Boolean(options.isStreaming);

  // If a fenced code block is still open during streaming, leave everything after the
  // opening fence untouched so we don't rewrite code as prose.
  const fenceMatches = raw.match(/```/g);
  if (isStreaming && fenceMatches && fenceMatches.length % 2 === 1) {
    const lastFenceIdx = raw.lastIndexOf("```");
    const before = raw.slice(0, lastFenceIdx);
    const openFence = raw.slice(lastFenceIdx);
    return normalizeMarkdown(before, { isStreaming: false }) + openFence;
  }

  const parts = raw.split(CODE_SEGMENT_RE);
  return parts
    .map((part, idx) => {
      // Odd indices are captured code segments.
      if (idx % 2 === 1) return part;
      return fixProseSegment(part, isStreaming && idx === parts.length - 1);
    })
    .join("");
}
