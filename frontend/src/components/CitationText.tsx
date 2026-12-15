"use client";

import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { normalizeCitation } from "@/lib/adapters";
import {
  normalizeCitationSpacing,
  parseCitationSegments,
} from "@/lib/citations";
import { useI18n } from "@/lib/i18n";
import { normalizeMarkdown } from "@/lib/markdown";
import type { Citation } from "@/lib/types";

interface CitationTextProps {
  text: string;
  citations: Citation[];
  selectedCitationIndex: number | null;
  onSelectCitation: (index: number) => void;
  isStreaming?: boolean;
}

interface CitationChipProps {
  index: number;
  citation: ReturnType<typeof normalizeCitation> | undefined;
  isSelected: boolean;
  onSelect: (index: number) => void;
}

function CitationChip({
  index,
  citation,
  isSelected,
  onSelect,
}: CitationChipProps) {
  const { t } = useI18n();
  const tooltipId = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{
    left: number;
    top: number;
    placeBelow: boolean;
  } | null>(null);

  if (!citation) {
    return (
      <button
        type="button"
        disabled
        aria-label={t.citations.unavailableLabel.replace(
          "{index}",
          String(index)
        )}
        title={t.citations.unavailableTooltip.replace("{index}", String(index))}
        className="mx-[2px] inline-flex min-h-[24px] min-w-[24px] cursor-not-allowed items-center justify-center rounded-pill border border-dashed border-line-strong bg-surface-subtle px-2 text-[13px] font-medium text-ink-muted opacity-85"
      >
        [{index}]
      </button>
    );
  }

  const pageLabel =
    citation.pageNumber !== null
      ? t.citations.pageFragment.replace("{page}", String(citation.pageNumber))
      : "";

  const previewLines = (citation.excerpt || citation.content)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 170);

  function showTooltip() {
    const el = buttonRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const tooltipWidth = 288;
    const left = Math.max(
      12,
      Math.min(
        rect.left + rect.width / 2 - tooltipWidth / 2,
        window.innerWidth - tooltipWidth - 12
      )
    );
    const placeBelow = rect.top < 140;
    const top = placeBelow ? rect.bottom + 8 : rect.top - 8;
    setTooltipPos({ left, top, placeBelow });
  }

  function hideTooltip() {
    setTooltipPos(null);
  }

  return (
    <span className="inline-block align-baseline">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => onSelect(index)}
        onMouseEnter={showTooltip}
        onMouseLeave={hideTooltip}
        onFocus={showTooltip}
        onBlur={hideTooltip}
        aria-pressed={isSelected}
        aria-describedby={tooltipPos ? tooltipId : undefined}
        aria-label={t.citations.viewSourceLabel
          .replace("{index}", String(index))
          .replace("{page}", pageLabel)}
        className={`mx-[2px] inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-pill border px-2 text-[13px] font-semibold transition duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-1 focus-visible:ring-offset-surface-card ${
          isSelected
            ? "border-accent-700 bg-accent-600 text-accent-contrast shadow-card"
            : "border-accent-200/80 bg-accent-50 text-accent-700 hover:border-accent-400 hover:bg-accent-100"
        }`}
      >
        [{index}]
      </button>

      {tooltipPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id={tooltipId}
            role="tooltip"
            style={{
              left: `${tooltipPos.left}px`,
              top: `${tooltipPos.top}px`,
              transform: tooltipPos.placeBelow
                ? "translateY(0)"
                : "translateY(-100%)",
            }}
            className="pointer-events-none fixed z-50 w-72 rounded-lg border border-line-subtle bg-surface-elevated p-3 text-left shadow-elevated"
          >
            <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-accent-700">
              <span className="truncate">
                [{index}] {citation.filename}
              </span>
              {citation.pageNumber !== null && (
                <span className="shrink-0 font-medium text-ink-secondary">
                  {t.citations.previewPage.replace(
                    "{page}",
                    String(citation.pageNumber)
                  )}
                </span>
              )}
            </div>
            <p className="mt-1 line-clamp-3 text-[13px] font-normal leading-snug text-ink-secondary">
              {previewLines}
            </p>
          </div>,
          document.body
        )}
    </span>
  );
}

function renderNodesWithCitations(
  nodes: ReactNode,
  citationsMap: Map<number, ReturnType<typeof normalizeCitation>>,
  selectedCitationIndex: number | null,
  onSelectCitation: (index: number) => void,
  keyPrefix = "c"
): ReactNode {
  return Children.map(nodes, (node, idx) => {
    if (typeof node === "string") {
      const segments = parseCitationSegments(node);
      return segments.map((seg, sIdx) => {
        if (seg.type === "text") {
          return seg.value;
        }
        return (
          <CitationChip
            key={`${keyPrefix}-${idx}-${sIdx}-${seg.index}`}
            index={seg.index}
            citation={citationsMap.get(seg.index)}
            isSelected={selectedCitationIndex === seg.index}
            onSelect={onSelectCitation}
          />
        );
      });
    }

    if (isValidElement<{ children?: ReactNode }>(node)) {
      if (node.type === "code" || node.type === "pre") {
        return node;
      }
      if (node.props.children !== undefined) {
        const transformed = renderNodesWithCitations(
          node.props.children,
          citationsMap,
          selectedCitationIndex,
          onSelectCitation,
          `${keyPrefix}-${idx}`
        );
        return cloneElement(
          node as ReactElement<{ children?: ReactNode }>,
          undefined,
          transformed
        );
      }
    }

    return node;
  });
}

export function CitationText({
  text,
  citations,
  selectedCitationIndex,
  onSelectCitation,
  isStreaming = false,
}: CitationTextProps) {
  const citationsMap = useMemo(() => {
    const map = new Map<number, ReturnType<typeof normalizeCitation>>();
    for (const c of citations) {
      map.set(c.index, normalizeCitation(c));
    }
    return map;
  }, [citations]);

  const preparedMarkdown = useMemo(() => {
    const cleanedMd = normalizeMarkdown(text, { isStreaming });
    return normalizeCitationSpacing(cleanedMd);
  }, [text, isStreaming]);

  const components = useMemo<Components>(() => {
    const wrap = (children: ReactNode, prefix: string) =>
      renderNodesWithCitations(
        children,
        citationsMap,
        selectedCitationIndex,
        onSelectCitation,
        prefix
      );

    return {
      p: ({ children }) => <p>{wrap(children, "p")}</p>,
      li: ({ children }) => <li>{wrap(children, "li")}</li>,
      blockquote: ({ children }) => (
        <blockquote>{wrap(children, "bq")}</blockquote>
      ),
      td: ({ children }) => <td>{wrap(children, "td")}</td>,
      th: ({ children }) => <th>{wrap(children, "th")}</th>,
      h1: ({ children }) => <h1>{wrap(children, "h1")}</h1>,
      h2: ({ children }) => <h2>{wrap(children, "h2")}</h2>,
      h3: ({ children }) => <h3>{wrap(children, "h3")}</h3>,
      h4: ({ children }) => <h4>{wrap(children, "h4")}</h4>,
    };
  }, [citationsMap, selectedCitationIndex, onSelectCitation]);

  return (
    <div className="cv-prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {preparedMarkdown}
      </ReactMarkdown>
    </div>
  );
}
