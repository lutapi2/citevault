"use client";

import { useEffect, useRef, useState } from "react";

import { ChatMessageItem } from "@/components/ChatMessageItem";
import { useI18n } from "@/lib/i18n";
import type { ChatMessage, DocumentItem, StreamingStage } from "@/lib/types";

interface ChatPanelProps {
  messages: ChatMessage[];
  documents: DocumentItem[];
  activeWorkspaceId: string;
  activeMessageId: string | null;
  selectedCitationIndex: number | null;
  isStreaming: boolean;
  serverStage: StreamingStage | null;
  question: string;
  topK: number;
  selectedDocumentIds: string[];
  listMode: boolean;
  liveAnnouncement: string;
  composerRef?: React.RefObject<HTMLTextAreaElement | null>;
  headerActions?: React.ReactNode;
  onQuestionChange: (value: string) => void;
  onTopKChange: (topK: number) => void;
  onToggleDocumentFilter: (documentId: string) => void;
  onClearDocumentFilter: () => void;
  onListModeChange: (enabled: boolean) => void;
  onSubmitQuestion: (customQuestion?: string) => void;
  onStopStreaming: () => void;
  onActivateMessage: (messageId: string) => void;
  onSelectCitation: (messageId: string, index: number) => void;
  onRegenerate: (message: ChatMessage) => void;
  onFeedback: (messageId: string, value: "up" | "down") => void;
  onViewAllRetrieved: (message: ChatMessage) => void;
}

