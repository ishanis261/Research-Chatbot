from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Path, Body
from typing import Dict, Any, List, Optional
from services.pdf_parser import AcademicPDFParser
from services.doc_store import document_store

router = APIRouter(prefix="/pdf", tags=["PDF Analysis & Document Store"])
parser = AcademicPDFParser()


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
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")

    content = await file.read()
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    try:
        parsed_result = parser.parse_pdf_bytes(content)
        parsed_result["filename"] = file.filename
        parsed_result["size_bytes"] = len(content)
        parsed_result["domain"] = domain or "medical_healthcare"
        parsed_result["workspace_id"] = workspace_id or "ws-med-01"
        parsed_result["is_private"] = True

        # Save to persistent document catalog
        saved_doc = document_store.save(parsed_result)
        return saved_doc
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to parse PDF: {str(e)}")


@router.get("/documents")
async def list_documents(workspace_id: Optional[str] = None) -> List[Dict[str, Any]]:
    """Lists all parsed and indexed documents in the repository."""
    return document_store.get_all(workspace_id=workspace_id)


@router.get("/documents/{doc_id}")
async def get_document(doc_id: str = Path(..., description="Document identifier")) -> Dict[str, Any]:
    """Retrieves full metadata, summary details, and chunks for a document."""
    doc = document_store.get_by_id(doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{doc_id}' not found.")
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
    question = payload.get("question", "").strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    result = document_store.answer_question(doc_id, question)
    return result


@router.delete("/documents/{doc_id}")
async def delete_document(doc_id: str = Path(...)) -> Dict[str, Any]:
    """Deletes an indexed document from the store."""
    success = document_store.delete(doc_id)
    if not success:
        raise HTTPException(status_code=404, detail="Document not found.")
    return {"status": "deleted", "id": doc_id}
