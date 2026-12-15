"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  normalizeCitation,
  shouldUseMonospace,
  type NormalizedCitation,
} from "@/lib/adapters";
import { useI18n } from "@/lib/i18n";
import type { Citation, DocumentChunkItem, DocumentItem } from "@/lib/types";

interface SourceViewerProps {
  citations: Citation[];
  usedCitations?: number[];
  selectedCitationIndex: number | null;
  onSelectCitation: (index: number) => void;
  inspectedDocument: DocumentItem | null;
  inspectedChunks: DocumentChunkItem[];
  isLoadingChunks: boolean;
  onClearDocumentInspection: () => void;
  onCloseDrawer?: () => void;
}

interface ScoreMeterProps {
  label: string;
  value: number | null;
  ratio: number;
  decimals?: number;
  tooltip: string;
  accentClass: string;
}

function ScoreMeter({
  label,
  value,
  ratio,
  decimals = 3,
  tooltip,
  accentClass,
}: ScoreMeterProps) {
  const clamped = Math.max(0, Math.min(1, ratio));
  return (
    <div
      title={tooltip}
      className="flex flex-col gap-1.5 rounded-md border border-line-subtle bg-surface-elevated px-3 py-2 shadow-card"
    >
      <div className="flex items-center justify-between gap-2 text-[13px]">
        <span className="font-medium text-ink-secondary">{label}</span>
        <span className="font-mono font-semibold text-ink-primary">
          {value !== null ? value.toFixed(decimals) : "n/a"}
        </span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-subtle"
        aria-hidden="true"
      >
        <div
          className={`h-full rounded-pill transition-all duration-200 ease-out ${
            value !== null ? accentClass : "w-0"
          }`}
          style={{
            width: value !== null ? `${Math.round(clamped * 100)}%` : "0%",
          }}
        />
      </div>
    </div>
  );
}

