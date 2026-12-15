export interface HealthStatus {
  status: string;
  service: string;
  environment: string;
  version: string;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  created_at: string;
}

export interface DocumentItem {
  id: string;
  workspace_id: string;
  filename: string;
  content_type: string;
  sha256: string;
  status: string;
  page_count: number | null;
  chunk_count: number;
  created_at: string;
  // Optional backend extensions (tolerant adapter fallback when absent)
  size_bytes?: number | null;
  file_size?: number | null;
  error_message?: string | null;
}

export interface DocumentChunkItem {
  id: string;
  document_id: string;
  chunk_index: number;
  page_number: number | null;
  section_title: string | null;
  content: string;
  token_estimate: number;
}

export interface Citation {
  index: number;
  chunk_id: string;
  document_id: string;
  filename: string;
  chunk_index: number;
  page_number: number | null;
  section_title: string | null;
  excerpt: string;
  content: string;
  vector_score: number | null;
  fts_score: number | null;
  rrf_score: number;
  // Optional backend extensions (tolerant adapter fallback when absent)
  bm25_score?: number | null;
  hybrid_score?: number | null;
  page?: number | null;
  passage_start?: number | null;
  passage_end?: number | null;
}

export interface QueryDonePayload {
  answer: string;
  used_citations: number[];
  latency_ms: number;
  prompt_tokens_estimate: number;
  completion_tokens_estimate: number;
  total_tokens_estimate: number;
}

export interface QueryLogItem {
  id: string;
  question: string;
  top_k: number;
  retrieved_count: number;
  used_citation_count: number;
  prompt_tokens_estimate: number;
  completion_tokens_estimate: number;
  total_tokens_estimate: number;
  latency_ms: number;
  status: string;
  model_name: string;
  created_at: string;
}

export interface WorkspaceMetrics {
  workspace_id: string;
  total_queries: number;
  avg_latency_ms: number;
  total_tokens_estimate: number;
  avg_used_citations: number;
  recent_logs: QueryLogItem[];
}

export type StreamingStage = "searching" | "reranking" | "generating";

export type HealthConnectionState = "checking" | "online" | "degraded" | "offline";

export interface ChatMessage {
  id: string;
  question: string;
  answer: string;
  citations: Citation[];
  usedCitations: number[];
  latencyMs: number | null;
  totalTokensEstimate: number | null;
  isStreaming: boolean;
  error: string | null;
  aborted?: boolean;
  feedback?: "up" | "down" | null;
  topK?: number;
  documentIds?: string[];
  listMode?: boolean;
}
