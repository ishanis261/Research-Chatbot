"""
Authenticated & Hardened PDF Upload, Structural Parsing & Private Storage Router.
Enforces JWT auth, ownership verification, streaming size limits, PDF magic-byte
checks, page limits, parser timeouts, rate limits, and private Supabase Storage.
"""

import asyncio
import logging
import os
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, File, Form, HTTPException, Path, UploadFile

from services.auth import AuthenticatedUser, get_current_user
from services.chat_researcher import ChatResearcherService, DocumentNotFoundError
from services.gemini_researcher import GeminiServiceError
from services.pdf_parser import AcademicPDFParser, PDFSecurityError
from services.rate_limiter import rate_limit_dependency
from services.security import (
    is_valid_pdf_signature,
    log_sanitized_error,
    sanitize_upload_filename,
)
from services.supabase_store import ALLOWED_DOMAINS, supabase_store

logger = logging.getLogger("researchmind.pdf")

router = APIRouter(prefix="/pdf", tags=["PDF Analysis & Document Store"])
parser = AcademicPDFParser()
document_chat_researcher = ChatResearcherService()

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
    user: AuthenticatedUser = Depends(get_current_user),
    _: None = Depends(rate_limit_dependency("pdf_upload")),
) -> Dict[str, Any]:
    """
    Validates, parses, and stores an uploaded PDF into the authenticated user's
    private Supabase Storage folder and RLS-protected PostgreSQL tables.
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

    return await asyncio.to_thread(
        supabase_store.upload_and_index_pdf,
        user,
        safe_filename,
        content,
        parsed_result,
        clean_domain,
        workspace_id,
    )


@router.get("/documents")
async def list_documents(
    workspace_id: Optional[str] = None,
    user: AuthenticatedUser = Depends(get_current_user),
) -> List[Dict[str, Any]]:
    """Lists all parsed and indexed documents owned by the authenticated user."""
    return await asyncio.to_thread(supabase_store.list_user_documents, user, workspace_id)


@router.get("/documents/{doc_id}")
async def get_document(
    doc_id: str = Path(..., description="Document identifier"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    """Retrieves metadata and summary details for a user-owned document."""
    return await asyncio.to_thread(supabase_store.get_user_document, user, doc_id)


@router.get("/documents/{doc_id}/download-url")
async def get_document_download_url(
    doc_id: str = Path(..., description="Document identifier"),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    """Generates a short-lived signed URL for a user's private stored PDF."""
    return await asyncio.to_thread(supabase_store.get_document_signed_url, user, doc_id)


@router.post("/documents/{doc_id}/ask")
async def ask_document_question(
    doc_id: str = Path(..., description="Document identifier"),
    payload: Dict[str, str] = Body(...),
    user: AuthenticatedUser = Depends(get_current_user),
    _: None = Depends(rate_limit_dependency("pdf_ask")),
) -> Dict[str, Any]:
    """
    Answers user questions grounded in the authenticated user's uploaded PDF chunks.
    """
    question = (payload.get("question") or "").strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    try:
        response = await document_chat_researcher.handle_chat_message(
            message=question,
            document_id=doc_id,
            current_user=user,
        )
    except DocumentNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Selected document was not found.") from exc
    except GeminiServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return {
        "answer": response.reply,
        "citations": [citation.model_dump() for citation in response.citations],
        "followups": response.followups,
        "document_title": response.filters_detected.get("document_title"),
        "document_id": doc_id,
        "pages_referenced": response.filters_detected.get("pages_referenced", []),
    }


@router.delete("/documents/{doc_id}")
async def delete_document(
    doc_id: str = Path(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    """Deletes a user-owned document from private Storage and PostgreSQL."""
    await asyncio.to_thread(supabase_store.delete_user_document, user, doc_id)
    return {"status": "deleted", "id": doc_id}
