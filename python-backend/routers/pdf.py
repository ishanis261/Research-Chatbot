import logging
import os
from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Path, Body
from typing import Dict, Any, List, Optional
from services.pdf_parser import AcademicPDFParser
from services.doc_store import document_store
from services.security import sanitize_filename, validate_doc_id

logger = logging.getLogger("researchmind.pdf")

router = APIRouter(prefix="/pdf", tags=["PDF Analysis & Document Store"])
parser = AcademicPDFParser()

ALLOWED_PDF_CONTENT_TYPES = {
    "",
    "application/pdf",
    "application/x-pdf",
    "application/octet-stream",
}


def _get_max_upload_bytes() -> int:
    try:
        mb = max(1, int(os.getenv("MAX_PDF_UPLOAD_MB", "20")))
    except ValueError:
        mb = 20
    return mb * 1024 * 1024


async def _read_bounded_upload(file: UploadFile, max_bytes: int) -> bytes:
    chunks: List[bytes] = []
    total = 0
    chunk_size = 1024 * 1024
    while True:
        chunk = await file.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"PDF exceeds maximum allowed size of {max_bytes // (1024 * 1024)} MB.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/parse")
async def parse_academic_pdf(
    file: UploadFile = File(...),
    workspace_id: Optional[str] = Form(None),
    domain: Optional[str] = Form(None)
) -> Dict[str, Any]:
    """
    Parses an uploaded academic PDF into sections, metadata,
    traceable chunks with page numbers, executive summaries,
    key methodologies, findings, and suggested questions.
    Persists the indexed document to the local document store.
    """
    safe_name = sanitize_filename(file.filename)
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")

    content_type = (file.content_type or "").split(";")[0].strip().lower()
    if content_type not in ALLOWED_PDF_CONTENT_TYPES:
        raise HTTPException(status_code=400, detail="Unsupported file content type; expected PDF.")

    max_bytes = _get_max_upload_bytes()
    content = await _read_bounded_upload(file, max_bytes)
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    if not content.lstrip()[:5].startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="Invalid PDF file signature.")

    try:
        parsed_result = parser.parse_pdf_bytes(content)
        parsed_result["filename"] = safe_name
        parsed_result["size_bytes"] = len(content)
        parsed_result["domain"] = domain or "medical_healthcare"
        parsed_result["workspace_id"] = workspace_id or "ws-med-01"
        parsed_result["is_private"] = True

        # Save to persistent document catalog
        saved_doc = document_store.save(parsed_result)
        return saved_doc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception:
        logger.exception("Failed to parse uploaded PDF '%s'", safe_name)
        raise HTTPException(status_code=500, detail="Failed to parse PDF document.")


@router.get("/documents")
async def list_documents(workspace_id: Optional[str] = None) -> List[Dict[str, Any]]:
    """Lists all parsed and indexed documents in the repository."""
    return document_store.get_all(workspace_id=workspace_id)


@router.get("/documents/{doc_id}")
async def get_document(doc_id: str = Path(..., description="Document identifier")) -> Dict[str, Any]:
    """Retrieves full metadata, summary details, and chunks for a document."""
    clean_id = validate_doc_id(doc_id)
    doc = document_store.get_by_id(clean_id)
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{clean_id}' not found.")
    return doc


@router.post("/documents/{doc_id}/ask")
async def ask_document_question(
    doc_id: str = Path(..., description="Document identifier"),
    payload: Dict[str, str] = Body(...)
) -> Dict[str, Any]:
    """
    Answers user questions by looking directly at the PDF content,
    grounding the answer in specific page numbers and traceable chunks.
    """
    clean_id = validate_doc_id(doc_id)
    question = payload.get("question", "").strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    result = document_store.answer_question(clean_id, question)
    return result


@router.delete("/documents/{doc_id}")
async def delete_document(doc_id: str = Path(...)) -> Dict[str, Any]:
    """Deletes an indexed document from the store."""
    clean_id = validate_doc_id(doc_id)
    success = document_store.delete(clean_id)
    if not success:
        raise HTTPException(status_code=404, detail="Document not found.")
    return {"status": "deleted", "id": clean_id}
