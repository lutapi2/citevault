"use client";

import { useEffect, useRef, useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { normalizeDocument } from "@/lib/adapters";
import { useI18n } from "@/lib/i18n";
import type { DocumentItem } from "@/lib/types";

interface DocumentsPanelProps {
  documents: DocumentItem[];
  activeWorkspaceId: string;
  inspectedDocumentId: string | null;
  selectedFilterDocIds: string[];
  isUploading: boolean;
  uploadProgress: number | null;
  uploadingFilename: string | null;
  docError: string | null;
  onUploadFile: (file: File) => Promise<void>;
  onRetryUpload?: (doc: DocumentItem) => Promise<void>;
  onDeleteDocument: (documentId: string) => Promise<void>;
  onInspectDocument: (doc: DocumentItem) => void;
  onToggleFilterDocument: (documentId: string) => void;
  onRefreshDocuments: () => void;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "es" ? "es-ES" : "en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function DocumentTypeIcon({
  filename,
  contentType,
}: {
  filename: string;
  contentType: string;
}) {
  const isPdf =
    filename.toLowerCase().endsWith(".pdf") ||
    contentType.toLowerCase().includes("pdf");

  return (
    <span
      aria-hidden="true"
      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-sm border text-[11px] font-bold tracking-tight ${
        isPdf
          ? "border-status-error-border bg-status-error-bg text-status-error-text"
          : "border-status-info-border bg-status-info-bg text-status-info-text"
      }`}
    >
      {isPdf ? "PDF" : "MD"}
    </span>
  );
}

export function DocumentsPanel({
  documents,
  activeWorkspaceId,
  inspectedDocumentId,
  selectedFilterDocIds,
  isUploading,
  uploadProgress,
  uploadingFilename,
  docError,
  onUploadFile,
  onRetryUpload,
  onDeleteDocument,
  onInspectDocument,
  onToggleFilterDocument,
  onRefreshDocuments,
}: DocumentsPanelProps) {
  const { locale, t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [pendingDeleteDoc, setPendingDeleteDoc] = useState<DocumentItem | null>(
    null
  );

  useEffect(() => {
    if (!openMenuId) return;
    function handleClose(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (!target.closest("[data-doc-menu]")) {
        setOpenMenuId(null);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setOpenMenuId(null);
    }
    document.addEventListener("mousedown", handleClose);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClose);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [openMenuId]);

  async function handleFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file || !activeWorkspaceId || isUploading) return;
    await onUploadFile(file);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    if (!activeWorkspaceId || isUploading) return;
    setIsDragging(true);
  }

  function handleDragLeave(e: React.DragEvent) {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragging(false);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    if (!activeWorkspaceId || isUploading) return;
    void handleFiles(e.dataTransfer.files);
  }

  return (
    <section
      aria-label={t.documents.title}
      onDragOver={handleDragOver}
      onDragEnter={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative flex h-full min-h-0 flex-col rounded-lg border bg-surface-panel p-4 shadow-panel transition duration-150 ease-out ${
        isDragging
          ? "border-accent-500 bg-accent-50/60 ring-2 ring-accent-400/40"
          : "border-line-subtle"
      }`}
    >
      <div className="flex items-center justify-between gap-2 pb-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-ink-primary">
            {t.documents.title}
          </h2>
          <p className="text-[13px] font-medium text-ink-muted">
            {documents.length}{" "}
            {documents.length === 1
              ? t.documents.singular
              : t.documents.plural}
          </p>
        </div>

        <label
          className={`inline-flex min-h-[32px] shrink-0 cursor-pointer items-center rounded-md border px-2.5 py-1 text-[13px] font-semibold shadow-card transition duration-150 ease-out focus-within:ring-2 focus-within:ring-accent-500 ${
            activeWorkspaceId && !isUploading
              ? "border-line-subtle bg-surface-elevated text-accent-700 hover:border-accent-200 hover:bg-accent-50"
              : "cursor-not-allowed border-line-subtle bg-surface-subtle text-ink-muted opacity-60"
          }`}
        >
          {isUploading ? t.documents.indexing : t.documents.upload}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.md,.markdown,.txt"
            disabled={!activeWorkspaceId || isUploading}
            onChange={(e) => void handleFiles(e.target.files)}
            className="sr-only"
          />
        </label>
      </div>

      {isUploading && uploadProgress !== null && (
        <div
          role="status"
          aria-label={t.documents.uploadProgressAria}
          className="mb-2.5 rounded-md border border-accent-200 bg-accent-50 p-2.5 shadow-card"
        >
          <div className="flex items-center justify-between gap-2 text-[13px] text-ink-primary">
            <span className="truncate font-medium" title={uploadingFilename ?? ""}>
              {uploadingFilename ?? t.documents.uploadingFallback}
            </span>
            <span className="shrink-0 font-mono font-semibold text-accent-700">
              {uploadProgress >= 95 ? t.documents.indexing : `${uploadProgress}%`}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-pill bg-accent-100">
            <div
              className="h-full rounded-pill bg-accent-600 transition-all duration-200 ease-out"
              style={{ width: `${Math.max(8, uploadProgress)}%` }}
            />
          </div>
        </div>
      )}

      {docError && (
        <p
          role="alert"
          className="mb-2.5 rounded-md border border-status-error-border bg-status-error-bg p-2.5 text-[13px] font-medium text-status-error-text"
        >
          {docError}
        </p>
      )}

      {isDragging && (
        <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-md border-2 border-dashed border-accent-500 bg-surface-elevated/95 text-center shadow-elevated">
          <p className="px-4 text-sm font-semibold text-accent-700">
            {t.documents.dropHint}
          </p>
        </div>
      )}

      <div className="cv-scrollbar mt-1 flex-1 min-h-0 space-y-2.5 overflow-y-auto pr-1">
        {documents.length === 0 ? (
          <div className="flex h-full min-h-[140px] flex-col items-center justify-center rounded-md border border-dashed border-line-strong bg-surface-card/60 p-4 text-center">
            <p className="text-[13px] font-medium text-ink-secondary">
              {t.documents.emptyTitle}
            </p>
            <p className="mt-1 text-[13px] text-ink-muted">
              {t.documents.emptySubtitle}
            </p>
          </div>
        ) : (
          documents.map((doc) => {
            const norm = normalizeDocument(doc);
            const isInspected = inspectedDocumentId === doc.id;
            const isFiltered = selectedFilterDocIds.includes(doc.id);

            const statusBadge =
              norm.normalizedStatus === "error"
                ? "border-status-error-border bg-status-error-bg text-status-error-text"
                : norm.normalizedStatus === "processing"
                  ? "border-status-warning-border bg-status-warning-bg text-status-warning-text"
                  : "border-status-success-border bg-status-success-bg text-status-success-text";

            const statusLabel =
              norm.normalizedStatus === "error"
                ? t.documents.statusError
                : norm.normalizedStatus === "processing"
                  ? t.documents.statusProcessing
                  : t.documents.statusProcessed;

            return (
              <div
                key={doc.id}
                className={`relative rounded-md border p-3 shadow-card transition duration-150 ease-out ${
                  isInspected
                    ? "border-accent-400 bg-surface-elevated shadow-panel ring-1 ring-accent-200"
                    : isFiltered
                      ? "border-status-info-border bg-surface-elevated"
                      : "border-line-subtle bg-surface-card hover:bg-surface-elevated hover:shadow-panel"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <DocumentTypeIcon
                      filename={doc.filename}
                      contentType={doc.content_type}
                    />
                    <button
                      type="button"
                      onClick={() => onInspectDocument(doc)}
                      title={doc.filename}
                      className="min-w-0 flex-1 rounded-sm text-left text-[13px] font-semibold text-ink-primary transition duration-150 ease-out hover:text-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                    >
                      <span className="block truncate">{doc.filename}</span>
                    </button>
                  </div>

                  <div className="relative shrink-0" data-doc-menu>
                    <button
                      type="button"
                      aria-label={`${t.documents.optionsAria} ${doc.filename}`}
                      aria-expanded={openMenuId === doc.id}
                      onClick={() =>
                        setOpenMenuId((prev) =>
                          prev === doc.id ? null : doc.id
                        )
                      }
                      className="flex h-7 w-7 items-center justify-center rounded-sm text-sm text-ink-secondary transition duration-150 ease-out hover:bg-surface-subtle hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                    >
                      ⋯
                    </button>

                    {openMenuId === doc.id && (
                      <div
                        role="menu"
                        className="absolute right-0 z-30 mt-1 w-48 rounded-lg border border-line-subtle bg-surface-elevated p-1.5 shadow-elevated"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            onInspectDocument(doc);
                          }}
                          className="flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-[13px] font-medium text-ink-primary transition duration-150 ease-out hover:bg-surface-subtle"
                        >
                          {t.documents.inspectChunks}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            onToggleFilterDocument(doc.id);
                          }}
                          className="flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-[13px] font-medium text-ink-primary transition duration-150 ease-out hover:bg-surface-subtle"
                        >
                          {isFiltered
                            ? t.documents.removeFromFilter
                            : t.documents.filterByDoc}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null);
                            setPendingDeleteDoc(doc);
                          }}
                          className="flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-[13px] font-medium text-status-error-text transition duration-150 ease-out hover:bg-status-error-bg"
                        >
                          {t.documents.deleteAction}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-secondary">
                  <span
                    className={`inline-flex items-center rounded-pill border px-2 py-0.5 text-[13px] font-medium ${statusBadge}`}
                  >
                    {statusLabel}
                  </span>
                  {doc.page_count !== null && (
                    <span className="font-medium">
                      {doc.page_count} {t.documents.pagesShort}
                    </span>
                  )}
                  <span className="font-medium">
                    {doc.chunk_count} {t.documents.chunksLabel}
                  </span>
                  <span className="text-ink-muted" title={t.documents.sizeTooltip}>
                    {formatBytes(norm.sizeBytes)}
                  </span>
                  <span className="text-ink-muted">
                    {formatDate(doc.created_at, locale)}
                  </span>
                </div>

                {isFiltered && (
                  <p className="mt-1.5 text-[13px] font-semibold text-status-info-text">
                    {t.documents.filteredLabel}
                  </p>
                )}

                {norm.normalizedStatus === "error" && (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-sm border border-status-error-border bg-status-error-bg px-2.5 py-1.5 text-[13px] text-status-error-text">
                    <span className="truncate font-medium">
                      {doc.error_message ?? t.documents.processingError}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onRetryUpload
                          ? void onRetryUpload(doc)
                          : onRefreshDocuments()
                      }
                      className="shrink-0 font-semibold underline hover:opacity-80"
                    >
                      {t.documents.retry}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <ConfirmDialog
        open={pendingDeleteDoc !== null}
        title={t.documents.confirmDeleteTitle}
        description={
          pendingDeleteDoc
            ? t.documents.confirmDeleteDesc.replace(
                "{filename}",
                pendingDeleteDoc.filename
              )
            : ""
        }
        confirmLabel={t.documents.deleteAction}
        cancelLabel={t.documents.cancel}
        onCancel={() => setPendingDeleteDoc(null)}
        onConfirm={() => {
          const target = pendingDeleteDoc;
          setPendingDeleteDoc(null);
          if (target) {
            void onDeleteDocument(target.id);
          }
        }}
      />
    </section>
  );
}
