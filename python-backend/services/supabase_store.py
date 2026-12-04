"""
Supabase PostgreSQL & Private Storage Repository for ResearchMind AI.

Provides multi-user persistent CRUD with strict Row-Level Security enforcement
(using per-request user JWT clients) plus ownership verification for:
- Profiles & Avatars
- Workspaces / Research Projects
- Saved Library Papers
- Uploaded PDFs, Chunks & Private Supabase Storage
- Chat Sessions, Messages & Verified Citations
"""

import logging
import os
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional

from fastapi import HTTPException

from services.auth import AuthenticatedUser, create_user_scoped_client
from services.gemini_content import GoogleGenAIContentService
from services.security import log_sanitized_error, sanitize_upload_filename

logger = logging.getLogger("researchmind.supabase_store")

ALLOWED_DOMAINS = {
    "engineering",
    "medical_healthcare",
    "biotechnology",
    "computer_science_ai",
    "agriculture",
    "science_environment",
    "social_sciences_humanities",
}
ALLOWED_READING_STATUSES = {"to_read", "reading", "completed"}
USERNAME_RE = re.compile(r"^[a-zA-Z0-9_]{3,30}$")
UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    re.IGNORECASE,
)


def _is_uuid(value: Optional[str]) -> bool:
    return bool(value and UUID_RE.match(value.strip()))


def _pdf_bucket() -> str:
    return os.getenv("SUPABASE_PDF_BUCKET", "research-pdfs").strip() or "research-pdfs"


def _avatar_bucket() -> str:
    return os.getenv("SUPABASE_AVATAR_BUCKET", "profile-avatars").strip() or "profile-avatars"


def _sanitize_avatar_url(raw_url: Optional[str]) -> Optional[str]:
    if raw_url is None:
        return None
    cleaned = str(raw_url).strip()
    if not cleaned:
        return None
    if not cleaned.lower().startswith("https://"):
        raise HTTPException(
            status_code=400,
            detail="Avatar URL must use HTTPS.",
        )
    if len(cleaned) > 500:
        raise HTTPException(status_code=400, detail="Avatar URL is too long.")
    return cleaned


def _score_chunks(
    chunks: List[Dict[str, Any]],
    query: str,
    top_k: int = 5,
    max_total_chars: int = 6000,
    vector_similarity_scores: Optional[Dict[str, float]] = None,
) -> List[Dict[str, Any]]:
    """Ranks document chunks using keyword, section, bigram, and explicit page anchors."""
    q_lower = (query or "").lower()
    query_words = [w for w in re.findall(r"\w+", q_lower) if len(w) >= 2]
    stopwords = {
        "what", "is", "the", "are", "and", "in", "of", "to", "for", "a", "an",
        "this", "that", "how", "does", "do", "can", "you", "tell", "me", "about",
        "from", "with", "which", "on", "by", "as", "it", "be", "or", "was", "were",
        "please", "explain", "describe", "show", "find", "give", "papers", "paper",
        "studies", "study", "research", "published", "recent", "latest", "best",
        "reported", "discuss", "summarize", "summarise",
    }
    filtered_terms = list(dict.fromkeys(w for w in query_words if w not in stopwords))
    requested_pages = {int(p) for p in re.findall(r"\b(?:page|p\.?)\s*(\d+)\b", q_lower)}
    bigrams = [f"{filtered_terms[i]} {filtered_terms[i + 1]}" for i in range(len(filtered_terms) - 1)]

    scored = []
    for ch in chunks:
        content = ch.get("content", "") or ""
        content_lower = content.lower()
        section_lower = (ch.get("section_name") or "").lower()
        page_num = ch.get("page_number")

        score = 0.0
        matched = 0
        for term in filtered_terms:
            if re.search(rf"\b{re.escape(term)}s?\b", content_lower):
                matched += 1
                score += min(
                    len(re.findall(rf"\b{re.escape(term)}s?\b", content_lower)), 4
                ) * 2.0
            if re.search(rf"\b{re.escape(term)}s?\b", section_lower):
                score += 5.0
        if filtered_terms:
            score += (matched / len(filtered_terms)) * 6.0
        for bg in bigrams:
            if bg in content_lower:
                score += 4.0
        if requested_pages and page_num in requested_pages:
            score += 15.0
        chunk_id = str(ch.get("id") or "")
        similarity = (vector_similarity_scores or {}).get(chunk_id, 0.0)
        has_keyword_match = any(
            re.search(rf"\b{re.escape(term)}s?\b", content_lower)
            or re.search(rf"\b{re.escape(term)}s?\b", section_lower)
            for term in filtered_terms
        )
        page_match = bool(requested_pages and page_num in requested_pages)
        if not has_keyword_match and not page_match and similarity < 0.75:
            continue
        scored.append((score, ch.get("chunk_index", 0), ch))

    if vector_similarity_scores:
        max_keyword_score = max((score for score, _, _ in scored), default=0.0)
        hybrid_scored = []
        for keyword_score, chunk_index, chunk in scored:
            chunk_id = str(chunk.get("id") or "")
            similarity = vector_similarity_scores.get(chunk_id)
            if similarity is None:
                semantic_score = 0.0
            else:
                semantic_score = max(0.0, min(1.0, (similarity - 0.65) / 0.35))
            keyword_score_normalized = (
                keyword_score / max_keyword_score if max_keyword_score > 0 else 0.0
            )
            combined_score = (
                0.45 * keyword_score_normalized + 0.55 * semantic_score
            )
            hybrid_scored.append((combined_score, chunk_index, chunk))
        scored = hybrid_scored

    scored.sort(key=lambda x: (-x[0], x[1]))

    selected: List[Dict[str, Any]] = []
    seen = set()
    total_chars = 0
    for _, _, ch in scored:
        content = (ch.get("content") or "").strip()
        if not content:
            continue
        fp = re.sub(r"\s+", " ", content[:160].lower())
        if fp in seen:
            continue
        seen.add(fp)
        if selected and total_chars + len(content) > max_total_chars:
            continue
        selected.append(ch)
        total_chars += len(content)
        if len(selected) >= top_k:
            break
    return selected


