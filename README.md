# CiteVault

> **Verifiable AI Document Intelligence & Hybrid RAG Workspace** — Upload technical documents, ask complex questions, and receive streamed answers grounded in exact page-level citations.

![Status](https://img.shields.io/badge/status-in%20development-blue)
![Backend](https://img.shields.io/badge/FastAPI-Python%203.12-009688)
![Frontend](https://img.shields.io/badge/Next.js-TypeScript-000000)
![Database](https://img.shields.io/badge/PostgreSQL-pgvector-336791)

---

## Overview

**CiteVault** is a full-stack AI engineering project built to solve a common failure mode in naive RAG applications: unverified answers, weak keyword recall, and missing tenant isolation.

### Core Capabilities (Roadmap)
- [x] **Milestone 1:** Monorepo architecture, FastAPI health/config foundation, Next.js + TypeScript shell, CI pipeline.
- [x] **Milestone 2:** PostgreSQL + `pgvector` schema, Alembic migrations, workspace isolation, and PDF/Markdown ingestion pipeline.
- [x] **Milestone 3:** Hybrid Search (Vector similarity + PostgreSQL Full-Text Search via Reciprocal Rank Fusion) and SSE streaming with inline `[1]` citations.
- [x] **Milestone 4:** Interactive source viewer, RAG evaluation suite (`Recall@K` & groundedness), latency/token logging, and live deployment (Vercel + Render).

---

## Architecture

```mermaid
flowchart LR
    User["User (Next.js + TypeScript)"] -->|HTTPS / SSE| API["FastAPI Backend"]
    API -->|Auth & Queries| DB["PostgreSQL + pgvector"]
    API -->|Embeddings & Generation| LLM["LLM Provider (Gemini / OpenAI)"]
    API -->|Ingestion Pipeline| Chunker["PDF/MD Chunker + Metadata"]
    Chunker -->|Store Vectors & tsvector| DB
```

---

## Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend** | Next.js (App Router), TypeScript, Tailwind CSS | Responsive UI, streaming chat, interactive citation inspector |
| **Backend** | Python 3.12, FastAPI, Pydantic v2 | Typed REST + SSE API, ingestion orchestration, validation |
| **Database** | PostgreSQL + `pgvector` | Relational workspace data, vector embeddings, and full-text search |
| **AI Layer** | Provider-agnostic adapter (Gemini / OpenAI) | Embeddings, structured generation, and automated RAG evals |
| **Quality & CI** | `pytest`, `ruff`, ESLint, GitHub Actions | Automated linting, type checking, and unit/integration tests |
| **Deployment** | Vercel (Frontend), Render (Backend), Neon/Supabase (DB) | Production hosting with zero-secret git hygiene |

---

## Repository Structure

```text
citevault/
├── .github/workflows/ci.yml   # Automated lint, typecheck & test pipeline
├── backend/                   # FastAPI application & AI/RAG modules
│   ├── app/
│   │   ├── ai/                # LLM provider adapters, chunking, retrieval
│   │   ├── api/v1/            # Versioned HTTP & SSE routes
│   │   ├── core/              # Settings & security configuration
│   │   ├── db/                # SQLAlchemy models & Alembic migrations
│   │   └── services/          # Business logic layer
│   └── tests/                 # Pytest unit & integration suite
├── frontend/                  # Next.js + TypeScript client
└── docker-compose.yml         # Optional local PostgreSQL + pgvector
```

---

## Local Setup

### Prerequisites
- Python 3.12+
- Node.js 20+ (LTS)
- PostgreSQL 16+ with `pgvector` (via Docker Compose or cloud free tier such as Neon / Supabase)

### 1. Database (Docker + pgvector)
```powershell
docker compose up -d --wait
```

### 2. Backend
```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt -r requirements-dev.txt
copy .env.example .env
# Set LLM_PROVIDER=gemini and LLM_API_KEY=<your Google AI Studio key> in backend/.env
alembic upgrade head
uvicorn app.main:app --reload
```

Or on Windows, run the bootstrap script after starting Docker Desktop:
```powershell
.\scripts\bootstrap.ps1
```

### 3. Frontend
```bash
cd frontend
npm install
copy .env.example .env.local
npm run dev
```

### 4. Run Tests & Linters
```bash
# Backend
cd backend
ruff check .
pytest

# Frontend
cd frontend
npm run lint
npx tsc --noEmit
```

---

## Deployment (Neon/Supabase + Render + Vercel)

1. **PostgreSQL + `pgvector` (Neon or Supabase):** Enable the `vector` extension and copy the PostgreSQL connection URI.
2. **Backend (Render):** Use the root [render.yaml](render.yaml) Blueprint. Configure `DATABASE_URL`, `LLM_API_KEY` (Google AI Studio), and `CORS_ORIGINS` (your Vercel URL). Render automatically runs `alembic upgrade head` before starting `uvicorn`.
3. **Frontend (Vercel):** Import the repository with `frontend` as the Root Directory (configured via [frontend/vercel.json](frontend/vercel.json)) and set `NEXT_PUBLIC_API_URL=https://<your-render-service>.onrender.com/api/v1`.
