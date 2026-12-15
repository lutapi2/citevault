"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

import { useI18n } from "@/lib/i18n";
import type { Workspace } from "@/lib/types";

interface WorkspaceSelectorProps {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  onSelectWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: (name: string) => Promise<void>;
}

export function WorkspaceSelector({
  workspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  onCreateWorkspace,
}: WorkspaceSelectorProps) {
  const { t } = useI18n();
  const listboxId = useId();
  const inputId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) ?? null,
    [workspaces, activeWorkspaceId]
  );

  const [isOpen, setIsOpen] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const [newName, setNewName] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const filteredWorkspaces = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter((w) => w.name.toLowerCase().includes(q));
  }, [workspaces, filterText]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
        setFilterText("");
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [filterText, isOpen]);

  function handleSelect(ws: Workspace) {
    onSelectWorkspace(ws.id);
    setIsOpen(false);
    setFilterText("");
  }

  function handleComboboxKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      setHighlightedIndex((prev) =>
        filteredWorkspaces.length === 0
          ? 0
          : (prev + 1) % filteredWorkspaces.length
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      setHighlightedIndex((prev) =>
        filteredWorkspaces.length === 0
          ? 0
          : (prev - 1 + filteredWorkspaces.length) % filteredWorkspaces.length
      );
    } else if (e.key === "Enter") {
      if (isOpen && filteredWorkspaces[highlightedIndex]) {
        e.preventDefault();
        handleSelect(filteredWorkspaces[highlightedIndex]);
      } else {
        setIsOpen(true);
      }
    } else if (e.key === "Escape") {
      setIsOpen(false);
      setFilterText("");
    }
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setInlineError(t.workspace.emptyError);
      return;
    }

    const normalizedTarget = trimmed.toLowerCase();
    const isDuplicate = workspaces.some(
      (w) =>
        w.name.trim().toLowerCase() === normalizedTarget ||
        w.slug.trim().toLowerCase() === normalizedTarget
    );
    if (isDuplicate) {
      setInlineError(t.workspace.duplicateError);
      return;
    }

    setInlineError(null);
    setIsCreating(true);
    try {
      await onCreateWorkspace(trimmed);
      setNewName("");
    } catch (err) {
      setInlineError(
        err instanceof Error ? err.message : t.workspace.createFailed
      );
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 rounded-lg border border-line-subtle bg-surface-panel px-4 py-2.5 shadow-card">
      <div
        ref={containerRef}
        className="relative flex flex-wrap items-center gap-2.5"
      >
        <label
          htmlFor={inputId}
          className="text-[13px] font-medium text-ink-secondary"
        >
          {t.workspace.label}
        </label>
        <div className="relative">
          <input
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={isOpen}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={
              isOpen && filteredWorkspaces[highlightedIndex]
                ? `${listboxId}-opt-${filteredWorkspaces[highlightedIndex].id}`
                : undefined
            }
            value={isOpen ? filterText : activeWorkspace?.name ?? ""}
            placeholder={
              workspaces.length === 0
                ? t.workspace.noWorkspaces
                : activeWorkspace?.name ?? t.workspace.selectPlaceholder
            }
            onFocus={() => {
              setIsOpen(true);
              setFilterText("");
            }}
            onChange={(e) => {
              setFilterText(e.target.value);
              if (!isOpen) setIsOpen(true);
            }}
            onKeyDown={handleComboboxKeyDown}
            className="min-h-[36px] w-48 rounded-md border border-line-subtle bg-surface-elevated pl-3 pr-8 text-[13px] font-medium text-ink-primary shadow-card transition duration-150 ease-out placeholder:font-normal placeholder:text-ink-muted hover:border-line-strong focus:border-accent-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/35 sm:w-56"
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label={isOpen ? t.workspace.closeList : t.workspace.openList}
            onClick={() => {
              setIsOpen((prev) => !prev);
              setFilterText("");
            }}
            className="absolute inset-y-0 right-0 flex items-center px-2.5 text-ink-muted transition duration-150 ease-out hover:text-ink-primary"
          >
            <svg
              className={`h-3.5 w-3.5 transition-transform duration-150 ease-out ${isOpen ? "rotate-180" : ""}`}
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                clipRule="evenodd"
              />
            </svg>
          </button>

          {isOpen && (
            <ul
              id={listboxId}
              role="listbox"
              aria-label={t.workspace.label}
              className="cv-scrollbar absolute left-0 z-40 mt-1.5 max-h-56 w-full overflow-y-auto rounded-lg border border-line-subtle bg-surface-elevated p-1.5 shadow-elevated"
            >
              {filteredWorkspaces.length === 0 ? (
                <li className="px-3 py-2 text-[13px] text-ink-muted">
                  {workspaces.length === 0
                    ? t.workspace.noWorkspaces
                    : t.workspace.noMatches}
                </li>
              ) : (
                filteredWorkspaces.map((ws, idx) => {
                  const selected = ws.id === activeWorkspaceId;
                  const highlighted = idx === highlightedIndex;
                  return (
                    <li
                      key={ws.id}
                      id={`${listboxId}-opt-${ws.id}`}
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelect(ws);
                      }}
                      className={`flex cursor-pointer items-center justify-between rounded-sm px-3 py-1.5 text-[13px] transition duration-150 ease-out ${
                        highlighted
                          ? "bg-surface-subtle text-ink-primary"
                          : "text-ink-secondary"
                      } ${selected ? "font-semibold text-accent-700" : ""}`}
                    >
                      <span className="truncate">{ws.name}</span>
                      {selected && (
                        <span className="ml-2 text-[13px] text-accent-600">
                          ✓
                        </span>
                      )}
                    </li>
                  );
                })
              )}
            </ul>
          )}
        </div>
      </div>

      <form
        onSubmit={(e) => void handleCreateSubmit(e)}
        noValidate
        className="flex flex-col items-end gap-1"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={newName}
            aria-label={t.workspace.newPlaceholder}
            aria-invalid={Boolean(inlineError)}
            onChange={(e) => {
              setNewName(e.target.value);
              if (inlineError) setInlineError(null);
            }}
            placeholder={t.workspace.newPlaceholder}
            className={`min-h-[36px] w-40 rounded-md border bg-surface-card px-3 text-[13px] text-ink-primary shadow-card transition duration-150 ease-out placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/35 sm:w-48 ${
              inlineError
                ? "border-status-error-border focus:border-status-error-dot"
                : "border-line-subtle focus:border-accent-500"
            }`}
          />
          <button
            type="submit"
            disabled={isCreating}
            className="min-h-[36px] rounded-md bg-gradient-to-b from-accent-500 to-accent-600 px-3.5 text-[13px] font-semibold text-accent-contrast shadow-card transition duration-150 ease-out hover:from-accent-600 hover:to-accent-700 disabled:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-panel"
          >
            {t.workspace.createButton}
          </button>
        </div>
        {inlineError && (
          <p role="alert" className="text-[13px] font-medium text-status-error-text">
            {inlineError}
          </p>
        )}
      </form>
    </div>
  );
}
