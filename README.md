# CiteVault

> **Verifiable AI Document Intelligence & Hybrid RAG Workspace** — Upload technical documents, ask complex questions, and receive streamed answers grounded in exact page-level citations.

![Status](https://img.shields.io/badge/status-active-16a34a)
![Backend](https://img.shields.io/badge/FastAPI-Python%203.12-009688)
![Frontend](https://img.shields.io/badge/Next.js%2015-TypeScript-000000)
![Database](https://img.shields.io/badge/PostgreSQL-pgvector-336791)
![CI](https://img.shields.io/badge/CI-GitHub%20Actions-2088FF)

---

## Overview

**CiteVault** is a full-stack AI engineering platform designed to solve the most common failure modes in naive RAG systems: unverified claims, weak keyword recall, hallucinated answers, and missing tenant isolation.

### Core Capabilities
- **Multi-Workspace Isolation:** Versioned PostgreSQL + `pgvector` schema managed via Alembic migrations (`0001_initial_pgvector_schema`, `0002_add_query_logs`) for isolated document intelligence.
- **Hybrid Retrieval (RRF):** Combines dense vector similarity with PostgreSQL Full-Text Search (`tsvector`) via **Reciprocal Rank Fusion (RRF)** to catch both semantic concepts and exact technical terms/IDs.
- **Real-Time SSE Streaming & Inline Citations:** Streams responses with clickable `[1]` page-level inline citations connected to an interactive split-screen source inspector (`SourceDrawer` / `SourceViewer`).
- **Automated Evaluation Suite (`evals.py`):** Built-in `Recall@K`, citation coverage, lexical groundedness, honest-refusal guardrails, and optional **LLM-as-a-Judge** scoring (`judge_groundedness_with_llm`).
- **Telemetry & Quality Gates:** Logs latency/token telemetry per query and enforces `ruff`, `pytest`, `eslint`, `tsc`, and Next.js build checks via GitHub Actions CI.

---

## Architecture

```mermaid
flowchart LR
    User["User (Next.js 15 + TypeScript)"] -->|HTTPS / SSE| API["FastAPI Backend (Python 3.12)"]
    API -->|Workspaces, RRF & Telemetry| DB["PostgreSQL + pgvector"]
    API -->|Provider-Agnostic Adapter| LLM["LLM Provider (Gemini / OpenAI-ready)"]
    API -->|PDF / MD Ingestion| Chunker["Chunker + Page Metadata"]
    Chunker -->|Vectors & tsvector| DB
    API -->|Automated Harness| Evals["Recall@K + LLM-as-a-Judge Evals"]
```

---

## Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend** | Next.js 15 (App Router), TypeScript, Tailwind CSS | Streaming chat UI, workspace selector, clickable citation viewer |
| **Backend** | Python 3.12, FastAPI, Pydantic v2, Async SQLAlchemy | Typed REST + SSE API, ingestion orchestration, telemetry |
| **Database** | PostgreSQL 16 + `pgvector`, Alembic | Isolated workspaces, vector embeddings, full-text search & query logs |
| **AI & Evals** | Provider-agnostic adapter, RRF, `evals.py` | Hybrid retrieval, inline grounding, `Recall@K` & LLM-as-a-Judge |
| **Quality & CI** | `pytest`, `ruff`, ESLint, `tsc`, GitHub Actions | Automated linting, type checking, and unit/integration tests |
| **Deployment** | Docker Compose, Render Blueprint, Vercel | Reproducible local stack and cloud-ready deployment |

---

## Local Quickstart

```powershell
# 1. Start PostgreSQL + pgvector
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

## Verification Checks

```bash
# Backend
cd backend && ruff check . && pytest

# Frontend
cd frontend && npm run lint && npx tsc --noEmit
```