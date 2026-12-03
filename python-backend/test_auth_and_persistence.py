"""
Multi-User Auth, JWT Verification, Private Storage, Profile Sync, and Data Persistence Tests.
Exercises real FastAPI routers, PyJWT verification, and SupabaseRepository logic against an
in-memory RLS-aware Supabase simulator (since live cloud credentials are user-provided).
"""

import asyncio
import copy
import os
import time
import types as pytypes
import uuid
import fitz
import jwt
from httpx import ASGITransport, AsyncClient

import main as backend_main
from routers import pdf as pdf_router
from routers import research as research_router
from routers import workspace_data as ws_router
from services import chat_researcher as chat_mod
from services.auth import AuthenticatedUser, verify_supabase_jwt
from services.gemini_researcher import GeminiResearcherService
from services.rate_limiter import rate_limiter
from services.supabase_store import SupabaseRepository


USER_A = "11111111-1111-1111-1111-111111111111"
USER_B = "22222222-2222-2222-2222-222222222222"
TEST_JWT_SECRET = "test-super-secret-jwt-key-with-at-least-32-chars"


def _make_jwt(user_id: str, email: str, exp_offset: int = 3600, secret: str = TEST_JWT_SECRET) -> str:
    now = int(time.time())
    payload = {
        "sub": user_id,
        "email": email,
        "aud": "authenticated",
        "role": "authenticated",
        "iat": now,
        "exp": now + exp_offset,
        "user_metadata": {"full_name": f"User {user_id[:4]}"},
    }
    return jwt.encode(payload, secret, algorithm="HS256")


def _make_pdf_bytes(text: str = "Clinical transformer benchmark content on page one.") -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), f"Abstract\n{text}")
    data = doc.tobytes()
    doc.close()
    return data


def _make_png_bytes() -> bytes:
    # Minimal valid PNG header + IHDR chunk bytes sufficient for magic check
    return b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRfake-png-body"


class _FakeResult:
    def __init__(self, data):
        self.data = data


class _InMemorySupabaseBackend:
    """Simulates Supabase PostgreSQL tables with RLS uid filtering + Storage buckets."""

    def __init__(self):
        self.tables = {
            "profiles": [],
            "workspaces": [],
            "papers": [],
            "paper_chunks": [],
            "chat_sessions": [],
            "chat_messages": [],
            "message_citations": [],
        }
        self.storage = {}  # bucket -> {path: bytes}

    def client_for(self, user: AuthenticatedUser):
        return _FakeSupabaseClient(self, user.id)


