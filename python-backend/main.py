"""
ResearchMind AI - Backend Core Service
FastAPI entrypoint providing academic discovery, PDF structural parsing,
citation verification, multi-domain AI research endpoints, and Phase 2
multi-source scholarly discovery engine.
"""

import os
from pathlib import Path
from dotenv import load_dotenv
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Load backend .env first, then workspace root .env (without overriding real shell env vars)
_backend_dir = Path(__file__).resolve().parent
load_dotenv(_backend_dir / ".env", override=False)
load_dotenv(_backend_dir.parent / ".env", override=False)

from routers import discovery, verify, pdf, research
from services.security import (
    RateLimitMiddleware,
    SecurityHeadersMiddleware,
    get_allowed_origins,
    verify_api_access,
)

app = FastAPI(
    title="ResearchMind AI Core Engine",
    description="Scalable microservice for academic paper parsing, verification, and grounded discovery across 7 disciplines.",
    version="2.0.0"
)

# Security headers & rate limiting
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RateLimitMiddleware)

# Enable CORS for explicitly trusted frontend origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-API-Key"],
)

# Mount Phase 1 & Phase 2 routers with centralized auth dependency
_auth_deps = [Depends(verify_api_access)]
app.include_router(discovery.router, dependencies=_auth_deps)
app.include_router(verify.router, dependencies=_auth_deps)
app.include_router(pdf.router, dependencies=_auth_deps)
app.include_router(research.router, dependencies=_auth_deps)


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
    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    reload_enabled = os.getenv("UVICORN_RELOAD", "false").strip().lower() in ("1", "true", "yes")
    uvicorn.run("main:app", host=host, port=port, reload=reload_enabled)
