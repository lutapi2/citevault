"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useI18n } from "@/lib/i18n";
import type {
  HealthConnectionState,
  HealthStatus,
  WorkspaceMetrics,
} from "@/lib/types";

interface HeaderProps {
  metrics: WorkspaceMetrics | null;
  healthState: HealthConnectionState;
  health: HealthStatus | null;
  onRefreshHealth?: () => void;
}

export function Header({
  metrics,
  healthState,
  health,
  onRefreshHealth,
}: HeaderProps) {
  const { locale, setLocale, t } = useI18n();
  const [metricsOpen, setMetricsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const closeMetrics = useCallback(() => setMetricsOpen(false), []);
  const dialogTrapRef = useFocusTrap(metricsOpen, closeMetrics);

  useEffect(() => {
    if (!metricsOpen) return;
    function onClick(e: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setMetricsOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("mousedown", onClick);
    };
  }, [metricsOpen]);

  const avgLatencySeconds = metrics
    ? `${(metrics.avg_latency_ms / 1000).toFixed(2)} s`
    : "0.00 s";

  const healthStyle =
    healthState === "online"
      ? {
          pill: "bg-status-success-bg border-status-success-border text-status-success-text",
          dot: "bg-status-success-dot",
          pulse: true,
        }
      : healthState === "degraded"
        ? {
            pill: "bg-status-warning-bg border-status-warning-border text-status-warning-text",
            dot: "bg-status-warning-dot",
            pulse: false,
          }
        : healthState === "offline"
          ? {
              pill: "bg-status-error-bg border-status-error-border text-status-error-text",
              dot: "bg-status-error-dot",
              pulse: false,
            }
          : {
              pill: "bg-surface-subtle border-line-subtle text-ink-secondary",
              dot: "bg-ink-muted",
              pulse: false,
            };

  const statusText =
    healthState === "online"
      ? t.header.statusOnline
      : healthState === "degraded"
        ? t.header.statusDegraded
        : healthState === "offline"
          ? t.header.statusOffline
          : t.header.statusChecking;

  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle bg-surface-panel px-4 py-2.5 shadow-card">
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink-primary">
            CiteVault
          </h1>
          <span className="text-[13px] font-medium text-ink-secondary">
            {t.header.subtitle}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {metrics && (
          <div ref={popoverRef} className="relative">
            <button
              type="button"
              onClick={() => setMetricsOpen((v) => !v)}
              aria-expanded={metricsOpen}
              className="flex min-h-[34px] items-center gap-2.5 rounded-md border border-line-subtle bg-surface-card px-3 py-1 text-[13px] text-ink-secondary shadow-card transition duration-150 ease-out hover:bg-surface-elevated hover:shadow-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            >
              <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary">
                <svg
                  className="h-3.5 w-3.5 text-ink-muted"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M2 11a1 1 0 011-1h2a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5zm6-4a1 1 0 011-1h2a1 1 0 011 1v9a1 1 0 01-1 1H9a1 1 0 01-1-1V7zm6-3a1 1 0 011-1h2a1 1 0 011 1v12a1 1 0 01-1 1h-2a1 1 0 01-1-1V4z" />
                </svg>
                {t.header.metricsButton}:
              </span>
              <span className="font-semibold text-ink-primary">
                {metrics.total_queries}
              </span>
              <span className="text-line-strong" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-accent-700">
                <svg
                  className="h-3.5 w-3.5 text-ink-muted"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path
                    fillRule="evenodd"
                    d="M10 18a8 8 0 100-16 8 8 0 000 16zm.75-13a.75.75 0 00-1.5 0v5c0 .414.336.75.75.75h4a.75.75 0 000-1.5h-3.25V5z"
                    clipRule="evenodd"
                  />
                </svg>
                {avgLatencySeconds}
              </span>
              <span className="hidden text-line-strong sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden font-medium text-ink-secondary sm:inline">
                {metrics.total_tokens_estimate.toLocaleString()} tok
              </span>
            </button>

            {metricsOpen && (
              <div
                ref={dialogTrapRef}
                role="dialog"
                aria-modal="false"
                aria-label={t.header.metricsTitle}
                className="absolute right-0 z-40 mt-2 w-72 rounded-xl border border-line-subtle bg-surface-elevated p-4 shadow-elevated"
              >
                <div className="flex items-center justify-between pb-2.5">
                  <h2 className="text-[13px] font-semibold text-ink-primary">
                    {t.header.metricsTitle}
                  </h2>
                  <button
                    type="button"
                    onClick={closeMetrics}
                    aria-label={t.header.closeMetrics}
                    className="rounded-sm px-1.5 py-0.5 text-[13px] font-medium text-ink-secondary transition duration-150 ease-out hover:bg-surface-subtle hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                  >
                    ✕
                  </button>
                </div>
                <dl className="space-y-2.5 border-t border-line-subtle pt-2.5 text-[13px]">
                  <div className="flex items-center justify-between">
                    <dt className="text-ink-secondary">{t.header.queries}</dt>
                    <dd className="font-semibold text-ink-primary">
                      {metrics.total_queries}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-ink-secondary">{t.header.avgLatency}</dt>
                    <dd className="font-semibold text-accent-700">
                      {avgLatencySeconds}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-ink-secondary">{t.header.estimatedTokens}</dt>
                    <dd className="font-semibold text-ink-primary">
                      {metrics.total_tokens_estimate.toLocaleString()}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-ink-secondary">{t.header.avgCitations}</dt>
                    <dd className="font-semibold text-ink-primary">
                      {metrics.avg_used_citations.toFixed(1)}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onRefreshHealth}
          title={
            health
              ? `${statusText} (${health.environment})`
              : t.header.refreshHealth
          }
          aria-label={statusText}
          className={`flex min-h-[34px] items-center gap-2 rounded-pill border px-3 py-1 text-[13px] font-medium shadow-card transition duration-150 ease-out hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${healthStyle.pill}`}
        >
          <span className="relative flex h-2.5 w-2.5 items-center justify-center" aria-hidden="true">
            {healthStyle.pulse && (
              <span
                className={`absolute inline-flex h-full w-full rounded-pill opacity-60 motion-safe:animate-ping ${healthStyle.dot}`}
              />
            )}
            <span className={`relative h-2 w-2 rounded-pill ${healthStyle.dot}`} />
          </span>
          <span>{statusText}</span>
        </button>

        <div
          role="group"
          aria-label={t.languageLabel}
          className="flex min-h-[34px] items-center rounded-md border border-line-subtle bg-surface-subtle p-0.5 text-[13px]"
        >
          <button
            type="button"
            onClick={() => setLocale("es")}
            aria-pressed={locale === "es"}
            className={`rounded-sm px-2.5 py-1 font-semibold transition duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
              locale === "es"
                ? "bg-surface-elevated text-ink-primary shadow-card"
                : "text-ink-secondary hover:text-ink-primary"
            }`}
          >
            ES
          </button>
          <button
            type="button"
            onClick={() => setLocale("en")}
            aria-pressed={locale === "en"}
            className={`rounded-sm px-2.5 py-1 font-semibold transition duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
              locale === "en"
                ? "bg-surface-elevated text-ink-primary shadow-card"
                : "text-ink-secondary hover:text-ink-primary"
            }`}
          >
            EN
          </button>
        </div>
      </div>
    </header>
  );
}
