"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ChatPanel } from "@/components/ChatPanel";
import { DocumentsPanel } from "@/components/DocumentsPanel";
import { Header } from "@/components/Header";
import { SourceDrawer } from "@/components/SourceDrawer";
import { SourceViewer } from "@/components/SourceViewer";
import { ToastProvider, useToast } from "@/components/ToastProvider";
import { WorkspaceSelector } from "@/components/WorkspaceSelector";
import {
  createWorkspace,
  deleteDocument,
  fetchHealth,
  fetchWorkspaceMetrics,
  listDocumentChunks,
  listDocuments,
  listWorkspaces,
  streamWorkspaceQuery,
  uploadDocument,
} from "@/lib/api";
import { formatConversationMarkdown } from "@/lib/exportMarkdown";
import { I18nProvider, useI18n } from "@/lib/i18n";
import type {
  ChatMessage,
  DocumentChunkItem,
  DocumentItem,
  HealthConnectionState,
  HealthStatus,
  StreamingStage,
  Workspace,
  WorkspaceMetrics,
} from "@/lib/types";

type MobileTab = "documents" | "chat" | "sources";

interface PanelSizes {
  docsWidthPx: number;
  chatRatio: number;
}

const PANEL_SIZES_STORAGE_KEY = "citevault:panel-widths";
const DEFAULT_PANEL_SIZES: PanelSizes = { docsWidthPx: 268, chatRatio: 0.5 };

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function WorkspaceApp() {
  const { t } = useI18n();
  const { pushToast } = useToast();

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthState, setHealthState] =
    useState<HealthConnectionState>("checking");

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>("");
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadingFilename, setUploadingFilename] = useState<string | null>(
    null
  );
  const [docError, setDocError] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState<string>("");
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [serverStage, setServerStage] = useState<StreamingStage | null>(null);
  const [activeMessageId, setActiveMessageId] = useState<string | null>(null);
  const [selectedCitationIndex, setSelectedCitationIndex] = useState<
    number | null
  >(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");

  const [topK, setTopK] = useState<number>(6);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [listMode, setListMode] = useState<boolean>(false);

  const [inspectedDocument, setInspectedDocument] =
    useState<DocumentItem | null>(null);
  const [inspectedChunks, setInspectedChunks] = useState<DocumentChunkItem[]>(
    []
  );
  const [isLoadingChunks, setIsLoadingChunks] = useState<boolean>(false);
  const [metrics, setMetrics] = useState<WorkspaceMetrics | null>(null);

  // Responsive tabs & mobile drawer
  const [activeTab, setActiveTab] = useState<MobileTab>("chat");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);

  // Resizable desktop panels persisted in localStorage
  const [panelSizes, setPanelSizes] = useState<PanelSizes>(DEFAULT_PANEL_SIZES);
  const desktopGridRef = useRef<HTMLDivElement | null>(null);

  const streamAbortRef = useRef<AbortController | null>(null);
  const lastFailedFileRef = useRef<File | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PANEL_SIZES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PanelSizes>;
        setPanelSizes({
          docsWidthPx: clamp(
            typeof parsed.docsWidthPx === "number" ? parsed.docsWidthPx : 268,
            220,
            380
          ),
          chatRatio: clamp(
            typeof parsed.chatRatio === "number" ? parsed.chatRatio : 0.5,
            0.3,
            0.7
          ),
        });
      }
    } catch {
      // Ignore invalid localStorage state.
    }
  }, []);

  const persistPanelSizes = useCallback((next: PanelSizes) => {
    setPanelSizes(next);
    try {
      window.localStorage.setItem(
        PANEL_SIZES_STORAGE_KEY,
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage quota errors.
    }
  }, []);

  function startResizeDocs(e: React.PointerEvent) {
    e.preventDefault();
    const container = desktopGridRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();

    function onMove(ev: PointerEvent) {
      const nextWidth = clamp(ev.clientX - rect.left, 190, 380);
      persistPanelSizes({
        ...panelSizes,
        docsWidthPx: Math.round(nextWidth),
      });
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function startResizeChat(e: React.PointerEvent) {
    e.preventDefault();
    const container = desktopGridRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const remaining = Math.max(320, rect.width - panelSizes.docsWidthPx - 16);

    function onMove(ev: PointerEvent) {
      const chatPx = ev.clientX - rect.left - panelSizes.docsWidthPx - 8;
      const nextRatio = clamp(chatPx / remaining, 0.3, 0.7);
      persistPanelSizes({
        ...panelSizes,
        chatRatio: Number(nextRatio.toFixed(3)),
      });
    }
    function onUp() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  const checkHealth = useCallback(async () => {
    setHealthState((prev) => (prev === "online" ? "online" : "checking"));
    try {
      const data = await fetchHealth();
      setHealth(data);
      setHealthState(
        data.status?.toLowerCase() === "ok" ? "online" : "degraded"
      );
    } catch {
      setHealth(null);
      setHealthState("offline");
    }
  }, []);

  const refreshWorkspaceData = useCallback(async (workspaceId: string) => {
    if (!workspaceId) {
      setDocuments([]);
      setMetrics(null);
      return;
    }
    try {
      const [docs, wsMetrics] = await Promise.all([
        listDocuments(workspaceId),
        fetchWorkspaceMetrics(workspaceId),
      ]);
      setDocuments(docs);
      setMetrics(wsMetrics);
      setDocError(null);
    } catch (err) {
      setDocError(
        err instanceof Error ? err.message : "Failed to load workspace data."
      );
    }
  }, []);

  const selectWorkspace = useCallback((workspaceId: string) => {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    setActiveWorkspaceId(workspaceId);
    setMessages([]);
    setActiveMessageId(null);
    setSelectedCitationIndex(null);
    setSelectedDocumentIds([]);
    setInspectedDocument(null);
    setInspectedChunks([]);
    setMobileDrawerOpen(false);
    setIsStreaming(false);
  }, []);

  useEffect(() => {
    void checkHealth();
    const timer = window.setInterval(() => {
      void checkHealth();
    }, 60000);

    listWorkspaces()
      .then((list) => {
        setWorkspaces(list);
        if (list.length > 0) {
          selectWorkspace(list[0].id);
        }
      })
      .catch((err) =>
        setWorkspaceError(
          err instanceof Error ? err.message : "Failed to load workspaces."
        )
      );

    return () => window.clearInterval(timer);
  }, [checkHealth, selectWorkspace]);

  useEffect(() => {
    if (!activeWorkspaceId) return;
    void refreshWorkspaceData(activeWorkspaceId);
  }, [activeWorkspaceId, refreshWorkspaceData]);

  useEffect(() => {
    function handleGlobalShortcuts(e: KeyboardEvent) {
      if (e.key === "Escape" && isStreaming) {
        e.preventDefault();
        streamAbortRef.current?.abort();
        return;
      }

      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tagName = target?.tagName;
        const isTyping =
          tagName === "INPUT" ||
          tagName === "TEXTAREA" ||
          tagName === "SELECT" ||
          Boolean(target?.isContentEditable);
        if (!isTyping) {
          e.preventDefault();
          setActiveTab("chat");
          window.requestAnimationFrame(() => {
            composerRef.current?.focus();
          });
        }
      }
    }
    window.addEventListener("keydown", handleGlobalShortcuts);
    return () => window.removeEventListener("keydown", handleGlobalShortcuts);
  }, [isStreaming]);

  async function handleCreateWorkspace(name: string) {
    setWorkspaceError(null);
    try {
      const created = await createWorkspace(name);
      setWorkspaces((prev) => [created, ...prev]);
      selectWorkspace(created.id);
      pushToast({
        tone: "success",
        message: t.workspace.createdToast,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t.workspace.createFailed;
      pushToast({ tone: "error", message: msg });
      throw err;
    }
  }

  async function handleUploadFile(file: File) {
    if (!activeWorkspaceId) return;
    setIsUploading(true);
    setUploadProgress(5);
    setUploadingFilename(file.name);
    setDocError(null);

    try {
      await uploadDocument(activeWorkspaceId, file, (pct) => {
        setUploadProgress(pct);
      });
      lastFailedFileRef.current = null;
      await refreshWorkspaceData(activeWorkspaceId);
      pushToast({
        tone: "success",
        message: t.documents.uploadedToast.replace("{filename}", file.name),
      });
    } catch (err) {
      lastFailedFileRef.current = file;
      const msg = err instanceof Error ? err.message : "Upload failed.";
      setDocError(msg);
      pushToast({ tone: "error", message: msg });
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
      setUploadingFilename(null);
    }
  }

  async function handleRetryUpload(doc: DocumentItem) {
    if (
      lastFailedFileRef.current &&
      lastFailedFileRef.current.name === doc.filename
    ) {
      await handleUploadFile(lastFailedFileRef.current);
      return;
    }
    await refreshWorkspaceData(activeWorkspaceId);
  }

  async function handleDeleteDocument(documentId: string) {
    if (!activeWorkspaceId) return;
    setDocError(null);
    try {
      await deleteDocument(activeWorkspaceId, documentId);
      setSelectedDocumentIds((prev) => prev.filter((id) => id !== documentId));
      if (inspectedDocument?.id === documentId) {
        setInspectedDocument(null);
        setInspectedChunks([]);
      }
      await refreshWorkspaceData(activeWorkspaceId);
      pushToast({ tone: "info", message: t.documents.deletedToast });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Delete failed.";
      setDocError(msg);
      pushToast({ tone: "error", message: msg });
    }
  }

  function revealSourceViewerOnCompactViewport() {
    if (typeof window === "undefined") return;
    const width = window.innerWidth;
    if (width < 768) {
      setMobileDrawerOpen(true);
    } else if (width < 1024) {
      setActiveTab("sources");
    }
  }

  async function handleInspectDocument(doc: DocumentItem) {
    if (!activeWorkspaceId) return;
    setInspectedDocument(doc);
    revealSourceViewerOnCompactViewport();
    setIsLoadingChunks(true);
    try {
      const chunks = await listDocumentChunks(activeWorkspaceId, doc.id);
      setInspectedChunks(chunks);
    } catch (err) {
      setDocError(
        err instanceof Error ? err.message : "Failed to load document chunks."
      );
    } finally {
      setIsLoadingChunks(false);
    }
  }

  function handleToggleFilterDocument(documentId: string) {
    setSelectedDocumentIds((prev) =>
      prev.includes(documentId)
        ? prev.filter((id) => id !== documentId)
        : [...prev, documentId]
    );
  }

  const runQuery = useCallback(
    async (
      trimmedQuestion: string,
      opts?: {
        topK?: number;
        documentIds?: string[];
        listMode?: boolean;
      }
    ) => {
      if (!trimmedQuestion || !activeWorkspaceId || isStreaming) return;

      const effectiveListMode = opts?.listMode ?? listMode;
      const effectiveTopK = effectiveListMode ? 20 : (opts?.topK ?? topK);
      const effectiveDocIds = opts?.documentIds ?? selectedDocumentIds;

      const msgId = crypto.randomUUID();
      const newMsg: ChatMessage = {
        id: msgId,
        question: trimmedQuestion,
        answer: "",
        citations: [],
        usedCitations: [],
        latencyMs: null,
        totalTokensEstimate: null,
        isStreaming: true,
        error: null,
        aborted: false,
        feedback: null,
        topK: effectiveTopK,
        documentIds: effectiveDocIds,
        listMode: effectiveListMode,
      };

      const controller = new AbortController();
      streamAbortRef.current = controller;

      setMessages((prev) => [...prev, newMsg]);
      setActiveMessageId(msgId);
      setSelectedCitationIndex(null);
      setInspectedDocument(null);
      setQuestion("");
      setIsStreaming(true);
      setServerStage(null);

      try {
        await streamWorkspaceQuery(
          activeWorkspaceId,
          trimmedQuestion,
          {
            onStage: (stage) => {
              setServerStage(stage);
            },
            onCitations: (citations) => {
              setMessages((prev) =>
                prev.map((m) => (m.id === msgId ? { ...m, citations } : m))
              );
            },
            onToken: (text) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === msgId ? { ...m, answer: m.answer + text } : m
                )
              );
            },
            onDone: (payload) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === msgId
                    ? {
                        ...m,
                        answer: payload.answer || m.answer,
                        usedCitations: payload.used_citations,
                        latencyMs: payload.latency_ms,
                        totalTokensEstimate: payload.total_tokens_estimate,
                        isStreaming: false,
                      }
                    : m
                )
              );
              setLiveAnnouncement(
                t.chat.completedAnnouncement.replace(
                  "{count}",
                  String(payload.used_citations.length)
                )
              );
              void refreshWorkspaceData(activeWorkspaceId);
            },
            onError: (detail) => {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === msgId ? { ...m, isStreaming: false, error: detail } : m
                )
              );
              setLiveAnnouncement(
                t.chat.errorAnnouncement.replace("{detail}", detail)
              );
            },
          },
          {
            topK: effectiveTopK,
            documentIds: effectiveDocIds,
            listMode: effectiveListMode,
            signal: controller.signal,
          }
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId ? { ...m, isStreaming: false, aborted: true } : m
            )
          );
          setLiveAnnouncement(t.chat.stoppedAnnouncement);
        } else {
          const detail = err instanceof Error ? err.message : "Query failed.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId ? { ...m, isStreaming: false, error: detail } : m
            )
          );
          setLiveAnnouncement(
            t.chat.errorAnnouncement.replace("{detail}", detail)
          );
        }
      } finally {
        streamAbortRef.current = null;
        setIsStreaming(false);
        setServerStage(null);
      }
    },
    [
      activeWorkspaceId,
      isStreaming,
      listMode,
      refreshWorkspaceData,
      selectedDocumentIds,
      t.chat.completedAnnouncement,
      t.chat.errorAnnouncement,
      t.chat.stoppedAnnouncement,
      topK,
    ]
  );

  function handleSubmitQuestion(customQuestion?: string) {
    const trimmed = (customQuestion ?? question).trim();
    if (!trimmed) return;
    void runQuery(trimmed);
  }

  function handleStopStreaming() {
    streamAbortRef.current?.abort();
  }

  function handleRegenerate(msg: ChatMessage) {
    if (isStreaming) return;
    void runQuery(msg.question, {
      topK: msg.topK,
      documentIds: msg.documentIds,
      listMode: msg.listMode,
    });
  }

  function handleFeedback(messageId: string, value: "up" | "down") {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, feedback: m.feedback === value ? null : value }
          : m
      )
    );
  }

  function handleSelectCitation(msgId: string, index: number) {
    setActiveMessageId(msgId);
    setInspectedDocument(null);
    setSelectedCitationIndex(index);
    revealSourceViewerOnCompactViewport();
  }

  function handleViewAllRetrieved(msg: ChatMessage) {
    setActiveMessageId(msg.id);
    setInspectedDocument(null);
    if (msg.citations.length > 0) {
      setSelectedCitationIndex(msg.citations[0].index);
      revealSourceViewerOnCompactViewport();
    }
  }

  function handleClearConversation() {
    if (isStreaming || messages.length === 0) return;
    setMessages([]);
    setActiveMessageId(null);
    setSelectedCitationIndex(null);
    pushToast({ tone: "info", message: t.chat.clearedToast });
  }

  function handleExportMarkdown() {
    if (messages.length === 0) return;
    const activeWs = workspaces.find((w) => w.id === activeWorkspaceId);
    const md = formatConversationMarkdown(messages, activeWs?.name ?? "Workspace");
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const slug = activeWs?.slug ?? "citevault";
    link.href = url;
    link.download = `${slug}-conversation.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    pushToast({ tone: "success", message: t.chat.exportedToast });
  }

  const activeMessage =
    messages.find((m) => m.id === activeMessageId) ??
    messages[messages.length - 1] ??
    null;

  const docsNode = (
    <DocumentsPanel
      documents={documents}
      activeWorkspaceId={activeWorkspaceId}
      inspectedDocumentId={inspectedDocument?.id ?? null}
      selectedFilterDocIds={selectedDocumentIds}
      isUploading={isUploading}
      uploadProgress={uploadProgress}
      uploadingFilename={uploadingFilename}
      docError={docError}
      onUploadFile={handleUploadFile}
      onRetryUpload={handleRetryUpload}
      onDeleteDocument={handleDeleteDocument}
      onInspectDocument={(doc) => void handleInspectDocument(doc)}
      onToggleFilterDocument={handleToggleFilterDocument}
      onRefreshDocuments={() => void refreshWorkspaceData(activeWorkspaceId)}
    />
  );

  const chatNode = (
    <ChatPanel
      messages={messages}
      documents={documents}
      activeWorkspaceId={activeWorkspaceId}
      activeMessageId={activeMessage?.id ?? null}
      selectedCitationIndex={selectedCitationIndex}
      isStreaming={isStreaming}
      serverStage={serverStage}
      question={question}
      topK={topK}
      selectedDocumentIds={selectedDocumentIds}
      listMode={listMode}
      liveAnnouncement={liveAnnouncement}
      composerRef={composerRef}
      headerActions={
        messages.length > 0 ? (
          <>
            <button
              type="button"
              onClick={handleExportMarkdown}
              className="min-h-[30px] rounded-md border border-line-subtle bg-surface-elevated px-2.5 py-1 text-[13px] font-medium text-ink-primary shadow-card transition duration-150 ease-out hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              {t.chat.exportMarkdown}
            </button>
            <button
              type="button"
              onClick={handleClearConversation}
              disabled={isStreaming}
              className="min-h-[30px] rounded-md border border-line-subtle bg-surface-elevated px-2.5 py-1 text-[13px] font-medium text-ink-secondary shadow-card transition duration-150 ease-out hover:border-status-error-border hover:bg-status-error-bg hover:text-status-error-text disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              {t.chat.clearChat}
            </button>
          </>
        ) : null
      }
      onQuestionChange={setQuestion}
      onTopKChange={setTopK}
      onToggleDocumentFilter={handleToggleFilterDocument}
      onClearDocumentFilter={() => setSelectedDocumentIds([])}
      onListModeChange={setListMode}
      onSubmitQuestion={handleSubmitQuestion}
      onStopStreaming={handleStopStreaming}
      onActivateMessage={(id) => {
        setActiveMessageId(id);
        setInspectedDocument(null);
      }}
      onSelectCitation={handleSelectCitation}
      onRegenerate={handleRegenerate}
      onFeedback={handleFeedback}
      onViewAllRetrieved={handleViewAllRetrieved}
    />
  );

  const sourceNode = (
    <SourceViewer
      citations={activeMessage?.citations ?? []}
      usedCitations={activeMessage?.usedCitations ?? []}
      selectedCitationIndex={selectedCitationIndex}
      onSelectCitation={(index) => setSelectedCitationIndex(index)}
      inspectedDocument={inspectedDocument}
      inspectedChunks={inspectedChunks}
      isLoadingChunks={isLoadingChunks}
      onClearDocumentInspection={() => {
        setInspectedDocument(null);
        setInspectedChunks([]);
      }}
    />
  );

  const chatFr = Math.round(panelSizes.chatRatio * 1000);
  const sourcesFr = Math.max(300, 1000 - chatFr);

  return (
    <div className="mx-auto flex h-[100dvh] max-w-[1600px] flex-col gap-3 overflow-hidden px-3 py-3 sm:px-6 sm:py-4">
      <a
        href="#chat-composer"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-accent-600 focus:px-3.5 py-2 focus:text-[13px] focus:font-semibold focus:text-accent-contrast focus:shadow-elevated focus:outline-none focus:ring-2 focus:ring-accent-400"
      >
        {t.skipToChat}
      </a>

      <Header
        metrics={metrics}
        healthState={healthState}
        health={health}
        onRefreshHealth={() => void checkHealth()}
      />

      <WorkspaceSelector
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        onSelectWorkspace={selectWorkspace}
        onCreateWorkspace={handleCreateWorkspace}
      />

      {workspaceError && (
        <div
          role="alert"
          className="shrink-0 rounded-md border border-status-error-border bg-status-error-bg px-4 py-2 text-[13px] font-medium text-status-error-text shadow-card"
        >
          {workspaceError}
        </div>
      )}

      {/* Below ~1024px: accessible tab switcher */}
      <div
        role="tablist"
        aria-label="Paneles del workspace"
        className="flex shrink-0 gap-1.5 rounded-lg border border-line-subtle bg-surface-subtle p-1 shadow-card lg:hidden"
      >
        {(
          [
            ["documents", `${t.tabs.documents} (${documents.length})`],
            ["chat", t.tabs.chat],
            [
              "sources",
              `${t.tabs.sources}${activeMessage?.citations.length ? ` (${activeMessage.citations.length})` : ""}`,
            ],
          ] as const
        ).map(([tabKey, label]) => {
          const selected = activeTab === tabKey;
          return (
            <button
              key={tabKey}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tabKey)}
              className={`flex-1 rounded-md px-3 py-1.5 text-[13px] font-semibold transition duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
                selected
                  ? "bg-surface-elevated text-ink-primary shadow-card"
                  : "text-ink-secondary hover:text-ink-primary"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      <main className="flex min-h-0 flex-1 flex-col">
        {/* Responsive <1024px single active panel */}
        <div className="flex min-h-0 flex-1 flex-col lg:hidden">
          {activeTab === "documents" && (
            <div className="min-h-0 flex-1">{docsNode}</div>
          )}
          {activeTab === "chat" && (
            <div className="min-h-0 flex-1">{chatNode}</div>
          )}
          {activeTab === "sources" && (
            <div className="min-h-0 flex-1">{sourceNode}</div>
          )}
        </div>

        {/* Desktop >=1024px resizable 3-column grid (default ~240px / 1fr / 1fr) */}
        <div
          ref={desktopGridRef}
          style={{
            gridTemplateColumns: `${panelSizes.docsWidthPx}px 8px minmax(0,${chatFr}fr) 8px minmax(0,${sourcesFr}fr)`,
          }}
          className="hidden min-h-0 flex-1 lg:grid"
        >
        <div className="min-h-0 min-w-0">{docsNode}</div>

        {/* Splitter 1: Documents | Chat */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Redimensionar panel de documentos"
          aria-valuenow={panelSizes.docsWidthPx}
          aria-valuemin={190}
          aria-valuemax={380}
          tabIndex={0}
          onPointerDown={startResizeDocs}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              persistPanelSizes({
                ...panelSizes,
                docsWidthPx: clamp(panelSizes.docsWidthPx - 16, 190, 380),
              });
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              persistPanelSizes({
                ...panelSizes,
                docsWidthPx: clamp(panelSizes.docsWidthPx + 16, 190, 380),
              });
            }
          }}
          className="group flex cursor-col-resize items-center justify-center focus-visible:outline-none"
        >
          <div className="h-12 w-1 rounded-pill bg-line-strong transition duration-150 ease-out group-hover:bg-accent-500 group-focus-visible:bg-accent-500" />
        </div>

        <div className="min-h-0 min-w-0">{chatNode}</div>

        {/* Splitter 2: Chat | Source Viewer */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Redimensionar visor de fuentes"
          aria-valuenow={Math.round(panelSizes.chatRatio * 100)}
          aria-valuemin={30}
          aria-valuemax={70}
          tabIndex={0}
          onPointerDown={startResizeChat}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              persistPanelSizes({
                ...panelSizes,
                chatRatio: clamp(panelSizes.chatRatio - 0.04, 0.3, 0.7),
              });
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              persistPanelSizes({
                ...panelSizes,
                chatRatio: clamp(panelSizes.chatRatio + 0.04, 0.3, 0.7),
              });
            }
          }}
          className="group flex cursor-col-resize items-center justify-center focus-visible:outline-none"
        >
          <div className="h-12 w-1 rounded-pill bg-line-strong transition duration-150 ease-out group-hover:bg-accent-500 group-focus-visible:bg-accent-500" />
        </div>

        <div className="min-h-0 min-w-0">{sourceNode}</div>
        </div>
      </main>

      {/* Mobile slide-over drawer when tapping a citation on <768px */}
      <SourceDrawer
        open={mobileDrawerOpen}
        onClose={() => setMobileDrawerOpen(false)}
      >
        <SourceViewer
          citations={activeMessage?.citations ?? []}
          usedCitations={activeMessage?.usedCitations ?? []}
          selectedCitationIndex={selectedCitationIndex}
          onSelectCitation={(index) => setSelectedCitationIndex(index)}
          inspectedDocument={inspectedDocument}
          inspectedChunks={inspectedChunks}
          isLoadingChunks={isLoadingChunks}
          onClearDocumentInspection={() => {
            setInspectedDocument(null);
            setInspectedChunks([]);
          }}
          onCloseDrawer={() => setMobileDrawerOpen(false)}
        />
      </SourceDrawer>

      <footer className="flex shrink-0 items-center justify-between pt-1 text-[13px] font-medium text-ink-muted">
        <span>{t.footer.tagline}</span>
        <span>
          {health
            ? `${health.service} v${health.version}`
            : t.footer.defaultApi}
        </span>
      </footer>
    </div>
  );
}

export default function HomePage() {
  return (
    <I18nProvider>
      <ToastProvider>
        <WorkspaceApp />
      </ToastProvider>
    </I18nProvider>
  );
}
