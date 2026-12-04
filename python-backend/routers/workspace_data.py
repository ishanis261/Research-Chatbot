"""
Authenticated User Data Routers for ResearchMind AI:
- Profile management & avatar upload (/api/profile)
- Research workspaces CRUD (/api/projects)
- Saved library papers & reading status (/api/library)
- Persistent chat sessions & history (/api/chat/sessions)
"""

import asyncio
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, File, HTTPException, Path, UploadFile
from pydantic import BaseModel, Field

from services.auth import AuthenticatedUser, get_current_user
from services.rate_limiter import rate_limit_dependency
from services.supabase_store import supabase_store

router = APIRouter(prefix="/api", tags=["User Data & Persistence"])

MAX_AVATAR_BYTES = 2 * 1024 * 1024
ALLOWED_IMAGE_TYPES = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/webp": "webp",
}


class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(None, max_length=120)
    username: Optional[str] = Field(None, max_length=40)
    avatar_url: Optional[str] = Field(None, max_length=500)
    institution: Optional[str] = Field(None, max_length=160)
    primary_domain: Optional[str] = None
    academic_role: Optional[str] = Field(None, max_length=80)
    research_interests: Optional[List[str]] = None
    biography: Optional[str] = Field(None, max_length=2000)
    preferences: Optional[Dict[str, bool]] = None


class ProjectCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=160)
    description: Optional[str] = Field("", max_length=1000)
    domain: str = "computer_science_ai"
    is_private: bool = True


class ProjectUpdateRequest(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=160)
    description: Optional[str] = Field(None, max_length=1000)
    domain: Optional[str] = None
    is_private: Optional[bool] = None


class SavePaperRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=500)
    authors: List[Dict[str, Any]] = Field(default_factory=list)
    publication_year: Optional[int] = None
    journal_or_conference: Optional[str] = None
    journal: Optional[str] = None
    doi: Optional[str] = None
    arxiv_id: Optional[str] = None
    pubmed_id: Optional[str] = None
    openalex_id: Optional[str] = None
    abstract: Optional[str] = None
    citation_count: Optional[int] = None
    is_open_access: bool = False
    open_access_pdf: Optional[str] = None
    domain: Optional[str] = None
    tags: List[str] = Field(default_factory=list)
    reading_status: str = "to_read"
    notes: Optional[str] = None
    source: Optional[str] = None
    is_peer_reviewed: Optional[bool] = None
    verification_status: Optional[str] = None
    url: Optional[str] = None
    workspace_id: Optional[str] = None


class UpdateLibraryPaperRequest(BaseModel):
    reading_status: Optional[str] = None
    notes: Optional[str] = None
    is_saved: Optional[bool] = None


class CreateChatSessionRequest(BaseModel):
    title: Optional[str] = "New Research Session"
    domain: str = "computer_science_ai"
    document_id: Optional[str] = None
    workspace_id: Optional[str] = None


class UpdateChatSessionRequest(BaseModel):
    title: Optional[str] = None
    domain: Optional[str] = None
    document_id: Optional[str] = None
    workspace_id: Optional[str] = None


def _is_valid_image_magic(data: bytes, ext: str) -> bool:
    if ext == "png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == "jpg":
        return data.startswith(b"\xff\xd8\xff")
    if ext == "webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return False


