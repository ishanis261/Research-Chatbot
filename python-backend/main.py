"""
ResearchMind AI - Backend Core Service
FastAPI entrypoint providing academic discovery, PDF structural parsing,
citation verification, multi-domain AI research endpoints, and Phase 2
multi-source scholarly discovery engine.
"""

from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Load backend .env first, then workspace root .env (without overriding real shell env vars)
_backend_dir = Path(__file__).resolve().parent
load_dotenv(_backend_dir / ".env", override=False)
load_dotenv(_backend_dir.parent / ".env", override=False)

from routers import discovery, verify, pdf, research

app = FastAPI(
    title="ResearchMind AI Core Engine",
    description="Scalable microservice for academic paper parsing, verification, and grounded discovery across 7 disciplines.",
    version="2.0.0"
)

# Enable CORS for Next.js client
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount Phase 1 routers (preserved)
app.include_router(discovery.router)
app.include_router(verify.router)
app.include_router(pdf.router)

# Mount Phase 2 Multi-Source Research Router
app.include_router(research.router)


@app.get("/")
async def root():
    return {
        "service": "ResearchMind AI Core Engine",
        "phase": "Phase 2 - Multi-Source Scholarly Discovery",
        "status": "healthy",
        "version": "2.0.0",
        "supported_sources": ["OpenAlex", "Semantic Scholar", "PubMed", "arXiv", "Crossref"],
        "domains": [
            "engineering",
            "medical_healthcare",
            "biotechnology",
            "computer_science_ai",
            "agriculture",
            "science_environment",
            "social_sciences_humanities"
        ]
    }


@app.get("/health")
async def health_check():
    return {"status": "ok", "version": "2.0.0"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