class _FakeQuery:
    def __init__(self, db: _InMemorySupabaseBackend, table: str, uid: str):
        self.db = db
        self.table_name = table
        self.uid = uid
        self.op = "select"
        self.payload = None
        self.filters = []
        self.order_col = None
        self.order_desc = False
        self.limit_n = None

    def select(self, *_args, **_kwargs):
        self.op = "select"
        return self

    def insert(self, payload):
        self.op = "insert"
        self.payload = payload
        return self

    def update(self, payload):
        self.op = "update"
        self.payload = payload
        return self

    def upsert(self, payload, **_kwargs):
        self.op = "upsert"
        self.payload = payload
        return self

    def delete(self):
        self.op = "delete"
        return self

    def eq(self, col, val):
        self.filters.append(("eq", col, val))
        return self

    def neq(self, col, val):
        self.filters.append(("neq", col, val))
        return self

    def in_(self, col, vals):
        self.filters.append(("in", col, list(vals)))
        return self

    def order(self, col, desc=False):
        self.order_col = col
        self.order_desc = bool(desc)
        return self

    def limit(self, n: int):
        self.limit_n = n
        return self

    def _owns_row(self, row: dict) -> bool:
        if self.table_name == "profiles":
            return row.get("id") == self.uid
        if "user_id" in row:
            return row.get("user_id") == self.uid
        if self.table_name == "paper_chunks":
            owned_papers = {
                p["id"] for p in self.db.tables["papers"] if p.get("user_id") == self.uid
            }
            return row.get("paper_id") in owned_papers
        if self.table_name == "chat_messages":
            owned_sessions = {
                s["id"] for s in self.db.tables["chat_sessions"] if s.get("user_id") == self.uid
            }
            return row.get("session_id") in owned_sessions
        return True

    def _matches(self, row: dict) -> bool:
        if not self._owns_row(row):
            return False
        for kind, col, val in self.filters:
            if kind == "eq" and row.get(col) != val:
                return False
            if kind == "neq" and row.get(col) == val:
                return False
            if kind == "in" and row.get(col) not in val:
                return False
        return True

    def execute(self):
        rows = self.db.tables[self.table_name]
        now_iso = "2026-12-02T12:00:00+00:00"

        if self.op == "select":
            matched = [copy.deepcopy(r) for r in rows if self._matches(r)]
            if self.order_col:
                matched.sort(key=lambda r: str(r.get(self.order_col) or ""), reverse=self.order_desc)
            if self.limit_n is not None:
                matched = matched[: self.limit_n]
            return _FakeResult(matched)

        if self.op == "insert":
            items = self.payload if isinstance(self.payload, list) else [self.payload]
            inserted = []
            for item in items:
                row = copy.deepcopy(item)
                row.setdefault("id", str(uuid.uuid4()))
                row.setdefault("created_at", now_iso)
                row.setdefault("updated_at", now_iso)
                # Enforce unique username across all profiles
                if self.table_name == "profiles" and row.get("username"):
                    for existing in rows:
                        if existing.get("username") == row["username"] and existing.get("id") != row["id"]:
                            raise RuntimeError("duplicate key value violates unique constraint profiles_username_idx")
                rows.append(row)
                inserted.append(copy.deepcopy(row))
            return _FakeResult(inserted)

        if self.op == "upsert":
            item = copy.deepcopy(self.payload)
            item.setdefault("created_at", now_iso)
            item.setdefault("updated_at", now_iso)
            if self.table_name == "profiles" and item.get("username"):
                for existing in rows:
                    if existing.get("username") == item["username"] and existing.get("id") != item.get("id"):
                        raise RuntimeError("duplicate key value violates unique constraint profiles_username_idx")
            for idx, existing in enumerate(rows):
                if existing.get("id") == item.get("id"):
                    merged = {**existing, **item}
                    rows[idx] = merged
                    return _FakeResult([copy.deepcopy(merged)])
            rows.append(item)
            return _FakeResult([copy.deepcopy(item)])

        if self.op == "update":
            updated = []
            for idx, existing in enumerate(rows):
                if self._matches(existing):
                    if self.table_name == "profiles" and self.payload.get("username"):
                        for other in rows:
                            if (
                                other.get("username") == self.payload["username"]
                                and other.get("id") != existing.get("id")
                            ):
                                raise RuntimeError("duplicate key value violates unique constraint profiles_username_idx")
                    merged = {**existing, **copy.deepcopy(self.payload), "updated_at": now_iso}
                    rows[idx] = merged
                    updated.append(copy.deepcopy(merged))
            return _FakeResult(updated)

        if self.op == "delete":
            kept = []
            deleted = []
            for existing in rows:
                if self._matches(existing):
                    deleted.append(copy.deepcopy(existing))
                else:
                    kept.append(existing)
            self.db.tables[self.table_name] = kept
            # Cascade deletes for workspaces/papers/sessions cleanly
            if self.table_name == "papers" and deleted:
                del_ids = {d["id"] for d in deleted}
                self.db.tables["paper_chunks"] = [
                    c for c in self.db.tables["paper_chunks"] if c.get("paper_id") not in del_ids
                ]
            if self.table_name == "chat_sessions" and deleted:
                del_ids = {d["id"] for d in deleted}
                self.db.tables["chat_messages"] = [
                    m for m in self.db.tables["chat_messages"] if m.get("session_id") not in del_ids
                ]
            return _FakeResult(deleted)

        return _FakeResult([])


class _FakeStorageBucket:
    def __init__(self, db: _InMemorySupabaseBackend, bucket: str, uid: str):
        self.db = db
        self.bucket = bucket
        self.uid = uid
        db.storage.setdefault(bucket, {})

    def upload(self, path: str, data: bytes, _opts=None):
        if not path.startswith(f"{self.uid}/"):
            raise PermissionError("Storage RLS violation: folder prefix must match auth.uid()")
        self.db.storage[self.bucket][path] = bytes(data)
        return {"path": path}

    def get_public_url(self, path: str):
        return f"https://fake.supabase.co/storage/v1/object/public/{self.bucket}/{path}"

    def create_signed_url(self, path: str, expires_in: int = 3600):
        if not path.startswith(f"{self.uid}/") or path not in self.db.storage.get(self.bucket, {}):
            raise FileNotFoundError("Object not accessible")
        return {"signedURL": f"https://fake.supabase.co/storage/v1/object/sign/{self.bucket}/{path}?token=sig&exp={expires_in}"}

    def remove(self, paths):
        for p in paths:
            if p.startswith(f"{self.uid}/"):
                self.db.storage.get(self.bucket, {}).pop(p, None)
        return {"removed": paths}


