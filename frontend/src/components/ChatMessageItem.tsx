"use client";

import { useState } from "react";

import { CitationText } from "@/components/CitationText";
import { useStreamingStages } from "@/hooks/useStreamingStages";
import { useI18n } from "@/lib/i18n";
import type { ChatMessage, StreamingStage } from "@/lib/types";

interface ChatMessageItemProps {
  message: ChatMessage;
  isActive: boolean;
  selectedCitationIndex: number | null;
  serverStage?: StreamingStage | null;
  onActivateMessage: (messageId: string) => void;
  onSelectCitation: (messageId: string, index: number) => void;
  onRegenerate: (message: ChatMessage) => void;
  onFeedback: (messageId: string, value: "up" | "down") => void;
  onViewAllRetrieved: (message: ChatMessage) => void;
}

const STAGE_ORDER: StreamingStage[] = ["searching", "reranking", "generating"];

export function ChatMessageItem({
  message,
  isActive,
  selectedCitationIndex,
  serverStage = null,
  onActivateMessage,
  onSelectCitation,
  onRegenerate,
  onFeedback,
  onViewAllRetrieved,
}: ChatMessageItemProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const stage = useStreamingStages({
    isStreaming: message.isStreaming,
    hasCitations: message.citations.length > 0,
    hasTokens: message.answer.length > 0,
    serverStage,
  });

  const stageLabels: Record<StreamingStage, string> = {
    searching: t.chat.stageSearching,
    reranking: t.chat.stageReranking,
    generating: t.chat.stageGenerating,
  };

  async function handleCopyAnswer() {
    if (!message.answer) return;
    try {
      await navigator.clipboard.writeText(message.answer);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  }

  const totalRetrieved = message.citations.length;
  const usedCount = message.usedCitations.length;
  const isPartialSupport =
    totalRetrieved > 0 && usedCount > 0 && usedCount < totalRetrieved;

  return (
    <article
      className={`space-y-3 rounded-lg p-2.5 transition duration-150 ease-out ${
        isActive ? "bg-surface-subtle/50" : ""
      }`}
    >
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onActivateMessage(message.id)}
          className="max-w-[82%] rounded-lg rounded-br-sm border border-accent-200/80 bg-accent-100/75 px-4 py-2.5 text-left text-[13px] font-medium leading-relaxed text-ink-primary shadow-card transition duration-150 ease-out hover:bg-accent-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
        >
          {message.question}
        </button>
      </div>

      <div className="max-w-[74ch] space-y-2.5 rounded-lg border border-line-subtle bg-surface-card px-4 py-3 shadow-card">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-flex h-5 w-5 items-center justify-center rounded-sm border border-accent-200 bg-accent-50 text-[11px] font-bold text-accent-700"
          >
            CV
          </span>
          <span className="text-[13px] font-semibold text-ink-secondary">
            CiteVault
          </span>
          {message.listMode && (
            <span className="rounded-pill border border-status-info-border bg-status-info-bg px-2 py-0.5 text-[13px] font-medium text-status-info-text">
              {t.chat.listBadge}
            </span>
          )}
        </div>

        {message.isStreaming && !message.answer && stage && (
          <div className="space-y-2.5 py-1" aria-busy="true">
            <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
              {STAGE_ORDER.map((s, idx) => {
                const currentIdx = STAGE_ORDER.indexOf(stage);
                const isDone = idx < currentIdx;
                const isCurrent = idx === currentIdx;
                return (
                  <span key={s} className="inline-flex items-center gap-1.5">
                    {idx > 0 && (
                      <span className="text-ink-muted" aria-hidden="true">
                        →
                      </span>
                    )}
                    <span
                      className={`rounded-pill px-2.5 py-0.5 font-medium ${
                        isCurrent
                          ? "border border-accent-200 bg-accent-50 text-accent-700"
                          : isDone
                            ? "font-semibold text-accent-600"
                            : "text-ink-muted"
                      }`}
                    >
                      {stageLabels[s]}
                    </span>
                  </span>
                );
              })}
            </div>
            <div className="space-y-2 motion-safe:animate-pulse" aria-hidden="true">
              <div className="h-3 w-5/6 rounded-sm bg-surface-subtle" />
              <div className="h-3 w-4/6 rounded-sm bg-surface-subtle" />
              <div className="h-3 w-2/3 rounded-sm bg-surface-subtle" />
            </div>
          </div>
        )}

        {message.error ? (
          <div
            role="alert"
            className="rounded-md border border-status-error-border bg-status-error-bg px-3 py-2 text-[13px] font-medium text-status-error-text"
          >
            {message.error}
          </div>
        ) : message.answer ? (
          <CitationText
            text={message.answer}
            citations={message.citations}
            isStreaming={message.isStreaming}
            selectedCitationIndex={isActive ? selectedCitationIndex : null}
            onSelectCitation={(index) => onSelectCitation(message.id, index)}
          />
        ) : null}

        {message.aborted && (
          <p className="text-[13px] font-medium italic text-status-warning-text">
            {t.chat.abortedNotice}
          </p>
        )}

        {!message.isStreaming && (message.answer || message.error) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-2.5 text-[13px] text-ink-muted">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-medium">
              {message.latencyMs !== null && (
                <span>{(message.latencyMs / 1000).toFixed(1)} s</span>
              )}
              {message.totalTokensEstimate !== null && (
                <span>~{message.totalTokensEstimate} tokens</span>
              )}
              {totalRetrieved > 0 && (
                <span className="text-ink-secondary">
                  {t.chat.basedOnPrefix} {usedCount} {t.chat.basedOnMiddle}{" "}
                  {totalRetrieved} {t.chat.basedOnSuffix}
                </span>
              )}
              {isPartialSupport && (
                <button
                  type="button"
                  onClick={() => onViewAllRetrieved(message)}
                  className="rounded-sm font-semibold text-accent-700 underline underline-offset-2 transition duration-150 ease-out hover:text-accent-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                >
                  {t.chat.viewMoreResults}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1">
              {message.answer && (
                <button
                  type="button"
                  onClick={() => void handleCopyAnswer()}
                  aria-label={t.chat.copy}
                  title={t.chat.copy}
                  className="min-h-[28px] rounded-md px-2 py-1 text-[13px] font-medium text-ink-secondary transition duration-150 ease-out hover:bg-surface-subtle hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                >
                  {copied ? t.chat.copied : t.chat.copy}
                </button>
              )}
              <button
                type="button"
                onClick={() => onRegenerate(message)}
                aria-label={t.chat.regenerate}
                title={t.chat.regenerate}
                className="min-h-[28px] rounded-md px-2 py-1 text-[13px] font-medium text-ink-secondary transition duration-150 ease-out hover:bg-surface-subtle hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
              >
                {t.chat.regenerate}
              </button>
              <button
                type="button"
                onClick={() => onFeedback(message.id, "up")}
                aria-label={t.chat.helpful}
                aria-pressed={message.feedback === "up"}
                title={t.chat.helpful}
                className={`min-h-[28px] min-w-[28px] rounded-md px-1.5 py-1 text-[13px] transition duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                  message.feedback === "up"
                    ? "bg-status-success-bg text-status-success-text"
                    : "text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
                }`}
              >
                👍
              </button>
              <button
                type="button"
                onClick={() => onFeedback(message.id, "down")}
                aria-label={t.chat.notHelpful}
                aria-pressed={message.feedback === "down"}
                title={t.chat.notHelpful}
                className={`min-h-[28px] min-w-[28px] rounded-md px-1.5 py-1 text-[13px] transition duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                  message.feedback === "down"
                    ? "bg-status-error-bg text-status-error-text"
                    : "text-ink-muted hover:bg-surface-subtle hover:text-ink-primary"
                }`}
              >
                👎
              </button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
