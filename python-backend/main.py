"""
ResearchMind AI - Backend Core Service
FastAPI entrypoint providing academic discovery, PDF structural parsing,
citation verification, multi-domain AI research endpoints, and Phase 2
multi-source scholarly discovery engine.
"""

import logging
import os
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# Load backend .env first, then workspace root .env (without overriding real shell env vars)
_backend_dir = Path(__file__).resolve().parent
load_dotenv(_backend_dir / ".env", override=False)
load_dotenv(_backend_dir.parent / ".env", override=False)

from routers import discovery, verify, pdf, research, workspace_data
from services.security import log_sanitized_error, parse_cors_origins

logger = logging.getLogger("researchmind.api")

app = FastAPI(
    title="ResearchMind AI Core Engine",
    description="Scalable microservice for academic paper parsing, verification, and grounded discovery across 7 disciplines.",
    version="2.0.0"
)

# Hardened CORS configuration: explicit trusted origins only (never wildcard with credentials)
allowed_origins = parse_cors_origins(os.getenv("CORS_ORIGINS"))
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "Authorization", "X-Requested-With"],
    expose_headers=["Retry-After", "X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset"],
)


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Catch-all handler preventing raw tracebacks, internal paths, or secrets from leaking."""
    log_sanitized_error(
        logger,
        f"Unhandled server error on {request.method} {request.url.path}",
        exc,
        level=logging.ERROR,
    )
    return JSONResponse(
        status_code=500,
        content={"detail": "An internal server error occurred. Please try again later."},
    )

# Mount Phase 1 routers (preserved)
app.include_router(discovery.router)
app.include_router(verify.router)
app.include_router(pdf.router)

# Mount Phase 2 Multi-Source Research Router
app.include_router(research.router)

# Mount Authenticated User Data & Persistence Router
app.include_router(workspace_data.router)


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
