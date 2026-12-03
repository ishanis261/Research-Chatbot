# ResearchMind AI — Multi-Domain AI Research Platform

Enterprise-grade academic intelligence platform engineered for scholars and scientists across **7 disciplines**:
- Computer Science & AI
- Medical & Healthcare
- Biotechnology
- Engineering
- Agriculture
- Science & Environment
- Social Sciences & Humanities

command backend 
cd .\python-backend
python -m uvicorn main:app --reload --port 8000

frontend
cd .\frontend
npm run dev
---

## Architecture Overview

```
researchmind-ai/
├── frontend/               # Next.js 14 App Router, TypeScript, Tailwind CSS
│   ├── src/app/            # App Router pages (/dashboard, /chat, /discover, /projects, /library, /upload, /settings)
│   ├── src/components/     # Academic UI components (Citation pills, Domain badges, Disclaimer banners)
│   └── src/lib/            # Domain definitions, types, BibTeX utilities, mock datasets
├── python-backend/         # FastAPI core engine
│   ├── routers/            # Discovery (OpenAlex, arXiv), DOI verification, and PDF parsing
│   ├── services/           # PyMuPDF section parser, Gemini research grounding
│   └── main.py             # FastAPI entrypoint
├── supabase/               # PostgreSQL schema & pgvector migrations
│   └── migrations/         # 0001_initial_schema.sql (10 tables, RLS policies, HNSW index)
└── .env.example            # Environment configuration template
```

---

## Academic Integrity & Safety Rules Enforced

1. **No Fake Research Papers or Citations**: Real-time Crossref and OpenAlex verification of all DOIs.
2. **Traceable Sources**: In-situ citation pills display exact page numbers, section headers, and verbatim quotes.
3. **AI Suggestion Labeling**: All speculative hypotheses are tagged with `[SUGGESTION]` (`<SuggestionBadge />`).
4. **Clinical Non-Diagnostic Notice**: Contextual disclaimer banner injected across medical and biotech queries.
5. **Private by Default**: PostgreSQL Row-Level Security (RLS) ensures full multi-tenant data isolation.
6. **Zero Client-Side Secret Leakage**: API keys and service roles reside strictly on server handlers.

---

## Quickstart Instructions

### 1. Run Next.js Frontend
```powershell
cd frontend
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

To verify a production build:
```powershell
npm run build
npm run start
```

### 2. Configure Gemini API Environment
Copy `.env.example` to `python-backend/.env` (or project root `.env`) and set your Google Gemini API credentials:
```env
GEMINI_API_KEY=your-real-gemini-api-key
GEMINI_MODEL=gemini-3.5-flash
GEMINI_TIMEOUT_SECONDS=45
```
Never commit `.env` or expose `GEMINI_API_KEY` to `frontend/`.

### 3. Run Python FastAPI Backend
```powershell
cd python-backend
pip install -r requirements.txt
python -m uvicorn main:app --reload --port 8000
```
Interactive OpenAPI documentation will be accessible at [http://localhost:8000/docs](http://localhost:8000/docs).