export function ChatPanel({
  messages,
  documents,
  activeWorkspaceId,
  activeMessageId,
  selectedCitationIndex,
  isStreaming,
  serverStage,
  question,
  topK,
  selectedDocumentIds,
  listMode,
  liveAnnouncement,
  composerRef,
  headerActions,
  onQuestionChange,
  onTopKChange,
  onToggleDocumentFilter,
  onClearDocumentFilter,
  onListModeChange,
  onSubmitQuestion,
  onStopStreaming,
  onActivateMessage,
  onSelectCitation,
  onRegenerate,
  onFeedback,
  onViewAllRetrieved,
}: ChatPanelProps) {
  const { t } = useI18n();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const internalTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = composerRef ?? internalTextareaRef;

  const isNearBottomRef = useRef(true);
  const [showNewMessageButton, setShowNewMessageButton] = useState(false);
  const [showAdvancedControls, setShowAdvancedControls] = useState(false);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [question, textareaRef]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowNewMessageButton(false);
    } else if (messages.length > 0) {
      setShowNewMessageButton(true);
    }
  }, [messages]);

  function handleScroll() {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom =
      el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 80;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      setShowNewMessageButton(false);
    }
  }

  function scrollToBottom() {
    const el = scrollContainerRef.current;
    if (!el) return;
    isNearBottomRef.current = true;
    setShowNewMessageButton(false);
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: prefersReducedMotion ? "auto" : "smooth",
    });
  }

  function handleComposerKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Escape" && isStreaming) {
      e.preventDefault();
      onStopStreaming();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (activeWorkspaceId && !isStreaming && question.trim()) {
        onSubmitQuestion();
      }
    }
  }

  return (
    <section
      id="main-chat-panel"
      aria-label={t.chat.title}
      className="relative flex h-full min-h-0 flex-col rounded-lg border border-line-subtle bg-surface-panel p-4 shadow-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-ink-primary">
            {t.chat.title}
          </h2>
          <p className="text-[13px] font-medium text-ink-muted">
            {t.chat.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {headerActions}
          <button
            type="button"
            onClick={() => setShowAdvancedControls((v) => !v)}
            aria-expanded={showAdvancedControls}
            className={`min-h-[30px] rounded-md border px-2.5 py-1 text-[13px] font-medium shadow-card transition duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
              showAdvancedControls ||
              selectedDocumentIds.length > 0 ||
              listMode ||
              topK !== 6
                ? "border-accent-200 bg-accent-50 text-accent-700"
                : "border-line-subtle bg-surface-elevated text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary"
            }`}
          >
            {t.chat.optionsButton} ({listMode ? 20 : topK} {t.chat.chunksUnit}
            {selectedDocumentIds.length > 0
              ? ` · ${selectedDocumentIds.length} ${t.chat.docUnit}`
              : ""}
            {listMode ? ` · ${t.chat.listBadge}` : ""})
          </button>
        </div>
      </div>

      {showAdvancedControls && (
        <div className="mb-2.5 space-y-2.5 rounded-md border border-line-subtle bg-surface-elevated p-3 text-[13px] shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-[13px] font-medium text-ink-primary">
              <span>{t.chat.topKLabel}</span>
              <input
                type="range"
                min={1}
                max={20}
                value={listMode ? 20 : topK}
                disabled={listMode}
                onChange={(e) => onTopKChange(Number(e.target.value))}
                className="accent-accent-600"
              />
              <span className="w-6 text-right font-mono font-semibold text-accent-700">
                {listMode ? 20 : topK}
              </span>
            </label>

            <label
              className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink-primary"
              title={t.chat.listModeTooltip}
            >
              <input
                type="checkbox"
                checked={listMode}
                onChange={(e) => onListModeChange(e.target.checked)}
                className="h-4 w-4 rounded-sm border-line-strong bg-surface-card accent-accent-600"
              />
              <span>{t.chat.listModeLabel}</span>
            </label>
          </div>

          {documents.length > 0 && (
            <div className="space-y-1.5 border-t border-line-subtle pt-2">
              <div className="flex items-center justify-between text-[13px] font-medium text-ink-secondary">
                <span>{t.chat.filterDocLabel}</span>
                {selectedDocumentIds.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearDocumentFilter}
                    className="font-semibold text-accent-700 underline hover:text-accent-600"
                  >
                    {t.chat.allDocs}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {documents.map((doc) => {
                  const active = selectedDocumentIds.includes(doc.id);
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onToggleDocumentFilter(doc.id)}
                      aria-pressed={active}
                      title={doc.filename}
                      className={`max-w-[180px] truncate rounded-md border px-2.5 py-1 text-[13px] font-medium transition duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                        active
                          ? "border-status-info-border bg-status-info-bg text-status-info-text"
                          : "border-line-subtle bg-surface-card text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary"
                      }`}
                    >
                      {doc.filename}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        role="log"
        aria-live="off"
        aria-label={t.chat.logAria}
        className="cv-scrollbar mt-1 flex-1 min-h-0 space-y-4 overflow-x-hidden overflow-y-auto pr-1"
      >
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-5 px-2 text-center">
            <div className="max-w-md space-y-1.5">
              <p className="font-display text-lg font-medium text-ink-primary">
                {t.chat.emptyTitle}
              </p>
              <p className="text-[13px] leading-relaxed text-ink-secondary">
                {t.chat.emptySubtitle}
              </p>
            </div>
            <div className="grid w-full max-w-lg gap-2.5 sm:grid-cols-2">
              {t.chat.suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  disabled={!activeWorkspaceId || isStreaming}
                  onClick={() => onSubmitQuestion(suggestion)}
                  className="rounded-md border border-line-subtle bg-surface-card p-3 text-left text-[13px] font-medium leading-snug text-ink-primary shadow-card transition duration-150 ease-out hover:border-accent-200 hover:bg-surface-elevated hover:shadow-panel disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <ChatMessageItem
              key={msg.id}
              message={msg}
              isActive={activeMessageId === msg.id}
              selectedCitationIndex={selectedCitationIndex}
              serverStage={msg.isStreaming ? serverStage : null}
              onActivateMessage={onActivateMessage}
              onSelectCitation={onSelectCitation}
              onRegenerate={onRegenerate}
              onFeedback={onFeedback}
              onViewAllRetrieved={onViewAllRetrieved}
            />
          ))
        )}
      </div>

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {showNewMessageButton && (
        <div className="pointer-events-none absolute bottom-24 left-0 right-0 flex justify-center">
          <button
            type="button"
            onClick={scrollToBottom}
            className="pointer-events-auto rounded-pill border border-accent-200 bg-surface-elevated px-3.5 py-1.5 text-[13px] font-semibold text-accent-700 shadow-elevated transition duration-150 ease-out hover:bg-accent-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          >
            {t.chat.newMessageBtn}
          </button>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitQuestion();
        }}
        className="mt-3 pt-2"
      >
        <div className="flex items-end gap-2">
          <textarea
            id="chat-composer"
            ref={textareaRef}
            rows={1}
            value={question}
            onChange={(e) => onQuestionChange(e.target.value)}
            onKeyDown={handleComposerKeyDown}
            disabled={!activeWorkspaceId || isStreaming}
            aria-label={t.chat.composerAria}
            placeholder={
              activeWorkspaceId
                ? t.chat.composerPlaceholder
                : t.chat.composerDisabledPlaceholder
            }
            className="cv-scrollbar max-h-[140px] min-h-[44px] flex-1 resize-none rounded-md border border-line-subtle bg-surface-elevated px-3.5 py-2.5 text-[13px] text-ink-primary shadow-card transition duration-150 ease-out placeholder:text-ink-muted hover:border-line-strong focus:border-accent-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/35 disabled:cursor-not-allowed disabled:opacity-60"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStopStreaming}
              className="min-h-[42px] shrink-0 rounded-md border border-status-error-border bg-status-error-bg px-4 py-2 text-[13px] font-semibold text-status-error-text shadow-card transition duration-150 ease-out hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-status-error-dot"
            >
              {t.chat.stop}
            </button>
          ) : (
            <button
              type="submit"
              disabled={!activeWorkspaceId || !question.trim()}
              className="min-h-[42px] shrink-0 rounded-md bg-gradient-to-b from-accent-500 to-accent-600 px-4 py-2 text-[13px] font-semibold text-accent-contrast shadow-card transition duration-150 ease-out hover:from-accent-600 hover:to-accent-700 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-panel"
            >
              {t.chat.send}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
