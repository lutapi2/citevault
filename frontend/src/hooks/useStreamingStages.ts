"use client";

import { useEffect, useState } from "react";

import type { StreamingStage } from "@/lib/types";

interface UseStreamingStagesOptions {
  isStreaming: boolean;
  hasCitations: boolean;
  hasTokens: boolean;
  serverStage?: StreamingStage | null;
}

/**
 * Provides multi-stage retrieval/generation progress (`searching -> reranking -> generating`).
 * TODO: Remove simulated timed transitions once the backend emits native `event: stage`
 * SSE frames for each retrieval/reranking/generation phase.
 */
export function useStreamingStages({
  isStreaming,
  hasCitations,
  hasTokens,
  serverStage = null,
}: UseStreamingStagesOptions): StreamingStage | null {
  const [simulatedStage, setSimulatedStage] = useState<StreamingStage>("searching");

  useEffect(() => {
    if (!isStreaming) {
      setSimulatedStage("searching");
      return;
    }

    if (hasTokens) {
      setSimulatedStage("generating");
      return;
    }

    if (hasCitations) {
      setSimulatedStage("reranking");
      const toGenerating = window.setTimeout(() => {
        setSimulatedStage("generating");
      }, 450);
      return () => window.clearTimeout(toGenerating);
    }

    setSimulatedStage("searching");
    const toRerank = window.setTimeout(() => {
      setSimulatedStage("reranking");
    }, 550);

    return () => window.clearTimeout(toRerank);
  }, [isStreaming, hasCitations, hasTokens]);

  if (!isStreaming) return null;
  return serverStage ?? simulatedStage;
}
