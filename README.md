# CiteVault

> **Verifiable AI Document Intelligence, Hybrid RAG & MCP Workspace** — Upload technical documents, ask complex questions, and receive streamed answers grounded in exact page-level citations with multi-LLM failover and Redis caching.

![Status](https://img.shields.io/badge/status-active-16a34a)
![Backend](https://img.shields.io/badge/FastAPI-Python%203.12-009688)
![Frontend](https://img.shields.io/badge/Next.js%2015-TypeScript-000000)
![Database](https://img.shields.io/badge/PostgreSQL-pgvector-336791)
![Cache](https://img.shields.io/badge/Redis-Cache%20%26%20Rate%20Limit-DC382D)
![MCP](https://img.shields.io/badge/MCP-Model%20Context%20Protocol-0f172a)
![CI](https://img.shields.io/badge/CI-GitHub%20Actions-2088FF)

---

## Overview

**CiteVault** is a full-stack AI engineering platform designed to solve the most common failure modes in naive RAG systems: unverified claims, weak keyword recall, provider rate limits/outages, uncached latency, and missing tenant isolation.

### Core Capabilities
- **Multi-Workspace Isolation:** Versioned PostgreSQL + `pgvector` schema managed via Alembic migrations (`0001_initial_pgvector_schema`, `0002_add_query_logs`) for isolated document intelligence.
- **Hybrid Retrieval (RRF):** Combines dense vector similarity with PostgreSQL Full-Text Search (`tsvector`) via **Reciprocal Rank Fusion (RRF)** to catch both semantic concepts and exact technical terms/IDs.
- **Multi-LLM Gateway & Automatic Failover (`fallback.py`):** Provider-agnostic adapters for **Google Gemini**, **OpenAI**, and **Anthropic Claude** with retry/exponential backoff and automatic failover before streaming begins.
- **Redis Caching & Rate Limiting (`redis_cache.py`):** Scoped query/search response caching with TTL, automatic workspace invalidation on document upload/delete, fixed-window IP rate limiting (`429 Too Many Requests`), and graceful fail-open behavior when Redis is unavailable.
- **MCP Server (`mcp_server.py`):** Official Model Context Protocol (`FastMCP`) server exposing `list_workspaces`, `hybrid_search_citations`, and `verify_claim_groundedness` to AI clients (Claude Desktop, Cursor, Antigravity).
- **Real-Time SSE Streaming & Inline Citations:** Streams responses with clickable `[1]` page-level inline citations connected to an interactive split-screen source inspector (`SourceDrawer` / `SourceViewer`).
- **Automated Evaluation Suite (`evals.py` & `benchmarks/run_eval.py`):** Built-in `Recall@K`, citation coverage, lexical groundedness, honest-refusal guardrails, and optional **LLM-as-a-Judge** scoring (`judge_groundedness_with_llm`).

---

## Evaluation Benchmark Results (Reproducible · 50 Queries)

Run locally in `<0.5s` with zero external API keys via `python -m benchmarks.run_offline_benchmark`:

| Retrieval Pipeline | Recall@3 | Hybrid RRF Lift |
| :--- | :---: | :---: |
| Dense Semantic Baseline | 61.1% | — |
| Lexical BM25 / FTS Baseline | 75.6% | — |
| **CiteVault Hybrid RRF (`rrf_k=60`)** | **91.1%** | **+30.0 pts vs. Dense / +15.5 pts vs. FTS** |

- **Mean Groundedness Score:** **`92.1%`** (`94.0%` sentence-level inline citation coverage)
- **Out-of-Scope Honest Refusal Accuracy:** **`100.0%`** (`NO_CONTEXT_MESSAGE` guardrail)
- **Automated Test Suite:** **`31 passed`** (`pytest` + `ruff` + `tsc` + `eslint` in GitHub Actions CI)

---

## Architecture

```mermaid
flowchart LR
    User["User (Next.js 15 + TypeScript)"] -->|HTTPS / SSE| API["FastAPI Backend (Python 3.12)"]
    MCPClient["MCP Client (Claude / Cursor)"] -->|stdio MCP| MCP["CiteVault FastMCP Server"]
    MCP --> API
    API -->|Cache & Rate Limit| Redis["Redis 7 (TTL + Invalidation)"]
    API -->|Workspaces, RRF & Telemetry| DB["PostgreSQL 16 + pgvector"]
    API -->|Fallback Gateway| LLM["Gemini / OpenAI / Anthropic"]
    API -->|PDF / MD Ingestion| Chunker["Chunker + Page Metadata"]
    Chunker -->|Vectors & tsvector| DB
    API -->|Automated Harness| Evals["Recall@K + LLM-as-a-Judge Evals"]
```

---

## MCP Server Integration

Add CiteVault directly to Claude Desktop, Cursor, or any MCP-compatible host:

```json
{
  "mcpServers": {
    "citevault": {
      "command": "python",
      "args": ["-m", "app.mcp_server"],
      "cwd": "backend",
      "env": {
        "DATABASE_URL": "postgresql+psycopg://citevault:citevault_dev_password@localhost:5432/citevault",
        "LLM_PROVIDER": "gemini",
        "LLM_API_KEY": "<your-key>"
      }
    }
  }
}
```

---

## Local Quickstart

```powershell
# 1. Start PostgreSQL + pgvector and Redis
docker compose up -d --wait

# 2. Backend
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt -r requirements-dev.txt
copy .env.example .env
alembic upgrade head
uvicorn app.main:app --reload

# 3. Frontend (new terminal)
cd frontend
npm install
copy .env.example .env.local
npm run dev
```

## Evaluation Benchmark & Quality Gates

```bash
# Run golden RAG evaluation benchmark
cd backend
python -m benchmarks.run_eval --workspace-id <WORKSPACE_UUID> --k 5 --llm-judge

# Backend lint & tests
ruff check . && pytest

# Frontend lint & typecheck
cd frontend && npm run lint && npx tsc --noEmit
```

## AWS Deployment (S3 + ECR + App Runner) & Demo Workspace

- **Object Storage:** Set `AWS_S3_BUCKET`, `AWS_REGION`, and `AWS_S3_PREFIX` to store raw PDF/Markdown files in S3 and serve time-limited presigned URLs via `GET /api/v1/workspaces/{workspace_id}/documents/{document_id}/download-url`.
- **Container & CI/CD:** Uses `backend/Dockerfile` (non-root Python 3.12) and `.github/workflows/deploy-aws.yml` (OIDC auth → Amazon ECR → AWS App Runner).
- **Seed Guest Demo:** Run `python -m scripts.seed_demo` to create the `demo-workspace` and ingest `citevault-architecture.md` idempotently.