class SupabaseRepository:
    """User-isolated persistence layer backed by Supabase PostgreSQL & Storage."""

    def __init__(
        self,
        client_factory: Optional[Callable[[AuthenticatedUser], Any]] = None,
        embedding_service: Optional[Any] = None,
    ):
        self._client_factory = client_factory
        self._embedding_service = embedding_service or GoogleGenAIContentService()

    def _client(self, user: AuthenticatedUser) -> Any:
        if self._client_factory is not None:
            return self._client_factory(user)
        return create_user_scoped_client(user.access_token)

    # -------------------------------------------------------------------------
    # 1. Profile Management
    # -------------------------------------------------------------------------
    def _normalize_profile_row(self, row: Dict[str, Any], user: AuthenticatedUser) -> Dict[str, Any]:
        prefs = row.get("preferences")
        if not isinstance(prefs, dict):
            prefs = {"privateByDefault": True, "enforceDoiChecks": True}
        interests = row.get("research_interests")
        if not isinstance(interests, list):
            interests = []
        return {
            "id": row.get("id", user.id),
            "full_name": row.get("full_name") or "",
            "username": row.get("username") or "",
            "email": user.email or "",
            "avatar_url": row.get("avatar_url"),
            "institution": row.get("institution") or "",
            "primary_domain": row.get("primary_domain") or "computer_science_ai",
            "academic_role": row.get("academic_role") or "Researcher",
            "role": row.get("academic_role") or "Researcher",
            "research_interests": [str(x) for x in interests if str(x).strip()],
            "biography": row.get("biography") or "",
            "preferences": {
                "privateByDefault": bool(prefs.get("privateByDefault", True)),
                "enforceDoiChecks": bool(prefs.get("enforceDoiChecks", True)),
            },
        }

    def get_profile(self, user: AuthenticatedUser) -> Dict[str, Any]:
        sb = self._client(user)
        try:
            res = sb.table("profiles").select("*").eq("id", user.id).limit(1).execute()
            rows = res.data or []
            if rows:
                return self._normalize_profile_row(rows[0], user)

            # Create profile row if missing (e.g. auth user existed prior to trigger)
            meta = user.user_metadata or {}
            seed = {
                "id": user.id,
                "full_name": str(meta.get("full_name") or "Researcher")[:120],
                "username": str(meta.get("username") or "").strip().lower() or None,
                "avatar_url": meta.get("avatar_url"),
                "institution": str(meta.get("institution") or "")[:160] or None,
                "primary_domain": (
                    meta.get("primary_domain")
                    if meta.get("primary_domain") in ALLOWED_DOMAINS
                    else "computer_science_ai"
                ),
            }
            ins = sb.table("profiles").upsert(seed, on_conflict="id").execute()
            created = (ins.data or [seed])[0]
            return self._normalize_profile_row(created, user)
        except HTTPException:
            raise
        except Exception as exc:
            log_sanitized_error(logger, "Failed to fetch user profile", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to load researcher profile.")

    def update_profile(self, user: AuthenticatedUser, payload: Dict[str, Any]) -> Dict[str, Any]:
        # Ensure base row exists first
        current = self.get_profile(user)
        update_data: Dict[str, Any] = {
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

        if "full_name" in payload and payload["full_name"] is not None:
            update_data["full_name"] = str(payload["full_name"]).strip()[:120]

        if "username" in payload:
            raw_un = str(payload.get("username") or "").strip().lower()
            if raw_un and not USERNAME_RE.match(raw_un):
                raise HTTPException(
                    status_code=400,
                    detail="Username must be 3–30 characters using letters, numbers, or underscores.",
                )
            update_data["username"] = raw_un or None

        if "avatar_url" in payload:
            update_data["avatar_url"] = _sanitize_avatar_url(payload.get("avatar_url"))

        if "institution" in payload:
            update_data["institution"] = str(payload.get("institution") or "").strip()[:160] or None

        if "primary_domain" in payload and payload["primary_domain"] is not None:
            dom = str(payload["primary_domain"]).strip()
            if dom not in ALLOWED_DOMAINS:
                raise HTTPException(status_code=400, detail="Invalid primary academic domain.")
            update_data["primary_domain"] = dom

        if "academic_role" in payload:
            update_data["academic_role"] = (
                str(payload.get("academic_role") or "").strip()[:80] or "Researcher"
            )

        if "research_interests" in payload and isinstance(payload["research_interests"], list):
            clean_interests = []
            seen = set()
            for item in payload["research_interests"]:
                val = str(item).strip()[:60]
                if val and val.lower() not in seen:
                    seen.add(val.lower())
                    clean_interests.append(val)
                if len(clean_interests) >= 20:
                    break
            update_data["research_interests"] = clean_interests

        if "biography" in payload:
            update_data["biography"] = str(payload.get("biography") or "").strip()[:2000] or None

        if "preferences" in payload and isinstance(payload["preferences"], dict):
            existing_prefs = current.get("preferences") or {}
            update_data["preferences"] = {
                "privateByDefault": bool(
                    payload["preferences"].get(
                        "privateByDefault", existing_prefs.get("privateByDefault", True)
                    )
                ),
                "enforceDoiChecks": bool(
                    payload["preferences"].get(
                        "enforceDoiChecks", existing_prefs.get("enforceDoiChecks", True)
                    )
                ),
            }

        sb = self._client(user)
        try:
            res = (
                sb.table("profiles")
                .update(update_data)
                .eq("id", user.id)
                .execute()
            )
            rows = res.data or []
            if not rows:
                # Fallback upsert if needed
                update_data["id"] = user.id
                update_data.setdefault("full_name", current.get("full_name") or "Researcher")
                res = sb.table("profiles").upsert(update_data, on_conflict="id").execute()
                rows = res.data or []
            if not rows:
                raise HTTPException(status_code=500, detail="Failed to save profile.")
            return self._normalize_profile_row(rows[0], user)
        except HTTPException:
            raise
        except Exception as exc:
            err_lower = str(exc).lower()
            if "duplicate key" in err_lower or "23505" in err_lower or "username" in err_lower:
                raise HTTPException(
                    status_code=409,
                    detail="That username is already taken. Please choose another.",
                )
            log_sanitized_error(logger, "Failed to update user profile", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to save profile updates.")

    def upload_avatar(
        self,
        user: AuthenticatedUser,
        image_bytes: bytes,
        content_type: str,
        ext: str,
    ) -> Dict[str, Any]:
        bucket = _avatar_bucket()
        path = f"{user.id}/avatar.{ext}"
        sb = self._client(user)
        try:
            sb.storage.from_(bucket).upload(
                path,
                image_bytes,
                {"content-type": content_type, "upsert": "true"},
            )
            public_res = sb.storage.from_(bucket).get_public_url(path)
            avatar_url = (
                public_res.get("publicUrl")
                if isinstance(public_res, dict)
                else str(public_res)
            )
            # Cache-bust so updated profile photo reflects immediately
            sep = "&" if "?" in avatar_url else "?"
            avatar_url = f"{avatar_url}{sep}v={int(datetime.now(timezone.utc).timestamp())}"
            return self.update_profile(user, {"avatar_url": avatar_url})
        except HTTPException:
            raise
        except Exception as exc:
            log_sanitized_error(logger, "Failed to upload avatar", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to upload profile picture.")

    # -------------------------------------------------------------------------
    # 2. Workspaces / Research Projects
    # -------------------------------------------------------------------------
    def list_workspaces(self, user: AuthenticatedUser) -> List[Dict[str, Any]]:
        sb = self._client(user)
        try:
            res = (
                sb.table("workspaces")
                .select("*")
                .eq("user_id", user.id)
                .order("updated_at", desc=True)
                .execute()
            )
            workspaces = res.data or []

            papers_res = (
                sb.table("papers")
                .select("id, workspace_id, citation_count")
                .eq("user_id", user.id)
                .execute()
            )
            paper_rows = papers_res.data or []
            counts: Dict[str, Dict[str, int]] = {}
            for p in paper_rows:
                ws_id = p.get("workspace_id")
                if not ws_id:
                    continue
                bucket = counts.setdefault(ws_id, {"papers": 0, "citations": 0})
                bucket["papers"] += 1
                if isinstance(p.get("citation_count"), int):
                    bucket["citations"] += p["citation_count"]

            result = []
            for ws in workspaces:
                ws_counts = counts.get(ws["id"], {"papers": 0, "citations": 0})
                result.append(
                    {
                        "id": ws["id"],
                        "title": ws["title"],
                        "description": ws.get("description") or "",
                        "domain": ws.get("domain") or "computer_science_ai",
                        "is_private": bool(ws.get("is_private", True)),
                        "paper_count": ws_counts["papers"],
                        "citation_count": ws_counts["citations"],
                        "created_at": ws.get("created_at"),
                        "updated_at": ws.get("updated_at"),
                        "tags": [],
                    }
                )
            return result
        except Exception as exc:
            log_sanitized_error(logger, "Failed to list workspaces", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to load research workspaces.")

    def verify_workspace_ownership(self, user: AuthenticatedUser, workspace_id: str) -> Dict[str, Any]:
        if not _is_uuid(workspace_id):
            raise HTTPException(status_code=404, detail="Research workspace was not found.")
        sb = self._client(user)
        res = (
            sb.table("workspaces")
            .select("*")
            .eq("id", workspace_id)
            .eq("user_id", user.id)
            .limit(1)
            .execute()
        )
        rows = res.data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Research workspace was not found.")
        return rows[0]

    def create_workspace(self, user: AuthenticatedUser, payload: Dict[str, Any]) -> Dict[str, Any]:
        title = str(payload.get("title") or "").strip()[:160]
        if not title:
            raise HTTPException(status_code=400, detail="Workspace title is required.")
        domain = str(payload.get("domain") or "computer_science_ai").strip()
        if domain not in ALLOWED_DOMAINS:
            domain = "computer_science_ai"

        # Ensure profile exists (workspaces.user_id references profiles.id)
        self.get_profile(user)

        sb = self._client(user)
        row = {
            "user_id": user.id,
            "title": title,
            "description": str(payload.get("description") or "").strip()[:1000]
            or "Active multidisciplinary research project workspace.",
            "domain": domain,
            "is_private": bool(payload.get("is_private", True)),
        }
        try:
            res = sb.table("workspaces").insert(row).execute()
            ws = (res.data or [row])[0]
            return {
                "id": ws["id"],
                "title": ws["title"],
                "description": ws.get("description") or "",
                "domain": ws.get("domain") or domain,
                "is_private": bool(ws.get("is_private", True)),
                "paper_count": 0,
                "citation_count": 0,
                "created_at": ws.get("created_at"),
                "updated_at": ws.get("updated_at"),
                "tags": [],
            }
        except Exception as exc:
            log_sanitized_error(logger, "Failed to create workspace", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to create research workspace.")

    def update_workspace(
        self, user: AuthenticatedUser, workspace_id: str, payload: Dict[str, Any]
    ) -> Dict[str, Any]:
        self.verify_workspace_ownership(user, workspace_id)
        updates: Dict[str, Any] = {
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if "title" in payload and payload["title"] is not None:
            clean_title = str(payload["title"]).strip()[:160]
            if not clean_title:
                raise HTTPException(status_code=400, detail="Workspace title cannot be empty.")
            updates["title"] = clean_title
        if "description" in payload and payload["description"] is not None:
            updates["description"] = str(payload["description"]).strip()[:1000]
        if "domain" in payload and payload["domain"] in ALLOWED_DOMAINS:
            updates["domain"] = payload["domain"]
        if "is_private" in payload and payload["is_private"] is not None:
            updates["is_private"] = bool(payload["is_private"])

        sb = self._client(user)
        res = (
            sb.table("workspaces")
            .update(updates)
            .eq("id", workspace_id)
            .eq("user_id", user.id)
            .execute()
        )
        ws = (res.data or [])[0]
        return {
            "id": ws["id"],
            "title": ws["title"],
            "description": ws.get("description") or "",
            "domain": ws.get("domain") or "computer_science_ai",
            "is_private": bool(ws.get("is_private", True)),
            "paper_count": 0,
            "citation_count": 0,
            "created_at": ws.get("created_at"),
            "updated_at": ws.get("updated_at"),
            "tags": [],
        }

    def delete_workspace(self, user: AuthenticatedUser, workspace_id: str) -> bool:
        self.verify_workspace_ownership(user, workspace_id)
        sb = self._client(user)
        sb.table("workspaces").delete().eq("id", workspace_id).eq("user_id", user.id).execute()
        return True

    # -------------------------------------------------------------------------
    # 3. Saved Papers / Library
    # -------------------------------------------------------------------------
    def _paper_row_to_frontend(self, row: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "id": row["id"],
            "title": row["title"],
            "authors": row.get("authors") or [],
            "publication_year": row.get("publication_year"),
            "journal_or_conference": row.get("journal_or_conference"),
            "doi": row.get("doi"),
            "arxiv_id": row.get("arxiv_id"),
            "pubmed_id": row.get("pubmed_id"),
            "openalex_id": row.get("openalex_id"),
            "abstract": row.get("abstract"),
            "has_abstract": bool(row.get("abstract")),
            "citation_count": row.get("citation_count"),
            "is_open_access": bool(row.get("is_open_access", False)),
            "open_access_pdf": row.get("open_access_pdf"),
            "domain": row.get("domain") or "computer_science_ai",
            "tags": row.get("tags") or [],
            "is_saved": bool(row.get("is_saved", False)),
            "reading_status": row.get("reading_status") or "to_read",
            "notes": row.get("notes") or "",
            "created_at": row.get("created_at"),
            "source": row.get("source") or ("UploadedDoc" if row.get("is_uploaded_pdf") else "SavedPaper"),
            "is_peer_reviewed": row.get("is_peer_reviewed"),
            "verification_status": row.get("verification_status") or "unverified",
            "url": row.get("url"),
        }

    def list_saved_papers(self, user: AuthenticatedUser) -> List[Dict[str, Any]]:
        sb = self._client(user)
        try:
            res = (
                sb.table("papers")
                .select("*")
                .eq("user_id", user.id)
                .eq("is_saved", True)
                .order("created_at", desc=True)
                .execute()
            )
            return [self._paper_row_to_frontend(r) for r in (res.data or [])]
        except Exception as exc:
            log_sanitized_error(logger, "Failed to list saved library papers", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to load saved papers.")

    def save_paper(self, user: AuthenticatedUser, payload: Dict[str, Any]) -> Dict[str, Any]:
        title = str(payload.get("title") or "").strip()[:500]
        if not title:
            raise HTTPException(status_code=400, detail="Paper title is required.")

        self.get_profile(user)
        workspace_id = payload.get("workspace_id")
        if workspace_id:
            self.verify_workspace_ownership(user, str(workspace_id))
        else:
            workspace_id = None

        doi = str(payload.get("doi") or "").strip()[:200] or None
        arxiv_id = str(payload.get("arxiv_id") or "").strip()[:100] or None
        pubmed_id = str(payload.get("pubmed_id") or "").strip()[:60] or None
        openalex_id = str(payload.get("openalex_id") or "").strip()[:200] or None
        reading_status = str(payload.get("reading_status") or "to_read").strip()
        if reading_status not in ALLOWED_READING_STATUSES:
            reading_status = "to_read"

        sb = self._client(user)
        # Avoid duplicate saved paper rows for same user by DOI or title
        existing_row = None
        try:
            if doi:
                dup = (
                    sb.table("papers")
                    .select("*")
                    .eq("user_id", user.id)
                    .eq("doi", doi)
                    .limit(1)
                    .execute()
                )
                if dup.data:
                    existing_row = dup.data[0]
            if existing_row is None:
                dup_title = (
                    sb.table("papers")
                    .select("*")
                    .eq("user_id", user.id)
                    .eq("title", title)
                    .limit(1)
                    .execute()
                )
                if dup_title.data:
                    existing_row = dup_title.data[0]
        except Exception:
            existing_row = None

        authors = payload.get("authors")
        if not isinstance(authors, list):
            authors = []

        domain = payload.get("domain")
        if domain not in ALLOWED_DOMAINS:
            domain = None

        record = {
            "user_id": user.id,
            "workspace_id": workspace_id,
            "title": title,
            "authors": authors[:50],
            "abstract": str(payload.get("abstract") or "").strip()[:8000] or None,
            "publication_year": payload.get("publication_year")
            if isinstance(payload.get("publication_year"), int)
            else None,
            "journal_or_conference": str(payload.get("journal_or_conference") or payload.get("journal") or "").strip()[:300] or None,
            "doi": doi,
            "arxiv_id": arxiv_id,
            "pubmed_id": pubmed_id,
            "openalex_id": openalex_id,
            "source": str(payload.get("source") or "Scholarly Graph").strip()[:80],
            "url": str(payload.get("url") or "").strip()[:500] or None,
            "open_access_pdf": str(payload.get("open_access_pdf") or "").strip()[:500] or None,
            "citation_count": payload.get("citation_count")
            if isinstance(payload.get("citation_count"), int)
            else None,
            "is_open_access": bool(payload.get("is_open_access", False)),
            "is_peer_reviewed": payload.get("is_peer_reviewed")
            if isinstance(payload.get("is_peer_reviewed"), bool)
            else None,
            "verification_status": str(payload.get("verification_status") or "unverified")[:40],
            "domain": domain,
            "tags": [str(t).strip()[:40] for t in (payload.get("tags") or []) if str(t).strip()][:12],
            "is_saved": True,
            "reading_status": reading_status,
            "notes": str(payload.get("notes") or "").strip()[:4000] or None,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

        try:
            if existing_row:
                res = (
                    sb.table("papers")
                    .update(record)
                    .eq("id", existing_row["id"])
                    .eq("user_id", user.id)
                    .execute()
                )
            else:
                res = sb.table("papers").insert(record).execute()
            saved = (res.data or [record])[0]
            return self._paper_row_to_frontend(saved)
        except Exception as exc:
            log_sanitized_error(logger, "Failed to save library paper", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to save paper to library.")

    def update_saved_paper(
        self, user: AuthenticatedUser, paper_id: str, payload: Dict[str, Any]
    ) -> Dict[str, Any]:
        if not _is_uuid(paper_id):
            raise HTTPException(status_code=404, detail="Saved paper not found.")
        sb = self._client(user)
        existing = (
            sb.table("papers")
            .select("*")
            .eq("id", paper_id)
            .eq("user_id", user.id)
            .limit(1)
            .execute()
        )
        if not existing.data:
            raise HTTPException(status_code=404, detail="Saved paper not found.")

        updates: Dict[str, Any] = {
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if "reading_status" in payload:
            st = str(payload["reading_status"]).strip()
            if st not in ALLOWED_READING_STATUSES:
                raise HTTPException(status_code=400, detail="Invalid reading status.")
            updates["reading_status"] = st
        if "notes" in payload:
            updates["notes"] = str(payload.get("notes") or "").strip()[:4000] or None
        if "is_saved" in payload:
            updates["is_saved"] = bool(payload["is_saved"])

        res = (
            sb.table("papers")
            .update(updates)
            .eq("id", paper_id)
            .eq("user_id", user.id)
            .execute()
        )
        return self._paper_row_to_frontend((res.data or existing.data)[0])

    def remove_saved_paper(self, user: AuthenticatedUser, paper_id: str) -> bool:
        if not _is_uuid(paper_id):
            raise HTTPException(status_code=404, detail="Saved paper not found.")
        sb = self._client(user)
        existing = (
            sb.table("papers")
            .select("id, is_uploaded_pdf")
            .eq("id", paper_id)
            .eq("user_id", user.id)
            .limit(1)
            .execute()
        )
        if not existing.data:
            raise HTTPException(status_code=404, detail="Saved paper not found.")

        if existing.data[0].get("is_uploaded_pdf"):
            sb.table("papers").update({"is_saved": False}).eq("id", paper_id).eq(
                "user_id", user.id
            ).execute()
        else:
            sb.table("papers").delete().eq("id", paper_id).eq("user_id", user.id).execute()
        return True

    # -------------------------------------------------------------------------
    # 4. Uploaded PDFs, Chunks & Private Storage
    # -------------------------------------------------------------------------
    def _paper_row_to_uploaded_doc(
        self, row: Dict[str, Any], chunks_count: Optional[int] = None
    ) -> Dict[str, Any]:
        meta = row.get("parsed_metadata") or {}
        pages = int(meta.get("pages") or meta.get("total_pages") or 0)
        resolved_chunks = (
            chunks_count
            if chunks_count is not None
            else int(meta.get("chunk_count") or meta.get("chunks_count") or 0)
        )
        sections = meta.get("sections_extracted") or []
        return {
            "id": row["id"],
            "filename": meta.get("filename") or f"{row['title']}.pdf",
            "title": row["title"],
            "inferred_title": row["title"],
            "author": meta.get("author") or "Academic Researcher",
            "domain": row.get("domain") or "medical_healthcare",
            "workspace_id": row.get("workspace_id"),
            "is_private": True,
            "status": "indexed",
            "size_bytes": int(meta.get("size_bytes") or 0),
            "upload_timestamp": row.get("created_at"),
            "pages": pages,
            "total_pages": pages,
            "chunk_count": resolved_chunks,
            "chunks_count": resolved_chunks,
            "sections_extracted": sections,
            "executive_summary": meta.get("executive_summary") or row.get("abstract") or "",
            "key_methodology": meta.get("key_methodology") or "",
            "main_findings": meta.get("main_findings") or "",
            "key_takeaways": meta.get("key_takeaways") or [],
            "section_breakdown": meta.get("section_breakdown") or [],
            "suggested_questions": meta.get("suggested_questions") or [],
            "pdf_storage_path": row.get("pdf_storage_path"),
        }

    def upload_and_index_pdf(
        self,
        user: AuthenticatedUser,
        safe_filename: str,
        pdf_bytes: bytes,
        parsed_result: Dict[str, Any],
        domain: str,
        workspace_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        self.get_profile(user)
        resolved_ws: Optional[str] = None
        if workspace_id and _is_uuid(workspace_id):
            self.verify_workspace_ownership(user, workspace_id)
            resolved_ws = workspace_id

        clean_domain = domain if domain in ALLOWED_DOMAINS else "medical_healthcare"
        paper_id = str(uuid.uuid4())
        safe_name = sanitize_upload_filename(safe_filename)
        storage_path = f"{user.id}/{paper_id}/{safe_name}"
        bucket = _pdf_bucket()
        sb = self._client(user)

        # 1. Upload raw PDF to private per-user Supabase Storage folder
        try:
            sb.storage.from_(bucket).upload(
                storage_path,
                pdf_bytes,
                {"content-type": "application/pdf", "upsert": "false"},
            )
        except Exception as exc:
            log_sanitized_error(logger, "Failed to upload PDF to Supabase private storage", exc, level=logging.ERROR)
            raise HTTPException(
                status_code=500,
                detail="Unable to store uploaded PDF in private storage.",
            )

        # 2. Insert paper metadata row
        chunks = parsed_result.get("chunks") or []
        chunk_embeddings: Optional[List[List[float]]] = None
        if chunks:
            try:
                chunk_embeddings = self._embedding_service.embed_texts(
                    [str(chunk.get("content") or "") for chunk in chunks]
                )
                if len(chunk_embeddings) != len(chunks):
                    raise ValueError("Gemini returned an incomplete chunk embedding set.")
            except Exception as exc:
                chunk_embeddings = None
                log_sanitized_error(
                    logger,
                    "PDF chunk embedding failed; saving chunks without embeddings",
                    exc,
                    level=logging.WARNING,
                )

        parsed_metadata = {
            "filename": safe_name,
            "size_bytes": len(pdf_bytes),
            "author": parsed_result.get("author") or "Academic Researcher",
            "pages": int(parsed_result.get("pages") or 0),
            "total_pages": int(parsed_result.get("total_pages") or parsed_result.get("pages") or 0),
            "chunk_count": len(chunks),
            "chunks_count": len(chunks),
            "sections_extracted": parsed_result.get("sections_extracted") or [],
            "executive_summary": parsed_result.get("executive_summary") or "",
            "key_methodology": parsed_result.get("key_methodology") or "",
            "main_findings": parsed_result.get("main_findings") or "",
            "key_takeaways": parsed_result.get("key_takeaways") or [],
            "section_breakdown": parsed_result.get("section_breakdown") or [],
            "suggested_questions": parsed_result.get("suggested_questions") or [],
        }

        paper_row = {
            "id": paper_id,
            "user_id": user.id,
            "workspace_id": resolved_ws,
            "title": str(parsed_result.get("title") or safe_name)[:400],
            "authors": [{"name": parsed_metadata["author"]}],
            "abstract": (parsed_metadata["executive_summary"] or "")[:2000] or None,
            "journal_or_conference": "Uploaded Research Workspace Document",
            "is_uploaded_pdf": True,
            "pdf_storage_path": storage_path,
            "parsed_metadata": parsed_metadata,
            "source": "UploadedDoc",
            "domain": clean_domain,
            "is_open_access": False,
            "verification_status": "verified_chunk",
            "is_saved": False,
        }

        try:
            ins = sb.table("papers").insert(paper_row).execute()
            saved_paper = (ins.data or [paper_row])[0]

            if chunks:
                chunk_rows = [
                    {
                        "paper_id": paper_id,
                        "workspace_id": resolved_ws,
                        "section_name": str(ch.get("section_name") or "body")[:80],
                        "page_number": ch.get("page_number"),
                        "chunk_index": int(ch.get("chunk_index", idx)),
                        "content": str(ch.get("content") or ""),
                        "token_count": int(ch.get("token_count") or len(str(ch.get("content") or "").split())),
                        "metadata": {"filename": safe_name},
                        "embedding": (
                            chunk_embeddings[idx]
                            if chunk_embeddings is not None
                            else None
                        ),
                    }
                    for idx, ch in enumerate(chunks)
                ]
                # Batch insert chunks safely
                for start in range(0, len(chunk_rows), 100):
                    sb.table("paper_chunks").insert(chunk_rows[start : start + 100]).execute()

            return self._paper_row_to_uploaded_doc(saved_paper, chunks_count=len(chunks))
        except Exception as exc:
            # Clean up orphaned storage object & partial paper row on failure
            try:
                sb.storage.from_(bucket).remove([storage_path])
            except Exception:
                pass
            try:
                sb.table("papers").delete().eq("id", paper_id).eq("user_id", user.id).execute()
            except Exception:
                pass
            log_sanitized_error(logger, "Failed to persist uploaded PDF metadata/chunks", exc, level=logging.ERROR)
            raise HTTPException(
                status_code=500,
                detail="PDF was parsed, but saving its records failed. Please retry.",
            )

    def list_user_documents(
        self, user: AuthenticatedUser, workspace_id: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        sb = self._client(user)
        try:
            q = (
                sb.table("papers")
                .select("*")
                .eq("user_id", user.id)
                .eq("is_uploaded_pdf", True)
            )
            if workspace_id and _is_uuid(workspace_id):
                q = q.eq("workspace_id", workspace_id)
            res = q.order("created_at", desc=True).execute()
            return [self._paper_row_to_uploaded_doc(r) for r in (res.data or [])]
        except Exception as exc:
            log_sanitized_error(logger, "Failed to list user PDFs", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to load uploaded documents.")

    def _get_owned_paper_row(self, user: AuthenticatedUser, doc_id: str) -> Dict[str, Any]:
        if not _is_uuid(doc_id):
            raise HTTPException(status_code=404, detail="Document was not found.")
        sb = self._client(user)
        res = (
            sb.table("papers")
            .select("*")
            .eq("id", doc_id)
            .eq("user_id", user.id)
            .limit(1)
            .execute()
        )
        rows = res.data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Document was not found.")
        return rows[0]

    def get_user_document(self, user: AuthenticatedUser, doc_id: str) -> Dict[str, Any]:
        row = self._get_owned_paper_row(user, doc_id)
        return self._paper_row_to_uploaded_doc(row)

    def get_document_signed_url(
        self, user: AuthenticatedUser, doc_id: str, expires_in: int = 60
    ) -> Dict[str, Any]:
        row = self._get_owned_paper_row(user, doc_id)
        storage_path = row.get("pdf_storage_path")
        if not storage_path:
            raise HTTPException(status_code=404, detail="Stored PDF file is not available.")

        sb = self._client(user)
        try:
            signed = sb.storage.from_(_pdf_bucket()).create_signed_url(storage_path, expires_in)
            signed_url = (
                signed.get("signedURL") or signed.get("signedUrl")
                if isinstance(signed, dict)
                else str(signed)
            )
            if not signed_url:
                raise HTTPException(status_code=500, detail="Unable to generate download URL.")
            return {"url": signed_url, "expires_in": expires_in}
        except HTTPException:
            raise
        except Exception as exc:
            log_sanitized_error(logger, "Failed to create signed PDF URL", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to create private PDF download link.")

    def delete_user_document(self, user: AuthenticatedUser, doc_id: str) -> bool:
        row = self._get_owned_paper_row(user, doc_id)
        sb = self._client(user)
        storage_path = row.get("pdf_storage_path")
        if storage_path:
            try:
                sb.storage.from_(_pdf_bucket()).remove([storage_path])
            except Exception as exc:
                log_sanitized_error(logger, "Failed to remove PDF from storage", exc)

        sb.table("papers").delete().eq("id", doc_id).eq("user_id", user.id).execute()
        return True

    def get_relevant_context(
        self,
        user: AuthenticatedUser,
        doc_id: str,
        query: str,
        top_k: int = 5,
        max_total_chars: int = 6000,
    ) -> Dict[str, Any]:
        row = self._get_owned_paper_row(user, doc_id)
        doc = self._paper_row_to_uploaded_doc(row)
        sb = self._client(user)
        chunks_res = (
            sb.table("paper_chunks")
            .select("id, section_name, page_number, chunk_index, content")
            .eq("paper_id", doc_id)
            .order("chunk_index")
            .execute()
        )
        all_chunks = chunks_res.data or []
        vector_similarity_scores: Dict[str, float] = {}
        if all_chunks:
            try:
                query_embedding = self._embedding_service.embed_query(query)
                vector_res = sb.rpc(
                    "match_paper_chunks",
                    {
                        "query_embedding": query_embedding,
                        "match_threshold": 0.65,
                        "match_count": max(top_k * 4, 20),
                        "target_paper_id": doc_id,
                    },
                ).execute()
                for match in (vector_res.data or []):
                    chunk_id = str(match.get("id") or "")
                    if chunk_id:
                        vector_similarity_scores[chunk_id] = float(
                            match.get("similarity") or 0.0
                        )
            except Exception as exc:
                log_sanitized_error(
                    logger,
                    "Vector PDF retrieval failed; falling back to keyword retrieval",
                    exc,
                    level=logging.WARNING,
                )

        selected = _score_chunks(
            all_chunks,
            query,
            top_k=top_k,
            max_total_chars=max_total_chars,
            vector_similarity_scores=vector_similarity_scores or None,
        )
        title = doc.get("title") or doc.get("filename") or "Uploaded Document"

        citations = []
        pages_referenced = []
        for ch in selected:
            page_no = ch.get("page_number")
            if isinstance(page_no, int) and page_no not in pages_referenced:
                pages_referenced.append(page_no)
            excerpt = (ch.get("content") or "").strip()
            if len(excerpt) > 220:
                excerpt = excerpt[:220].rstrip() + "..."
            citations.append(
                {
                    "id": f"pdf-cite-{ch.get('chunk_index', len(citations))}",
                    "chunk_uuid": ch.get("id"),
                    "source_title": f"{title} (Page {page_no})" if page_no is not None else title,
                    "page_number": page_no,
                    "section_name": ch.get("section_name", "Content"),
                    "exact_quote": excerpt,
                    "verification_status": "verified_chunk",
                }
            )

        return {
            "document": doc,
            "document_title": title,
            "chunks": selected,
            "citations": citations,
            "pages_referenced": pages_referenced,
        }

    def get_project_relevant_context(
        self,
        user: AuthenticatedUser,
        project_id: str,
        query: str,
        top_k: int = 5,
        max_total_chars: int = 6000,
    ) -> Dict[str, Any]:
        project = self.verify_workspace_ownership(user, project_id)
        sb = self._client(user)
        papers_res = (
            sb.table("papers")
            .select("id, title, authors, domain, parsed_metadata")
            .eq("user_id", user.id)
            .eq("workspace_id", project_id)
            .eq("is_uploaded_pdf", True)
            .execute()
        )
        papers = papers_res.data or []
        paper_titles = {
            str(paper["id"]): str(paper.get("title") or "Uploaded Document")
            for paper in papers
            if paper.get("id")
        }
        paper_ids = list(paper_titles)
        if not paper_ids:
            return {
                "project_title": project.get("title") or "Research Project",
                "domain": project.get("domain"),
                "documents": [],
                "chunks": [],
                "citations": [],
                "pages_referenced": [],
            }

        chunks_res = (
            sb.table("paper_chunks")
            .select("id, paper_id, section_name, page_number, chunk_index, content")
            .in_("paper_id", paper_ids)
            .order("chunk_index")
            .execute()
        )
        all_chunks = chunks_res.data or []
        for chunk in all_chunks:
            chunk["paper_title"] = paper_titles.get(
                str(chunk.get("paper_id")), "Uploaded Document"
            )

        vector_similarity_scores: Dict[str, float] = {}
        if all_chunks:
            try:
                query_embedding = self._embedding_service.embed_query(query)
                vector_res = sb.rpc(
                    "match_paper_chunks",
                    {
                        "query_embedding": query_embedding,
                        "match_threshold": 0.65,
                        "match_count": max(top_k * 4, 20),
                        "target_workspace_id": project_id,
                    },
                ).execute()
                for match in (vector_res.data or []):
                    chunk_id = str(match.get("id") or "")
                    if chunk_id:
                        vector_similarity_scores[chunk_id] = float(
                            match.get("similarity") or 0.0
                        )
            except Exception as exc:
                log_sanitized_error(
                    logger,
                    "Project vector retrieval failed; falling back to keyword retrieval",
                    exc,
                    level=logging.WARNING,
                )

        selected = _score_chunks(
            all_chunks,
            query,
            top_k=top_k,
            max_total_chars=max_total_chars,
            vector_similarity_scores=vector_similarity_scores or None,
        )
        citations = []
        pages_referenced = []
        for chunk in selected:
            page_number = chunk.get("page_number")
            if isinstance(page_number, int) and page_number not in pages_referenced:
                pages_referenced.append(page_number)
            excerpt = (chunk.get("content") or "").strip()
            if len(excerpt) > 220:
                excerpt = excerpt[:220].rstrip() + "..."
            paper_title = chunk.get("paper_title") or "Uploaded Document"
            citations.append(
                {
                    "id": f"project-cite-{chunk.get('id') or len(citations)}",
                    "chunk_uuid": chunk.get("id"),
                    "paper_id": chunk.get("paper_id"),
                    "paper_title": paper_title,
                    "source_title": str(paper_title),
                    "page_number": page_number,
                    "section_name": chunk.get("section_name") or "Content",
                    "exact_quote": excerpt,
                    "verification_status": "verified_chunk",
                }
            )

        return {
            "project_title": project.get("title") or "Research Project",
            "domain": project.get("domain"),
            "documents": papers,
            "chunks": selected,
            "citations": citations,
            "pages_referenced": pages_referenced,
        }

    # -------------------------------------------------------------------------
    # 5. Chat Sessions & Messages
    # -------------------------------------------------------------------------
    def list_chat_sessions(self, user: AuthenticatedUser) -> List[Dict[str, Any]]:
        sb = self._client(user)
        try:
            sess_res = (
                sb.table("chat_sessions")
                .select("*")
                .eq("user_id", user.id)
                .order("updated_at", desc=True)
                .execute()
            )
            sessions = sess_res.data or []
            if not sessions:
                return []

            session_ids = [s["id"] for s in sessions]
            msg_res = (
                sb.table("chat_messages")
                .select("*")
                .in_("session_id", session_ids)
                .order("created_at")
                .execute()
            )
            messages_by_session: Dict[str, List[Dict[str, Any]]] = {}
            for m in (msg_res.data or []):
                meta = m.get("metadata") or {}
                ts_raw = m.get("created_at") or ""
                display_ts = meta.get("display_timestamp")
                if not display_ts and ts_raw:
                    try:
                        dt = datetime.fromisoformat(ts_raw.replace("Z", "+00:00"))
                        display_ts = dt.astimezone().strftime("%I:%M %p").lstrip("0")
                    except ValueError:
                        display_ts = ts_raw[:16]
                messages_by_session.setdefault(m["session_id"], []).append(
                    {
                        "id": m["id"],
                        "session_id": m["session_id"],
                        "sender": m["sender"],
                        "content": m["content"],
                        "timestamp": display_ts or "",
                        "is_suggestion": bool(m.get("is_suggestion", False)),
                        "has_medical_content": bool(m.get("has_medical_content", False)),
                        "citations": meta.get("citations") or [],
                        "papers": meta.get("papers") or [],
                        "sources": meta.get("sources") or [],
                        "followups": meta.get("followups") or [],
                        "retrieval_mode": meta.get("retrieval_mode"),
                        "model_used": meta.get("model_used"),
                        "finish_reason": meta.get("finish_reason"),
                        "is_complete": meta.get("is_complete", True),
                        "continuation_count": meta.get("continuation_count", 0),
                        "document_id": meta.get("document_id"),
                        "document_title": meta.get("document_title"),
                        "workspace_id": meta.get("workspace_id"),
                        "filters_detected": meta.get("filters_detected") or {},
                        "domain": meta.get("domain"),
                    }
                )

            return [
                {
                    "id": s["id"],
                    "title": s.get("title") or "New Research Session",
                    "domain": s.get("domain") or "computer_science_ai",
                    "document_id": s.get("document_id") or "all",
                    "workspace_id": s.get("workspace_id"),
                    "messages": messages_by_session.get(s["id"], []),
                    "created_at": s.get("created_at"),
                    "updated_at": s.get("updated_at"),
                }
                for s in sessions
            ]
        except Exception as exc:
            log_sanitized_error(logger, "Failed to load chat sessions", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to load chat history.")

    def verify_chat_session_ownership(
        self, user: AuthenticatedUser, session_id: str
    ) -> Dict[str, Any]:
        if not _is_uuid(session_id):
            raise HTTPException(status_code=404, detail="Chat session not found.")
        sb = self._client(user)
        res = (
            sb.table("chat_sessions")
            .select("*")
            .eq("id", session_id)
            .eq("user_id", user.id)
            .limit(1)
            .execute()
        )
        rows = res.data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Chat session not found.")
        return rows[0]

    def create_chat_session(
        self, user: AuthenticatedUser, payload: Dict[str, Any]
    ) -> Dict[str, Any]:
        self.get_profile(user)
        domain = str(payload.get("domain") or "computer_science_ai").strip()
        if domain not in ALLOWED_DOMAINS:
            domain = "computer_science_ai"

        ws_id = payload.get("workspace_id")
        if ws_id and _is_uuid(str(ws_id)):
            self.verify_workspace_ownership(user, str(ws_id))
        else:
            ws_id = None

        doc_id = payload.get("document_id")
        if doc_id and str(doc_id) != "all" and _is_uuid(str(doc_id)):
            self._get_owned_paper_row(user, str(doc_id))
        else:
            doc_id = None

        row = {
            "user_id": user.id,
            "workspace_id": ws_id,
            "document_id": doc_id,
            "domain": domain,
            "title": str(payload.get("title") or "New Research Session").strip()[:160],
        }
        sb = self._client(user)
        try:
            res = sb.table("chat_sessions").insert(row).execute()
            s = (res.data or [row])[0]
            return {
                "id": s["id"],
                "title": s.get("title") or "New Research Session",
                "domain": s.get("domain") or domain,
                "document_id": s.get("document_id") or "all",
                "workspace_id": s.get("workspace_id"),
                "messages": [],
                "created_at": s.get("created_at"),
                "updated_at": s.get("updated_at"),
            }
        except Exception as exc:
            log_sanitized_error(logger, "Failed to create chat session", exc, level=logging.ERROR)
            raise HTTPException(status_code=500, detail="Unable to create chat session.")

    def update_chat_session(
        self, user: AuthenticatedUser, session_id: str, payload: Dict[str, Any]
    ) -> Dict[str, Any]:
        sess = self.verify_chat_session_ownership(user, session_id)
        updates: Dict[str, Any] = {
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if "title" in payload and payload["title"] is not None:
            updates["title"] = str(payload["title"]).strip()[:160] or sess.get("title")
        if "domain" in payload and payload["domain"] in ALLOWED_DOMAINS:
            updates["domain"] = payload["domain"]
        if "workspace_id" in payload:
            ws_id = payload.get("workspace_id")
            if ws_id and _is_uuid(str(ws_id)):
                self.verify_workspace_ownership(user, str(ws_id))
                updates["workspace_id"] = str(ws_id)
            else:
                updates["workspace_id"] = None
        if "document_id" in payload:
            doc_id = payload.get("document_id")
            if doc_id and str(doc_id) != "all" and _is_uuid(str(doc_id)):
                self._get_owned_paper_row(user, str(doc_id))
                updates["document_id"] = str(doc_id)
            else:
                updates["document_id"] = None

        sb = self._client(user)
        res = (
            sb.table("chat_sessions")
            .update(updates)
            .eq("id", session_id)
            .eq("user_id", user.id)
            .execute()
        )
        s = (res.data or [sess])[0]
        return {
            "id": s["id"],
            "title": s.get("title") or "New Research Session",
            "domain": s.get("domain") or "computer_science_ai",
            "document_id": s.get("document_id") or "all",
            "workspace_id": s.get("workspace_id"),
            "updated_at": s.get("updated_at"),
        }

    def append_chat_exchange(
        self,
        user: AuthenticatedUser,
        session_id: str,
        user_message: str,
        assistant_response: Dict[str, Any],
        domain: str,
        document_id: Optional[str] = None,
        workspace_id: Optional[str] = None,
        save_user_message: bool = True,
    ) -> Dict[str, Optional[str]]:
        sess = self.verify_chat_session_ownership(user, session_id)
        sb = self._client(user)
        now_iso = datetime.now(timezone.utc).isoformat()
        user_message_id: Optional[str] = None

        if save_user_message:
            user_res = sb.table("chat_messages").insert(
                {
                    "session_id": session_id,
                    "sender": "user",
                    "content": user_message,
                    "is_suggestion": False,
                    "has_medical_content": False,
                    "metadata": {
                        "domain": domain,
                        "document_id": document_id,
                        "workspace_id": workspace_id,
                    },
                }
            ).execute()
            user_message_id = (user_res.data or [{}])[0].get("id")

        assistant_meta = {
            "domain": domain,
            "document_id": document_id,
            "workspace_id": workspace_id,
            "citations": assistant_response.get("citations") or [],
            "papers": assistant_response.get("papers") or [],
            "sources": assistant_response.get("sources") or [],
            "followups": assistant_response.get("followups") or [],
            "retrieval_mode": assistant_response.get("retrieval_mode"),
            "model_used": assistant_response.get("model_used"),
            "finish_reason": assistant_response.get("finish_reason"),
            "is_complete": assistant_response.get("is_complete", True),
            "continuation_count": assistant_response.get("continuation_count", 0),
            "filters_detected": assistant_response.get("filters_detected") or {},
        }
        msg_res = (
            sb.table("chat_messages")
            .insert(
                {
                    "session_id": session_id,
                    "sender": "assistant",
                    "content": assistant_response.get("reply", ""),
                    "is_suggestion": bool(assistant_response.get("is_suggestion", False)),
                    "has_medical_content": bool(assistant_response.get("has_medical_content", False)),
                    "metadata": assistant_meta,
                }
            )
            .execute()
        )
        created_msg = (msg_res.data or [{}])[0]
        created_msg_id = created_msg.get("id")

        citations = assistant_response.get("citations") or []
        if created_msg_id and citations:
            cite_rows = []
            for c in citations:
                status = c.get("verification_status") or "unverified"
                if status not in ("verified_doi", "verified_chunk", "external_openalex", "unverified"):
                    status = "unverified"
                cite_rows.append(
                    {
                        "message_id": created_msg_id,
                        "paper_id": document_id if _is_uuid(document_id) else None,
                        "doi": c.get("doi"),
                        "citation_text": str(c.get("source_title") or "Source")[:500],
                        "page_number": c.get("page_number"),
                        "exact_quote": c.get("exact_quote"),
                        "verification_status": status,
                    }
                )
            try:
                sb.table("message_citations").insert(cite_rows).execute()
            except Exception as exc:
                log_sanitized_error(logger, "Non-fatal failure storing message_citations", exc)

        session_updates: Dict[str, Any] = {"updated_at": now_iso}
        if sess.get("title") in (None, "", "New Research Session", "Research Conversation"):
            clean = re.sub(r"\s+", " ", user_message).strip()
            session_updates["title"] = (clean[:45].rstrip() + "...") if len(clean) > 48 else (clean or "Research Session")

        sb.table("chat_sessions").update(session_updates).eq("id", session_id).eq(
            "user_id", user.id
        ).execute()
        return {
            "session_id": session_id,
            "user_message_id": user_message_id,
            "assistant_message_id": created_msg_id,
        }

    def clear_chat_session_messages(self, user: AuthenticatedUser, session_id: str) -> bool:
        self.verify_chat_session_ownership(user, session_id)
        sb = self._client(user)
        sb.table("chat_messages").delete().eq("session_id", session_id).execute()
        sb.table("chat_sessions").update(
            {
                "title": "New Research Session",
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
        ).eq("id", session_id).eq("user_id", user.id).execute()
        return True

    def delete_chat_session(self, user: AuthenticatedUser, session_id: str) -> bool:
        self.verify_chat_session_ownership(user, session_id)
        sb = self._client(user)
        sb.table("chat_sessions").delete().eq("id", session_id).eq("user_id", user.id).execute()
        return True


supabase_store = SupabaseRepository()