export function SourceViewer({
  citations,
  usedCitations = [],
  selectedCitationIndex,
  onSelectCitation,
  inspectedDocument,
  inspectedChunks,
  isLoadingChunks,
  onClearDocumentInspection,
  onCloseDrawer,
}: SourceViewerProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const highlightRef = useRef<HTMLElement | null>(null);
  const passageScrollRef = useRef<HTMLDivElement | null>(null);

  const normalizedCitations = useMemo<NormalizedCitation[]>(
    () => citations.map(normalizeCitation),
    [citations]
  );

  const navigableCitations = useMemo(() => {
    if (usedCitations.length > 0) {
      const usedSet = new Set(usedCitations);
      const usedList = normalizedCitations.filter((c) => usedSet.has(c.index));
      if (usedList.length > 0) return usedList;
    }
    return normalizedCitations;
  }, [normalizedCitations, usedCitations]);

  const activeCitation = useMemo(
    () =>
      selectedCitationIndex !== null
        ? normalizedCitations.find((c) => c.index === selectedCitationIndex) ??
          null
        : null,
    [normalizedCitations, selectedCitationIndex]
  );

  const maxBm25 = useMemo(() => {
    const vals = normalizedCitations
      .map((c) => c.bm25Score ?? 0)
      .filter((v) => v > 0);
    return vals.length > 0 ? Math.max(...vals, 0.1) : 1;
  }, [normalizedCitations]);

  const maxHybrid = useMemo(() => {
    const vals = normalizedCitations
      .map((c) => c.hybridScore)
      .filter((v) => v > 0);
    if (vals.length === 0) return 0.033;
    const peak = Math.max(...vals);
    return peak <= 0.05 ? Math.max(peak, 0.033) : 1;
  }, [normalizedCitations]);

  useEffect(() => {
    const markEl = highlightRef.current;
    const containerEl = passageScrollRef.current;
    if (!activeCitation || !markEl) return;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (containerEl) {
      const containerRect = containerEl.getBoundingClientRect();
      const markRect = markEl.getBoundingClientRect();
      const delta = markRect.top - containerRect.top - 16;
      containerEl.scrollTo({
        top: Math.max(0, containerEl.scrollTop + delta),
        behavior: prefersReducedMotion ? "auto" : "smooth",
      });
    } else {
      markEl.scrollIntoView({
        behavior: prefersReducedMotion ? "auto" : "smooth",
        block: "center",
      });
    }
  }, [activeCitation]);

  useEffect(() => {
    setCopied(false);
  }, [activeCitation?.chunk_id]);

  const navPool =
    activeCitation &&
    navigableCitations.some((c) => c.index === activeCitation.index)
      ? navigableCitations
      : normalizedCitations;
  const activeNavIdx = activeCitation
    ? navPool.findIndex((c) => c.index === activeCitation.index)
    : -1;

  function handlePrev() {
    if (navPool.length === 0) return;
    const prevIdx = activeNavIdx > 0 ? activeNavIdx - 1 : navPool.length - 1;
    onSelectCitation(navPool[prevIdx].index);
  }

  function handleNext() {
    if (navPool.length === 0) return;
    const nextIdx =
      activeNavIdx >= 0 && activeNavIdx < navPool.length - 1
        ? activeNavIdx + 1
        : 0;
    onSelectCitation(navPool[nextIdx].index);
  }

  async function handleCopyPassage() {
    if (!activeCitation) return;
    const textToCopy = activeCitation.passageRange
      ? activeCitation.content.slice(
          activeCitation.passageRange.start,
          activeCitation.passageRange.end
        )
      : activeCitation.content;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable.
    }
  }

  const useMono = activeCitation
    ? shouldUseMonospace(activeCitation.content)
    : false;

  return (
    <aside
      aria-label={t.sources.title}
      className="flex h-full min-h-0 flex-col rounded-lg border border-line-subtle bg-surface-panel p-4 shadow-panel"
    >
      <div className="flex items-center justify-between gap-2 pb-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-ink-primary">
            {t.sources.title}
          </h2>
          <p className="truncate text-[13px] font-medium text-ink-muted">
            {inspectedDocument
              ? `${t.sources.subtitleChunks} ${inspectedDocument.filename}`
              : t.sources.subtitleCitations}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {inspectedDocument && (
            <button
              type="button"
              onClick={onClearDocumentInspection}
              className="rounded-md border border-line-subtle bg-surface-elevated px-2.5 py-1 text-[13px] font-medium text-ink-primary shadow-card transition duration-150 ease-out hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              {t.sources.backToCitations}
            </button>
          )}
          {onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label={t.sources.closeDrawer}
              className="rounded-md border border-line-subtle bg-surface-elevated px-2.5 py-1 text-[13px] font-medium text-ink-primary shadow-card transition duration-150 ease-out hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {inspectedDocument ? (
        <div className="cv-scrollbar mt-1 flex-1 min-h-0 space-y-3 overflow-y-auto pr-1">
          {isLoadingChunks ? (
            <p className="text-[13px] font-medium text-ink-muted">
              {t.sources.loadingChunks}
            </p>
          ) : inspectedChunks.length === 0 ? (
            <p className="text-[13px] font-medium text-ink-muted">
              {t.sources.noChunks}
            </p>
          ) : (
            inspectedChunks.map((chunk) => {
              const mono = shouldUseMonospace(chunk.content);
              return (
                <div
                  key={chunk.id}
                  className="rounded-md border border-line-subtle bg-surface-card p-3.5 shadow-card"
                >
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
                    <span className="font-semibold text-accent-700">
                      Chunk #{chunk.chunk_index + 1}
                    </span>
                    <span className="font-mono text-ink-secondary" title={chunk.id}>
                      ID: {chunk.id.slice(0, 8)}
                    </span>
                    {chunk.page_number !== null && (
                      <span className="font-medium text-ink-secondary">
                        {t.sources.pageLabel} {chunk.page_number}
                      </span>
                    )}
                    {chunk.section_title && (
                      <span className="text-ink-secondary">
                        {t.sources.sectionLabel} {chunk.section_title}
                      </span>
                    )}
                    <span>~{chunk.token_estimate} tokens</span>
                  </div>
                  <p
                    className={`whitespace-pre-wrap text-[13px] leading-relaxed text-ink-primary ${
                      mono ? "font-mono" : ""
                    }`}
                  >
                    {chunk.content}
                  </p>
                </div>
              );
            })
          )}
        </div>
      ) : normalizedCitations.length === 0 || !activeCitation ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3.5 rounded-md border border-dashed border-line-strong bg-surface-card/60 p-6 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-pill border border-accent-200 bg-accent-50 text-sm font-semibold text-accent-700 shadow-card">
            [n]
          </div>
          <p className="max-w-xs text-[13px] font-medium leading-relaxed text-ink-secondary">
            {t.sources.emptyPrompt}
          </p>
          {normalizedCitations.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1.5 pt-1">
              {normalizedCitations.map((c) => (
                <button
                  key={c.chunk_id}
                  type="button"
                  onClick={() => onSelectCitation(c.index)}
                  className="min-h-[28px] rounded-pill border border-accent-200 bg-accent-50 px-3 py-1 text-[13px] font-semibold text-accent-700 shadow-card transition duration-150 ease-out hover:bg-accent-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                >
                  [{c.index}] {c.filename}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-1 flex flex-1 min-h-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {normalizedCitations.map((c) => {
                const selected = activeCitation.index === c.index;
                return (
                  <button
                    key={c.chunk_id}
                    type="button"
                    onClick={() => onSelectCitation(c.index)}
                    aria-pressed={selected}
                    title={`${c.filename}${c.pageNumber !== null ? ` · ${t.sources.pageLabel} ${c.pageNumber}` : ""}`}
                    className={`min-h-[28px] rounded-pill border px-2.5 py-0.5 text-[13px] font-semibold transition duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                      selected
                        ? "border-accent-700 bg-accent-600 text-accent-contrast shadow-card"
                        : "border-line-subtle bg-surface-card text-ink-secondary hover:border-accent-200 hover:bg-accent-50 hover:text-accent-700"
                    }`}
                  >
                    [{c.index}]
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePrev}
                disabled={navPool.length <= 1}
                aria-label={t.sources.prevSource}
                title={t.sources.prevSource}
                className="min-h-[28px] rounded-md border border-line-subtle bg-surface-elevated px-2.5 py-1 text-[13px] font-medium text-ink-primary shadow-card transition duration-150 ease-out hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
              >
                ←
              </button>
              <span className="min-w-[3rem] text-center text-[13px] font-medium text-ink-secondary">
                {activeNavIdx >= 0 ? activeNavIdx + 1 : 1} / {navPool.length}
              </span>
              <button
                type="button"
                onClick={handleNext}
                disabled={navPool.length <= 1}
                aria-label={t.sources.nextSource}
                title={t.sources.nextSource}
                className="min-h-[28px] rounded-md border border-line-subtle bg-surface-elevated px-2.5 py-1 text-[13px] font-medium text-ink-primary shadow-card transition duration-150 ease-out hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
              >
                →
              </button>
            </div>
          </div>

          <div className="flex flex-1 min-h-0 flex-col rounded-lg border border-line-subtle bg-surface-card p-4 shadow-card">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line-subtle pb-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="inline-flex shrink-0 items-center rounded-pill border border-accent-200 bg-accent-50 px-2 py-0.5 text-[13px] font-bold text-accent-700">
                    [{activeCitation.index}]
                  </span>
                  <h3
                    className="truncate text-[14px] font-semibold text-ink-primary"
                    title={activeCitation.filename}
                  >
                    {activeCitation.filename}
                  </h3>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-medium text-ink-secondary">
                  <span>
                    {activeCitation.pageNumber !== null
                      ? `${t.sources.pageLabel} ${activeCitation.pageNumber}`
                      : t.sources.pageUnknown}
                  </span>
                  <span
                    className="font-mono text-ink-muted"
                    title={activeCitation.chunk_id}
                  >
                    Chunk #{activeCitation.chunk_index + 1} (
                    {activeCitation.chunk_id.slice(0, 8)})
                  </span>
                  {activeCitation.section_title && (
                    <span
                      className="truncate text-ink-secondary"
                      title={activeCitation.section_title}
                    >
                      {activeCitation.section_title}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyPassage()}
                className="shrink-0 rounded-md border border-line-subtle bg-surface-elevated px-3 py-1.5 text-[13px] font-medium text-ink-primary shadow-card transition duration-150 ease-out hover:border-accent-200 hover:bg-accent-50 hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
              >
                {copied ? t.sources.copied : t.sources.copyPassage}
              </button>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <ScoreMeter
                label={t.sources.scoreVector}
                value={activeCitation.vectorScore}
                ratio={activeCitation.vectorScore ?? 0}
                decimals={3}
                tooltip={t.sources.scoreVectorTooltip}
                accentClass="bg-status-info-bar"
              />
              <ScoreMeter
                label={t.sources.scoreBm25}
                value={activeCitation.bm25Score}
                ratio={
                  activeCitation.bm25Score !== null
                    ? activeCitation.bm25Score / maxBm25
                    : 0
                }
                decimals={4}
                tooltip={t.sources.scoreBm25Tooltip}
                accentClass="bg-status-warning-dot"
              />
              <ScoreMeter
                label={t.sources.scoreHybrid}
                value={activeCitation.hybridScore}
                ratio={activeCitation.hybridScore / maxHybrid}
                decimals={4}
                tooltip={t.sources.scoreHybridTooltip}
                accentClass="bg-accent-600"
              />
            </div>

            <div
              ref={passageScrollRef}
              className="cv-scrollbar mt-3 flex-1 min-h-0 overflow-y-auto rounded-md border border-line-subtle bg-surface-elevated p-4 shadow-card"
            >
              <div
                className={`whitespace-pre-wrap text-[13px] leading-[1.75] text-ink-primary ${
                  useMono ? "font-mono" : ""
                }`}
              >
                {activeCitation.passageRange ? (
                  <>
                    <span>
                      {activeCitation.content.slice(
                        0,
                        activeCitation.passageRange.start
                      )}
                    </span>
                    <mark
                      ref={highlightRef}
                      className="scroll-my-4 rounded-sm bg-accent-100/90 px-1 py-0.5 text-accent-900 ring-1 ring-accent-200"
                    >
                      {activeCitation.content.slice(
                        activeCitation.passageRange.start,
                        activeCitation.passageRange.end
                      )}
                    </mark>
                    <span>
                      {activeCitation.content.slice(
                        activeCitation.passageRange.end
                      )}
                    </span>
                  </>
                ) : (
                  <mark
                    ref={highlightRef}
                    className="scroll-my-4 rounded-sm bg-accent-100/90 px-1 py-0.5 text-accent-900 ring-1 ring-accent-200"
                  >
                    {activeCitation.content}
                  </mark>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