# -----------------------------------------------------------------------------
# Profile Endpoints
# -----------------------------------------------------------------------------
@router.get("/profile")
async def get_my_profile(
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    return await asyncio.to_thread(supabase_store.get_profile, user)


@router.put("/profile")
async def update_my_profile(
    payload: ProfileUpdateRequest = Body(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    return await asyncio.to_thread(
        supabase_store.update_profile, user, payload.model_dump(exclude_unset=True)
    )


@router.post("/profile/avatar")
async def upload_my_avatar(
    file: UploadFile = File(...),
    user: AuthenticatedUser = Depends(get_current_user),
    _: None = Depends(rate_limit_dependency("pdf_upload")),
) -> Dict[str, Any]:
    declared_type = (file.content_type or "").split(";")[0].strip().lower()
    ext = ALLOWED_IMAGE_TYPES.get(declared_type)
    if not ext:
        raise HTTPException(
            status_code=400,
            detail="Only PNG, JPEG, or WebP images are supported for profile pictures.",
        )

    try:
        chunks = []
        total = 0
        while True:
            chunk = await file.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_AVATAR_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail="Profile picture exceeds the maximum size of 2 MB.",
                )
            chunks.append(chunk)
    finally:
        await file.close()

    data = b"".join(chunks)
    if not data or not _is_valid_image_magic(data, ext):
        raise HTTPException(
            status_code=400,
            detail="Uploaded file is not a valid PNG, JPEG, or WebP image.",
        )

    return await asyncio.to_thread(
        supabase_store.upload_avatar, user, data, declared_type, ext
    )


# -----------------------------------------------------------------------------
# Workspaces / Projects Endpoints
# -----------------------------------------------------------------------------
@router.get("/projects")
async def list_my_projects(
    user: AuthenticatedUser = Depends(get_current_user),
) -> List[Dict[str, Any]]:
    return await asyncio.to_thread(supabase_store.list_workspaces, user)


@router.post("/projects")
async def create_my_project(
    payload: ProjectCreateRequest = Body(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    return await asyncio.to_thread(supabase_store.create_workspace, user, payload.model_dump())


@router.patch("/projects/{workspace_id}")
async def update_my_project(
    workspace_id: str = Path(...),
    payload: ProjectUpdateRequest = Body(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    return await asyncio.to_thread(
        supabase_store.update_workspace,
        user,
        workspace_id,
        payload.model_dump(exclude_unset=True),
    )


@router.delete("/projects/{workspace_id}")
async def delete_my_project(
    workspace_id: str = Path(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    await asyncio.to_thread(supabase_store.delete_workspace, user, workspace_id)
    return {"status": "deleted", "id": workspace_id}


# -----------------------------------------------------------------------------
# Saved Library Papers Endpoints
# -----------------------------------------------------------------------------
@router.get("/library")
async def list_my_library(
    user: AuthenticatedUser = Depends(get_current_user),
) -> List[Dict[str, Any]]:
    return await asyncio.to_thread(supabase_store.list_saved_papers, user)


@router.post("/library")
async def save_to_my_library(
    payload: SavePaperRequest = Body(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    return await asyncio.to_thread(supabase_store.save_paper, user, payload.model_dump())


@router.patch("/library/{paper_id}")
async def update_my_library_paper(
    paper_id: str = Path(...),
    payload: UpdateLibraryPaperRequest = Body(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    return await asyncio.to_thread(
        supabase_store.update_saved_paper,
        user,
        paper_id,
        payload.model_dump(exclude_unset=True),
    )


@router.delete("/library/{paper_id}")
async def remove_from_my_library(
    paper_id: str = Path(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    await asyncio.to_thread(supabase_store.remove_saved_paper, user, paper_id)
    return {"status": "deleted", "id": paper_id}


# -----------------------------------------------------------------------------
# Chat Sessions Endpoints
# -----------------------------------------------------------------------------
@router.get("/chat/sessions")
async def list_my_chat_sessions(
    user: AuthenticatedUser = Depends(get_current_user),
) -> List[Dict[str, Any]]:
    return await asyncio.to_thread(supabase_store.list_chat_sessions, user)


@router.post("/chat/sessions")
async def create_my_chat_session(
    payload: CreateChatSessionRequest = Body(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    return await asyncio.to_thread(supabase_store.create_chat_session, user, payload.model_dump())


@router.patch("/chat/sessions/{session_id}")
async def update_my_chat_session(
    session_id: str = Path(...),
    payload: UpdateChatSessionRequest = Body(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    return await asyncio.to_thread(
        supabase_store.update_chat_session,
        user,
        session_id,
        payload.model_dump(exclude_unset=True),
    )


@router.delete("/chat/sessions/{session_id}/messages")
async def clear_my_chat_session(
    session_id: str = Path(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    await asyncio.to_thread(supabase_store.clear_chat_session_messages, user, session_id)
    return {"status": "cleared", "id": session_id}


@router.delete("/chat/sessions/{session_id}")
async def delete_my_chat_session(
    session_id: str = Path(...),
    user: AuthenticatedUser = Depends(get_current_user),
) -> Dict[str, Any]:
    await asyncio.to_thread(supabase_store.delete_chat_session, user, session_id)
    return {"status": "deleted", "id": session_id}
