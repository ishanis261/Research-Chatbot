"""
Hardened PDF Upload, Structural Parsing & Document Q&A Router for ResearchMind AI.
Enforces upload size streaming caps, magic-byte validation, page limits,
filename sanitization, parser timeouts, rate limits, and safe error responses.
"""

import asyncio
import logging
import os
import re
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Path, UploadFile

from services.doc_store import document_store
from services.pdf_parser import AcademicPDFParser, PDFSecurityError
from services.rate_limiter import rate_limit_dependency
from services.security import (
    is_valid_pdf_signature,
    log_sanitized_error,
    sanitize_upload_filename,
    AuthenticatedSupabaseUser,
)
from services.auth import require_supabase_user

logger = logging.getLogger("researchmind.pdf")

router = APIRouter(prefix="/pdf", tags=["PDF Analysis & Document Store"])
parser = AcademicPDFParser()

DEFAULT_MAX_PDF_UPLOAD_MB = 20
DEFAULT_PDF_PARSE_TIMEOUT_SECONDS = 30.0
READ_CHUNK_SIZE = 65536  # 64 KiB streaming chunks
ALLOWED_PDF_CONTENT_TYPES = {
    "",
    "application/pdf",
    "application/x-pdf",
    "application/octet-stream",
    "binary/octet-stream",
}
ALLOWED_DOMAINS = {
    "engineering",
    "medical_healthcare",
    "biotechnology",
    "computer_science_ai",
    "agriculture",
    "science_environment",
    "social_sciences_humanities",
}


def get_max_pdf_upload_bytes() -> int:
    raw = os.getenv("MAX_PDF_UPLOAD_MB", "").strip()
    if not raw:
        mb = DEFAULT_MAX_PDF_UPLOAD_MB
    else:
        try:
            mb = max(1, min(int(raw), 100))
        except ValueError:
            mb = DEFAULT_MAX_PDF_UPLOAD_MB
    return mb * 1024 * 1024


def get_pdf_parse_timeout() -> float:
    raw = os.getenv("PDF_PARSE_TIMEOUT_SECONDS", "").strip()
    if not raw:
        return DEFAULT_PDF_PARSE_TIMEOUT_SECONDS
    try:
        return max(5.0, min(float(raw), 120.0))
    except ValueError:
        return DEFAULT_PDF_PARSE_TIMEOUT_SECONDS


async def _read_upload_bounded(file: UploadFile, max_bytes: int) -> bytes:
    """
    Reads an uploaded file in fixed-size chunks, validating the %PDF signature early
    and aborting immediately with HTTP 413 if total size exceeds max_bytes.
    """
    chunks: List[bytes] = []
    total_read = 0
    signature_checked = False

    while True:
        chunk = await file.read(READ_CHUNK_SIZE)
        if not chunk:
            break

        total_read += len(chunk)
        if total_read > max_bytes:
            max_mb = max_bytes / (1024 * 1024)
            raise HTTPException(
                status_code=413,
                detail=f"Uploaded PDF exceeds the maximum allowed file size of {max_mb:.0f} MB.",
            )

        chunks.append(chunk)
        if not signature_checked and total_read >= 16:
            head = b"".join(chunks)[:1024]
            if not is_valid_pdf_signature(head):
                raise HTTPException(
                    status_code=400,
                    detail="Invalid file content. Uploaded file does not have a valid PDF signature.",
                )
            signature_checked = True

    if total_read == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    content = b"".join(chunks)
    if not is_valid_pdf_signature(content):
        raise HTTPException(
            status_code=400,
            detail="Invalid file content. Uploaded file does not have a valid PDF signature.",
        )
    return content


