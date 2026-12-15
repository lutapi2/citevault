import type {
  Citation,
  DocumentChunkItem,
  DocumentItem,
  HealthStatus,
  QueryDonePayload,
  StreamingStage,
  Workspace,
  WorkspaceMetrics,
} from "./types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

async function extractErrorMessage(res: Response): Promise<string> {
  try {
    const payload = (await res.json()) as { detail?: string };
    if (payload.detail) {
      return payload.detail;
    }
  } catch {
    // Ignore non-JSON error bodies.
  }
  return `Request failed with HTTP ${res.status}`;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }
  return (await res.json()) as T;
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthStatus> {
  return requestJson<HealthStatus>("/health", { signal });
}

export function listWorkspaces(): Promise<Workspace[]> {
  return requestJson<Workspace[]>("/workspaces");
}

export function createWorkspace(name: string): Promise<Workspace> {
  return requestJson<Workspace>("/workspaces", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export function listDocuments(workspaceId: string): Promise<DocumentItem[]> {
  return requestJson<DocumentItem[]>(`/workspaces/${workspaceId}/documents`);
}

export async function uploadDocument(
  workspaceId: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<DocumentItem> {
  const formData = new FormData();
  formData.append("file", file);

  return new Promise<DocumentItem>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/workspaces/${workspaceId}/documents`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const pct = Math.min(95, Math.round((event.loaded / event.total) * 95));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        try {
          resolve(JSON.parse(xhr.responseText) as DocumentItem);
        } catch {
          reject(new Error("Invalid server response after upload."));
        }
        return;
      }

      let message = `Upload failed with HTTP ${xhr.status}`;
      try {
        const payload = JSON.parse(xhr.responseText) as { detail?: string };
        if (payload.detail) message = payload.detail;
      } catch {
        // Ignore non-JSON error bodies.
      }
      reject(new Error(message));
    };

    xhr.onerror = () => {
      reject(new Error("Network error while uploading document."));
    };

    xhr.send(formData);
  });
}

export async function deleteDocument(
  workspaceId: string,
  documentId: string
): Promise<void> {
  const res = await fetch(
    `${API_BASE}/workspaces/${workspaceId}/documents/${documentId}`,
    { method: "DELETE" }
  );
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }
}

export function listDocumentChunks(
  workspaceId: string,
  documentId: string
): Promise<DocumentChunkItem[]> {
  return requestJson<DocumentChunkItem[]>(
    `/workspaces/${workspaceId}/documents/${documentId}/chunks`
  );
}

export function fetchWorkspaceMetrics(
  workspaceId: string
): Promise<WorkspaceMetrics> {
  return requestJson<WorkspaceMetrics>(`/workspaces/${workspaceId}/metrics`);
}

export interface StreamQueryCallbacks {
  onStage?: (stage: StreamingStage) => void;
  onCitations: (citations: Citation[]) => void;
  onToken: (text: string) => void;
  onDone: (payload: QueryDonePayload) => void;
  onError: (detail: string) => void;
}

export interface StreamQueryOptions {
  topK?: number;
  documentIds?: string[];
  listMode?: boolean;
  signal?: AbortSignal;
}

/**
 * Streams RAG answers via SSE.
 * Note on `listMode`: when enabled, sends `list_mode: true` alongside a higher `top_k`
 * (Pydantic ignores unknown fields until backend implements exhaustive retrieval).
 */
export async function streamWorkspaceQuery(
  workspaceId: string,
  question: string,
  callbacks: StreamQueryCallbacks,
  options?: StreamQueryOptions
): Promise<void> {
  const payload: Record<string, unknown> = {
    question,
    top_k: options?.topK ?? 6,
  };
  if (options?.documentIds && options.documentIds.length > 0) {
    payload.document_ids = options.documentIds;
  }
  if (options?.listMode) {
    payload.list_mode = true;
  }

  const res = await fetch(`${API_BASE}/workspaces/${workspaceId}/query/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: options?.signal,
  });

  if (!res.ok) {
    throw new Error(await extractErrorMessage(res));
  }
  if (!res.body) {
    throw new Error("Streaming response body is unavailable.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processFrame = (rawFrame: string) => {
    const trimmed = rawFrame.trim();
    if (!trimmed) return;
    let eventName = "message";
    let dataLine = "";

    for (const line of trimmed.split(/\r?\n/)) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLine += line.slice(5).trim();
      }
    }

    if (!dataLine) return;
    const parsed = JSON.parse(dataLine) as Record<string, unknown>;

    if (eventName === "stage") {
      const stage = String(parsed.stage ?? "") as StreamingStage;
      if (
        stage === "searching" ||
        stage === "reranking" ||
        stage === "generating"
      ) {
        callbacks.onStage?.(stage);
      }
    } else if (eventName === "citations") {
      callbacks.onCitations((parsed.citations as Citation[]) ?? []);
    } else if (eventName === "token") {
      callbacks.onToken(String(parsed.text ?? ""));
    } else if (eventName === "done") {
      callbacks.onDone(parsed as unknown as QueryDonePayload);
    } else if (eventName === "error") {
      callbacks.onError(String(parsed.detail ?? "Streaming error"));
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      processFrame(frame);
      boundary = buffer.indexOf("\n\n");
    }
  }

  if (buffer.trim()) {
    processFrame(buffer);
  }
}
