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
1st
cd .\python-backend
python -m uvicorn main:app --reload --port 8000
2nd
.\.venv\Scripts\Activate.ps1
cd python-backend
python -m uvicorn main:app --reload --port 8000

frontend
cd frontend
npm run dev  

## Architecture Overview

```
researchmind-ai/
├── frontend/               # Next.js 14 App Router, TypeScript, Tailwind CSS
│   ├── src/app/            # App Router pages (/dashboard, /chat, /discover, /projects, /library, /upload, /settings)
│   ├── src/components/     # Academic UI components (Citation pills, Domain badges, Disclaimer banners)
│   └── src/lib/            # API client, Supabase browser client, domain definitions, citation formatters
├── python-backend/         # FastAPI core engine
│   ├── routers/            # Discovery (OpenAlex, arXiv), DOI verification, and PDF parsing
│   ├── services/           # Supabase repository, PyMuPDF parser, Gemini research grounding
│   └── main.py             # FastAPI entrypoint
├── supabase/               # PostgreSQL schema & pgvector migrations
│   └── migrations/         # Ordered schema and compatibility migrations
└── .env.example            # Environment configuration template
```

### Supabase migration order

Apply migrations in filename order:

1. `0001_initial_schema.sql` — core tables, RLS policies, pgvector, and the chunk-match RPC.
2. `0002_complete_platform.sql` — profile, paper, session, and private storage extensions.
3. `0003_migrate_legacy_profile_preferences.sql` — migrates any legacy profile preference flags into `profiles.preferences` and removes those obsolete columns.

The sequence is intentionally unique; do not apply the former colliding `0002_multi_user_profiles_and_persistence.sql`.

Uploaded PDFs are parsed with PyMuPDF and stored in private Supabase Storage. Up to five pages with little extractable text are rendered and sent to Gemini 2.5 Flash for OCR. Extracted chunks are embedded in batches with `gemini-embedding-001` at 768 dimensions to match `paper_chunks.embedding`; document chat combines pgvector matches from `match_paper_chunks` with keyword, section, and page matching. If embeddings or vector search are unavailable, upload and chat continue with keyword retrieval.

When a project with uploaded PDFs is active, chat can retrieve and rank chunks across all its documents, citing each source by paper title and page. Paper metadata can be copied in BibTeX, RIS, APA, or IEEE format, and exported as `.bib` or `.ris` files.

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

### 4. Run with Docker Compose
Copy `.env.example` to `.env`, configure the Supabase and Gemini values, then start both services from the repository root:
```powershell
docker compose up --build
```
The frontend is available at [http://localhost:3000](http://localhost:3000), and the API at [http://localhost:8000](http://localhost:8000). The compose file passes configuration from `.env`; keep the populated file out of version control.