class _FakeSupabaseStorage:
    def __init__(self, db: _InMemorySupabaseBackend, uid: str):
        self.db = db
        self.uid = uid

    def from_(self, bucket: str):
        return _FakeStorageBucket(self.db, bucket, self.uid)


class _FakeSupabaseClient:
    def __init__(self, db: _InMemorySupabaseBackend, uid: str):
        self.db = db
        self.uid = uid
        self.storage = _FakeSupabaseStorage(db, uid)

    def table(self, name: str):
        return _FakeQuery(self.db, name, self.uid)


async def test_jwt_verification_and_unauthenticated_401():
    rate_limiter.clear()
    old_env = {
        k: os.environ.get(k)
        for k in ("SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_JWT_SECRET")
    }
    os.environ["SUPABASE_URL"] = "https://example-project.supabase.co"
    os.environ["SUPABASE_ANON_KEY"] = "anon-test-key"
    os.environ["SUPABASE_JWT_SECRET"] = TEST_JWT_SECRET

    try:
        token_a = _make_jwt(USER_A, "alice@university.edu")
        user = verify_supabase_jwt(token_a)
        assert user.id == USER_A
        assert user.email == "alice@university.edu"

        # Expired token fails with 401
        expired_tok = _make_jwt(USER_A, "alice@university.edu", exp_offset=-60)
        expired_rejected = False
        try:
            verify_supabase_jwt(expired_tok)
        except Exception as exc:
            expired_rejected = getattr(exc, "status_code", None) == 401
        assert expired_rejected, "Expired JWT must return 401"

        # Bad signature fails with 401
        forged_tok = _make_jwt(USER_A, "alice@university.edu", secret="wrong-secret-key-at-least-32-bytes")
        forged_rejected = False
        try:
            verify_supabase_jwt(forged_tok)
        except Exception as exc:
            forged_rejected = getattr(exc, "status_code", None) == 401
        assert forged_rejected, "Forged JWT must return 401"

        # Unauthenticated HTTP requests fail with 401 across all protected routes
        transport = ASGITransport(app=backend_main.app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for method, path in [
                ("GET", "/api/profile"),
                ("PUT", "/api/profile"),
                ("GET", "/api/projects"),
                ("GET", "/api/library"),
                ("GET", "/api/chat/sessions"),
                ("GET", "/pdf/documents"),
                ("GET", "/api/research/search?q=transformers"),
                ("POST", "/api/research/chat"),
                ("GET", "/verify/doi?doi=10.1038/nature14539"),
            ]:
                r = await client.request(method, path)
                assert r.status_code == 401, f"Expected 401 on {method} {path}, got {r.status_code}"

            # Public endpoints stay accessible
            r_health = await client.get("/health")
            assert r_health.status_code == 200
            r_sources = await client.get("/api/research/sources")
            assert r_sources.status_code == 200
    finally:
        for k, v in old_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    print("[PASS] JWT HS256 verification, expiration/forgery checks, and 401 protection")


async def test_multi_user_isolation_and_full_persistence_flow():
    rate_limiter.clear()
    old_env = {
        k: os.environ.get(k)
        for k in ("SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_JWT_SECRET")
    }
    os.environ["SUPABASE_URL"] = "https://example-project.supabase.co"
    os.environ["SUPABASE_ANON_KEY"] = "anon-test-key"
    os.environ["SUPABASE_JWT_SECRET"] = TEST_JWT_SECRET

    fake_db = _InMemorySupabaseBackend()

    class _FakeEmbeddingService:
        def embed_texts(self, texts):
            return [[0.1] * 768 for _ in texts]

        def embed_query(self, _query):
            return [0.2] * 768

    fake_repo = SupabaseRepository(
        client_factory=fake_db.client_for,
        embedding_service=_FakeEmbeddingService(),
    )

    orig_ws_store = ws_router.supabase_store
    orig_pdf_store = pdf_router.supabase_store
    orig_res_store = research_router.supabase_store
    orig_chat_svc = research_router.chat_researcher

    class _FakeResp:
        def __init__(self, text: str):
            self.text = text
            self.candidates = [pytypes.SimpleNamespace(finish_reason="STOP")]

    class _FakeGenAIClient:
        def __init__(self):
            async def _gen(*, model, contents, config=None):
                return _FakeResp("Verified response synthesized with stored context.")

            self.aio = pytypes.SimpleNamespace(
                models=pytypes.SimpleNamespace(generate_content=_gen)
            )

    ws_router.supabase_store = fake_repo
    pdf_router.supabase_store = fake_repo
    research_router.supabase_store = fake_repo
    research_router.chat_researcher = chat_mod.ChatResearcherService(
        supabase_repo=fake_repo,
        ai_service=GeminiResearcherService(
            api_key="AIzaTestKey123", model_name="gemini-2.5-flash", client=_FakeGenAIClient()
        ),
    )

    tok_a = _make_jwt(USER_A, "alice@mit.edu")
    tok_b = _make_jwt(USER_B, "bob@stanford.edu")
    hdr_a = {"Authorization": f"Bearer {tok_a}"}
    hdr_b = {"Authorization": f"Bearer {tok_b}"}

    try:
        transport = ASGITransport(app=backend_main.app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Profile CRUD & username uniqueness + avatar upload
            prof_a = await client.get("/api/profile", headers=hdr_a)
            assert prof_a.status_code == 200, prof_a.text
            assert prof_a.json()["id"] == USER_A

            upd_a = await client.put(
                "/api/profile",
                headers=hdr_a,
                json={
                    "full_name": "Dr. Alice Chen",
                    "username": "alice_chen",
                    "institution": "MIT",
                    "academic_role": "Principal Investigator",
                    "primary_domain": "biotechnology",
                    "research_interests": ["CRISPR", "Genomics"],
                    "biography": "Researching gene editing delivery systems.",
                    "preferences": {"privateByDefault": True, "enforceDoiChecks": True},
                },
            )
            assert upd_a.status_code == 200, upd_a.text
            assert upd_a.json()["full_name"] == "Dr. Alice Chen"
            assert upd_a.json()["username"] == "alice_chen"
            assert upd_a.json()["research_interests"] == ["CRISPR", "Genomics"]

            # Duplicate username rejected with 409 for User B
            await client.get("/api/profile", headers=hdr_b)
            dup_b = await client.put(
                "/api/profile",
                headers=hdr_b,
                json={"username": "alice_chen"},
            )
            assert dup_b.status_code == 409, dup_b.text

            # Avatar magic-byte validation + valid PNG upload
            bad_av = await client.post(
                "/api/profile/avatar",
                headers=hdr_a,
                files={"file": ("evil.png", b"<svg>bad</svg>", "image/png")},
            )
            assert bad_av.status_code == 400
            ok_av = await client.post(
                "/api/profile/avatar",
                headers=hdr_a,
                files={"file": ("avatar.png", _make_png_bytes(), "image/png")},
            )
            assert ok_av.status_code == 200, ok_av.text
            assert f"/{USER_A}/" in ok_av.json()["avatar_url"]

            # 2. Projects CRUD + cross-user isolation
            ws_create = await client.post(
                "/api/projects",
                headers=hdr_a,
                json={"title": "CRISPR Atlas", "description": "Lit synthesis", "domain": "biotechnology"},
            )
            assert ws_create.status_code == 200, ws_create.text
            ws_id = ws_create.json()["id"]

            ws_b_list = await client.get("/api/projects", headers=hdr_b)
            assert ws_b_list.status_code == 200 and ws_b_list.json() == []
            ws_b_del = await client.delete(f"/api/projects/{ws_id}", headers=hdr_b)
            assert ws_b_del.status_code == 404

            # 3. Saved Library CRUD + reading status + isolation
            save_p = await client.post(
                "/api/library",
                headers=hdr_a,
                json={
                    "title": "CRISPR-Cas9 Genome Engineering",
                    "authors": [{"name": "Jennifer Doudna"}],
                    "publication_year": 2024,
                    "doi": "10.1000/crispr-test",
                    "domain": "biotechnology",
                },
            )
            assert save_p.status_code == 200, save_p.text
            paper_id = save_p.json()["id"]

            patch_p = await client.patch(
                f"/api/library/{paper_id}",
                headers=hdr_a,
                json={"reading_status": "reading", "notes": "Key figure 2"},
            )
            assert patch_p.status_code == 200
            assert patch_p.json()["reading_status"] == "reading"

            lib_b = await client.get("/api/library", headers=hdr_b)
            assert lib_b.status_code == 200 and lib_b.json() == []
            lib_b_patch = await client.patch(
                f"/api/library/{paper_id}",
                headers=hdr_b,
                json={"reading_status": "completed"},
            )
            assert lib_b_patch.status_code == 404

            # 4. Private PDF Upload + Signed URL + Chunk QA + Cross-user 404 + Cleanup
            pdf_res = await client.post(
                "/pdf/parse",
                headers=hdr_a,
                files={"file": ("study.pdf", _make_pdf_bytes(), "application/pdf")},
                data={"domain": "biotechnology", "workspace_id": ws_id},
            )
            assert pdf_res.status_code == 200, pdf_res.text
            doc_id = pdf_res.json()["id"]
            assert any(p.startswith(f"{USER_A}/{doc_id}/") for p in fake_db.storage["research-pdfs"])
            assert fake_db.tables["paper_chunks"]
            assert len(fake_db.tables["paper_chunks"][0]["embedding"]) == 768

            class _FailingEmbeddingService:
                def embed_texts(self, _texts):
                    raise RuntimeError("Embedding provider unavailable")

            fake_repo._embedding_service = _FailingEmbeddingService()
            upload_without_embeddings = await client.post(
                "/pdf/parse",
                headers=hdr_a,
                files={"file": ("fallback.pdf", _make_pdf_bytes(), "application/pdf")},
                data={"domain": "biotechnology", "workspace_id": ws_id},
            )
            assert upload_without_embeddings.status_code == 200
            fallback_doc_id = upload_without_embeddings.json()["id"]
            fallback_chunks = [
                chunk
                for chunk in fake_db.tables["paper_chunks"]
                if chunk["paper_id"] == fallback_doc_id
            ]
            assert fallback_chunks
            assert all(chunk["embedding"] is None for chunk in fallback_chunks)
            fake_repo._embedding_service = _FakeEmbeddingService()

            dl_a = await client.get(f"/pdf/documents/{doc_id}/download-url", headers=hdr_a)
            assert dl_a.status_code == 200
            assert "token=sig" in dl_a.json()["url"]

            # User B cannot access User A's PDF metadata, signed URL, or delete
            assert (await client.get(f"/pdf/documents/{doc_id}", headers=hdr_b)).status_code == 404
            assert (await client.get(f"/pdf/documents/{doc_id}/download-url", headers=hdr_b)).status_code == 404
            assert (await client.delete(f"/pdf/documents/{doc_id}", headers=hdr_b)).status_code == 404

            # 5. Persistent Chat Sessions + /api/research/chat saving exchanges + is_retry dedupe
            sess_res = await client.post(
                "/api/chat/sessions",
                headers=hdr_a,
                json={"title": "New Research Session", "domain": "biotechnology", "document_id": doc_id, "workspace_id": ws_id},
            )
            assert sess_res.status_code == 200, sess_res.text
            sess_id = sess_res.json()["id"]

            chat_res = await client.post(
                "/api/research/chat",
                headers=hdr_a,
                json={
                    "message": "Summarize this paper's clinical benchmark findings",
                    "domain": "biotechnology",
                    "document_id": doc_id,
                    "workspace_id": ws_id,
                    "session_id": sess_id,
                    "history": [],
                },
            )
            assert chat_res.status_code == 200, chat_res.text

            # Reloading sessions returns persisted messages in chronological order
            sessions_after = await client.get("/api/chat/sessions", headers=hdr_a)
            assert sessions_after.status_code == 200
            loaded_sess = sessions_after.json()[0]
            assert len(loaded_sess["messages"]) == 2
            assert loaded_sess["messages"][0]["sender"] == "user"
            assert loaded_sess["messages"][1]["sender"] == "assistant"
            assert loaded_sess["title"] != "New Research Session"

            # User B cannot write to or delete User A's chat session
            b_hijack = await client.post(
                "/api/research/chat",
                headers=hdr_b,
                json={"message": "Steal context", "domain": "biotechnology", "session_id": sess_id, "history": []},
            )
            assert b_hijack.status_code == 404

            await client.delete(
                f"/pdf/documents/{fallback_doc_id}",
                headers=hdr_a,
            )

            # Delete PDF cleans up both DB & private storage object
            del_pdf = await client.delete(f"/pdf/documents/{doc_id}", headers=hdr_a)
            assert del_pdf.status_code == 200
            assert not fake_db.storage["research-pdfs"]
    finally:
        ws_router.supabase_store = orig_ws_store
        pdf_router.supabase_store = orig_pdf_store
        research_router.supabase_store = orig_res_store
        research_router.chat_researcher = orig_chat_svc
        rate_limiter.clear()
        for k, v in old_env.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    print("[PASS] Multi-user RLS isolation, profile sync, private Storage PDFs, library, and chat persistence")


async def run_all():
    await test_jwt_verification_and_unauthenticated_401()
    await test_multi_user_isolation_and_full_persistence_flow()
    print("\nALL AUTH & PERSISTENCE TESTS PASSED!")


if __name__ == "__main__":
    asyncio.run(run_all())
