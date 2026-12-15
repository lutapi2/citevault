"use client";

import { useFocusTrap } from "@/hooks/useFocusTrap";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  destructive?: boolean;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  destructive = true,
}: ConfirmDialogProps) {
  const dialogRef = useFocusTrap(open, onCancel);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--cv-backdrop)] p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onCancel}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-desc"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-line-subtle bg-surface-elevated p-5 shadow-elevated"
      >
        <h2
          id="confirm-dialog-title"
          className="font-display text-lg font-semibold text-ink-primary"
        >
          {title}
        </h2>
        <p
          id="confirm-dialog-desc"
          className="mt-2 text-[13px] leading-relaxed text-ink-secondary"
        >
          {description}
        </p>

        <div className="mt-5 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[36px] rounded-md border border-line-subtle bg-surface-card px-3.5 py-1.5 text-[13px] font-medium text-ink-primary shadow-card transition duration-150 ease-out hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[36px] rounded-md px-3.5 py-1.5 text-[13px] font-semibold shadow-card transition duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-elevated ${
              destructive
                ? "border border-status-error-border bg-status-error-dot text-accent-contrast hover:opacity-90 focus-visible:ring-status-error-dot"
                : "bg-gradient-to-b from-accent-500 to-accent-600 text-accent-contrast hover:from-accent-600 hover:to-accent-700 focus-visible:ring-accent-500"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