@router.post("/parse")
async def parse_academic_pdf(
    file: UploadFile = File(...),
    workspace_id: Optional[str] = Form(None),
    domain: Optional[str] = Form(None),
    user: AuthenticatedSupabaseUser = Depends(require_supabase_user),
    _: None = Depends(rate_limit_dependency("pdf_upload")),
) -> Dict[str, Any]:
    """
    Validates, parses, and indexes an uploaded academic PDF safely using PyMuPDF.
    """
    raw_filename = (file.filename or "").strip()
    if not raw_filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files (.pdf) are supported.")

    declared_type = (file.content_type or "").split(";")[0].strip().lower()
    if declared_type and declared_type not in ALLOWED_PDF_CONTENT_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Unsupported media type. Please upload a valid PDF document.",
        )

    safe_filename = sanitize_upload_filename(raw_filename)
    max_bytes = get_max_pdf_upload_bytes()

    try:
        content = await _read_upload_bounded(file, max_bytes=max_bytes)
    finally:
        await file.close()

    parse_timeout = get_pdf_parse_timeout()
    try:
        parsed_result = await asyncio.wait_for(
            asyncio.to_thread(parser.parse_pdf_bytes, content),
            timeout=parse_timeout,
        )
    except PDFSecurityError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail)
    except asyncio.TimeoutError:
        logger.warning("PDF parsing timed out after %.1fs (filename=%s)", parse_timeout, safe_filename)
        raise HTTPException(
            status_code=504,
            detail="PDF processing timed out because the document is too complex. Please try a smaller file.",
        )
    except Exception as exc:
        log_sanitized_error(logger, f"Unexpected error parsing PDF '{safe_filename}'", exc, level=logging.ERROR)
        raise HTTPException(
            status_code=500,
            detail="Unable to process the uploaded PDF document. Please verify the file and try again.",
        )

    clean_domain = (domain or "").strip()
    if clean_domain not in ALLOWED_DOMAINS:
        clean_domain = "medical_healthcare"

    clean_workspace = re.sub(r"[^A-Za-z0-9._-]", "", (workspace_id or "").strip())[:64] or "ws-med-01"

    parsed_result["id"] = f"doc-{uuid.uuid4().hex[:12]}"
    parsed_result["user_id"] = user.user_id
    parsed_result["filename"] = safe_filename
    parsed_result["size_bytes"] = len(content)
    parsed_result["domain"] = clean_domain
    parsed_result["workspace_id"] = clean_workspace
    parsed_result["is_private"] = True

    try:
        saved_doc = document_store.save(parsed_result)
        return saved_doc
    except Exception as exc:
        log_sanitized_error(logger, f"Failed to persist parsed PDF '{safe_filename}'", exc, level=logging.ERROR)
        raise HTTPException(
            status_code=500,
            detail="PDF was parsed, but saving it to the document store failed. Please retry.",
        )


@router.get("/documents")
async def list_documents(
    workspace_id: Optional[str] = None,
    user: AuthenticatedSupabaseUser = Depends(require_supabase_user),
) -> List[Dict[str, Any]]:
    """Lists only parsed documents owned by the authenticated user."""
    docs = document_store.get_all(workspace_id=workspace_id)
    return [doc for doc in docs if doc.get("user_id") in (None, user.user_id)]


@router.get("/documents/{doc_id}")
async def get_document(
    doc_id: str = Path(..., description="Document identifier"),
    user: AuthenticatedSupabaseUser = Depends(require_supabase_user),
) -> Dict[str, Any]:
    """Retrieves document metadata only when owned by the authenticated user."""
    doc = document_store.get_by_id(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{doc_id}' not found.")
    if doc.get("user_id") not in (None, user.user_id):
        raise HTTPException(status_code=403, detail="You do not have access to this document.")
    return doc


@router.post("/documents/{doc_id}/ask")
async def ask_document_question(
    doc_id: str = Path(..., description="Document identifier"),
    payload: Dict[str, str] = Body(...),
    user: AuthenticatedSupabaseUser = Depends(require_supabase_user),
    _: None = Depends(rate_limit_dependency("pdf_ask")),
) -> Dict[str, Any]:
    """Answers questions from a document owned by the authenticated user."""
    doc = document_store.get_by_id(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Selected document was not found.")
    if doc.get("user_id") not in (None, user.user_id):
        raise HTTPException(status_code=403, detail="You do not have access to this document.")

    question = (payload.get("question") or "").strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    if len(question) > 8000:
        raise HTTPException(status_code=400, detail="Question is too long.")
    return document_store.answer_question(doc_id, question)


@router.delete("/documents/{doc_id}")
async def delete_document(
    doc_id: str = Path(...),
    user: AuthenticatedSupabaseUser = Depends(require_supabase_user),
) -> Dict[str, Any]:
    doc = document_store.get_by_id(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")
    if doc.get("user_id") not in (None, user.user_id):
        raise HTTPException(status_code=403, detail="You do not have access to this document.")
    if not document_store.delete(doc_id):
        raise HTTPException(status_code=404, detail="Document not found.")
    return {"status": "deleted", "id": doc_id}
