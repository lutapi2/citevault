"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export type Locale = "es" | "en";

const LOCALE_STORAGE_KEY = "citevault:locale";

export const TRANSLATIONS = {
  es: {
    skipToChat: "Saltar al chat",
    languageLabel: "Idioma",
    header: {
      subtitle: "Búsqueda híbrida verificable · Citas por página",
      metricsButton: "Métricas",
      metricsTitle: "Telemetría del workspace",
      queries: "Consultas",
      avgLatency: "Latencia media",
      estimatedTokens: "Tokens estimados",
      avgCitations: "Citas promedio",
      statusOnline: "API conectada",
      statusDegraded: "API degradada",
      statusOffline: "API sin conexión",
      statusChecking: "Verificando API...",
      refreshHealth: "Comprobar estado de la API",
      closeMetrics: "Cerrar métricas",
    },
    workspace: {
      label: "Workspace",
      selectPlaceholder: "Seleccionar workspace...",
      noWorkspaces: "Sin workspaces aún",
      noMatches: "Sin coincidencias",
      newPlaceholder: "Nuevo workspace...",
      createButton: "Crear",
      emptyError: "Escribe un nombre para el workspace.",
      duplicateError: "Ya existe un workspace con ese nombre.",
      createdToast: "Workspace creado.",
      createFailed: "No se pudo crear el workspace.",
      openList: "Abrir lista",
      closeList: "Cerrar lista",
    },
    tabs: {
      documents: "Documentos",
      chat: "Chat",
      sources: "Fuentes",
    },
    documents: {
      title: "Documentos",
      singular: "archivo",
      plural: "archivos",
      upload: "+ Subir PDF/MD",
      indexing: "Indexando...",
      uploadProgressAria: "Progreso de subida",
      uploadingFallback: "Subiendo archivo...",
      dropHint: "Suelta el archivo PDF o Markdown para indexarlo",
      emptyTitle: "Arrastra un PDF o Markdown aquí, o usa el botón de subida.",
      emptySubtitle: "Se indexará en búsqueda vectorial y léxica.",
      optionsAria: "Opciones para",
      inspectChunks: "Ver fragmentos",
      filterByDoc: "Filtrar chat por este doc",
      removeFromFilter: "Quitar del filtro",
      deleteAction: "Eliminar",
      statusError: "error",
      statusProcessing: "procesando",
      statusProcessed: "indexado",
      pagesShort: "pág.",
      chunksLabel: "chunks",
      sizeTooltip: "Tamaño del archivo",
      filteredLabel: "Filtrado en consultas",
      processingError: "Error al procesar",
      retry: "Reintentar",
      confirmDeleteTitle: "Eliminar documento",
      confirmDeleteDesc:
        '¿Seguro que quieres eliminar "{filename}" y todos sus fragmentos indexados? Esta acción no se puede deshacer.',
      cancel: "Cancelar",
      uploadedToast: 'Documento "{filename}" indexado.',
      deletedToast: "Documento eliminado.",
    },
    chat: {
      title: "Grounded RAG Stream",
      subtitle: "Respuestas por SSE con citas verificables [n]",
      optionsButton: "Opciones",
      chunksUnit: "chunks",
      docUnit: "doc",
      listBadge: "Listado completo",
      topKLabel: "Fragmentos (top_k):",
      listModeLabel: "Modo listado completo",
      listModeTooltip:
        "Envía list_mode=true y top_k=20 para preguntas de listado exhaustivo",
      filterDocLabel: "Filtrar por documento:",
      allDocs: "Todos",
      logAria: "Historial de conversación",
      emptyTitle: "Haz una pregunta sobre los documentos del workspace",
      emptySubtitle:
        "Cada afirmación incluirá citas [n] enlazadas a su página y pasaje exacto.",
      suggestions: [
        "Resume los puntos principales de los documentos indexados.",
        "¿Qué requisitos, plazos o métricas clave se mencionan?",
        "Lista todas las entidades, fechas o secciones relevantes encontradas.",
        "¿Qué riesgos o limitaciones se señalan en las fuentes?",
      ],
      newMessageBtn: "↓ Nuevo mensaje",
      composerAria: "Pregunta sobre tus documentos",
      composerPlaceholder:
        "Pregunta sobre los documentos...",
      composerDisabledPlaceholder: "Crea o selecciona un workspace primero...",
      stop: "Detener",
      send: "Enviar",
      clearChat: "Limpiar",
      exportMarkdown: "Exportar MD",
      clearedToast: "Conversación limpiada.",
      exportedToast: "Conversación exportada en Markdown.",
      stageSearching: "Buscando",
      stageReranking: "Reordenando",
      stageGenerating: "Generando",
      abortedNotice: "Respuesta detenida por el usuario.",
      basedOnPrefix: "Basado en",
      basedOnMiddle: "de",
      basedOnSuffix: "fragmentos",
      viewMoreResults: "Ver más resultados",
      copy: "Copiar",
      copied: "Copiado ✓",
      regenerate: "Regenerar",
      helpful: "Útil",
      notHelpful: "Poco útil",
      completedAnnouncement: "Respuesta completada con {count} citas.",
      stoppedAnnouncement: "Generación detenida.",
      errorAnnouncement: "Error en la consulta: {detail}",
    },
    sources: {
      title: "Interactive Source Viewer",
      subtitleCitations: "Verifica pasajes, páginas y scores de ranking",
      subtitleChunks: "Fragmentos:",
      backToCitations: "Volver a citas",
      loadingChunks: "Cargando fragmentos del documento...",
      noChunks: "No se encontraron fragmentos.",
      emptyPrompt: "Selecciona una cita [n] para verificar la fuente",
      prevSource: "Fuente anterior",
      nextSource: "Fuente siguiente",
      pageLabel: "Página",
      pageUnknown: "Página n/d",
      sectionLabel: "Sección:",
      copyPassage: "Copiar pasaje",
      copied: "Copiado ✓",
      scoreVector: "Vector",
      scoreVectorTooltip: "Similitud semántica por coseno (pgvector, 0–1).",
      scoreBm25: "BM25 / FTS",
      scoreBm25Tooltip:
        "Relevancia léxica por coincidencia exacta de términos (PostgreSQL FTS / BM25).",
      scoreHybrid: "Híbrido",
      scoreHybridTooltip:
        "Fusión híbrida Reciprocal Rank Fusion (combina ranking vectorial + léxico).",
      closeDrawer: "Cerrar visor",
      drawerAria: "Visor de fuente citada",
    },
    citations: {
      unavailableLabel: "Fuente {index} no disponible",
      unavailableTooltip:
        "Fuente [{index}] no existe en los fragmentos recuperados",
      viewSourceLabel: "Ver fuente {index}{page}",
      pageFragment: ", página {page}",
      previewPage: "Página {page}",
    },
    footer: {
      tagline: "CiteVault · Workspace RAG Híbrido",
      defaultApi: "CiteVault API v0.1.0",
    },
  },
  en: {
    skipToChat: "Skip to chat",
    languageLabel: "Language",
    header: {
      subtitle: "Verifiable Hybrid Search · Page-Level Citations",
      metricsButton: "Metrics",
      metricsTitle: "Workspace telemetry",
      queries: "Queries",
      avgLatency: "Avg latency",
      estimatedTokens: "Estimated tokens",
      avgCitations: "Avg citations",
      statusOnline: "API online",
      statusDegraded: "API degraded",
      statusOffline: "API offline",
      statusChecking: "Checking API...",
      refreshHealth: "Check API health",
      closeMetrics: "Close metrics",
    },
    workspace: {
      label: "Workspace",
      selectPlaceholder: "Select workspace...",
      noWorkspaces: "No workspaces yet",
      noMatches: "No matching workspaces",
      newPlaceholder: "New workspace...",
      createButton: "Create",
      emptyError: "Enter a workspace name.",
      duplicateError: "A workspace with that name already exists.",
      createdToast: "Workspace created.",
      createFailed: "Could not create workspace.",
      openList: "Open list",
      closeList: "Close list",
    },
    tabs: {
      documents: "Documents",
      chat: "Chat",
      sources: "Sources",
    },
    documents: {
      title: "Documents",
      singular: "file",
      plural: "files",
      upload: "+ Upload PDF/MD",
      indexing: "Indexing...",
      uploadProgressAria: "Upload progress",
      uploadingFallback: "Uploading file...",
      dropHint: "Drop PDF or Markdown file to index it",
      emptyTitle: "Drag & drop a PDF or Markdown here, or use the upload button.",
      emptySubtitle: "Chunks will be indexed for vector and full-text search.",
      optionsAria: "Options for",
      inspectChunks: "Inspect chunks",
      filterByDoc: "Filter chat by this doc",
      removeFromFilter: "Remove from filter",
      deleteAction: "Delete",
      statusError: "error",
      statusProcessing: "processing",
      statusProcessed: "processed",
      pagesShort: "p.",
      chunksLabel: "chunks",
      sizeTooltip: "File size",
      filteredLabel: "Filtered in queries",
      processingError: "Processing error",
      retry: "Retry",
      confirmDeleteTitle: "Delete document",
      confirmDeleteDesc:
        'Are you sure you want to delete "{filename}" and all its indexed chunks? This action cannot be undone.',
      cancel: "Cancel",
      uploadedToast: 'Document "{filename}" indexed.',
      deletedToast: "Document deleted.",
    },
    chat: {
      title: "Grounded RAG Stream",
      subtitle: "SSE streaming answers with verifiable [n] citations",
      optionsButton: "Options",
      chunksUnit: "chunks",
      docUnit: "doc",
      listBadge: "Full list",
      topKLabel: "Chunks (top_k):",
      listModeLabel: "Full list mode",
      listModeTooltip:
        "Sends list_mode=true and top_k=20 for exhaustive listing questions",
      filterDocLabel: "Filter by document:",
      allDocs: "All",
      logAria: "Conversation history",
      emptyTitle: "Ask a question about the workspace documents",
      emptySubtitle:
        "Every claim includes inline [n] citations linked to its exact page and passage.",
      suggestions: [
        "Summarize the key points across the indexed documents.",
        "What requirements, timelines, or metrics are mentioned?",
        "List all relevant entities, dates, or sections found.",
        "What risks or limitations are highlighted in the sources?",
      ],
      newMessageBtn: "↓ New message",
      composerAria: "Ask a question about your documents",
      composerPlaceholder:
        "Ask about your documents...",
      composerDisabledPlaceholder: "Create or select a workspace first...",
      stop: "Stop",
      send: "Send",
      clearChat: "Clear",
      exportMarkdown: "Export MD",
      clearedToast: "Conversation cleared.",
      exportedToast: "Conversation exported to Markdown.",
      stageSearching: "Searching",
      stageReranking: "Reranking",
      stageGenerating: "Generating",
      abortedNotice: "Generation stopped by user.",
      basedOnPrefix: "Based on",
      basedOnMiddle: "of",
      basedOnSuffix: "chunks",
      viewMoreResults: "View more results",
      copy: "Copy",
      copied: "Copied ✓",
      regenerate: "Regenerate",
      helpful: "Helpful",
      notHelpful: "Not helpful",
      completedAnnouncement: "Answer completed with {count} citations.",
      stoppedAnnouncement: "Generation stopped.",
      errorAnnouncement: "Query error: {detail}",
    },
    sources: {
      title: "Interactive Source Viewer",
      subtitleCitations: "Verify passages, pages, and ranking scores",
      subtitleChunks: "Chunks:",
      backToCitations: "Back to citations",
      loadingChunks: "Loading document chunks...",
      noChunks: "No chunks found.",
      emptyPrompt: "Select a [n] citation to verify the source",
      prevSource: "Previous source",
      nextSource: "Next source",
      pageLabel: "Page",
      pageUnknown: "Page n/a",
      sectionLabel: "Section:",
      copyPassage: "Copy passage",
      copied: "Copied ✓",
      scoreVector: "Vector",
      scoreVectorTooltip: "Semantic cosine similarity (pgvector, 0–1).",
      scoreBm25: "BM25 / FTS",
      scoreBm25Tooltip:
        "Lexical exact-term relevance (PostgreSQL FTS / BM25).",
      scoreHybrid: "Hybrid",
      scoreHybridTooltip:
        "Reciprocal Rank Fusion hybrid score (combines vector + lexical rank).",
      closeDrawer: "Close viewer",
      drawerAria: "Cited source viewer",
    },
    citations: {
      unavailableLabel: "Source {index} unavailable",
      unavailableTooltip:
        "Source [{index}] does not exist in retrieved chunks",
      viewSourceLabel: "View source {index}{page}",
      pageFragment: ", page {page}",
      previewPage: "Page {page}",
    },
    footer: {
      tagline: "CiteVault · Hybrid RAG Workspace",
      defaultApi: "CiteVault API v0.1.0",
    },
  },
} as const;

export type Dictionary = (typeof TRANSLATIONS)[Locale];

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Dictionary;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("es");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (saved === "es" || saved === "en") {
        setLocaleState(saved);
      }
    } catch {
      // Ignore storage errors.
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  }, []);

  return (
    <I18nContext.Provider
      value={{ locale, setLocale, t: TRANSLATIONS[locale] }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within I18nProvider");
  }
  return ctx;
}
