"use client";

import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useI18n } from "@/lib/i18n";

interface SourceDrawerProps {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export function SourceDrawer({ open, onClose, children }: SourceDrawerProps) {
  const { t } = useI18n();
  const drawerRef = useFocusTrap(open, onClose);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[var(--cv-backdrop)] backdrop-blur-sm md:hidden"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={t.sources.drawerAria}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col p-2.5"
      >
        {children}
      </div>
    </div>
  );
}
