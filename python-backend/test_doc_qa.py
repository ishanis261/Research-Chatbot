from types import SimpleNamespace

from httpx import ASGITransport, AsyncClient

import main as backend_main
from routers import pdf as pdf_router
from services.auth import AuthenticatedUser, get_current_user
from services.chat_researcher import ChatResearcherService
from services.gemini_researcher import GeminiResearcherService


class FakeDocumentRepository:
    def __init__(self):
        self.calls = []

    def get_relevant_context(self, user, doc_id, query, top_k, max_total_chars):
        self.calls.append((user.id, doc_id, query, top_k, max_total_chars))
        document = {
            "id": doc_id,
            "filename": "clinical_study.pdf",
            "title": "Clinical Pharmacology Study",
            "author": "Research Group",
            "domain": "medical_healthcare",
            "pages": 12,
            "executive_summary": "A study of pharmacokinetic outcomes.",
        }
        excerpt = "Mean Cmax was 142.6 ng/mL at Tmax 1.75 hours."
        return {
            "document": document,
            "document_title": document["title"],
            "chunks": [
                {
                    "chunk_index": 0,
                    "page_number": 7,
                    "section_name": "Results",
                    "content": excerpt,
                }
            ],
            "citations": [
                {
                    "id": "pdf-cite-0",
                    "source_title": "Clinical Pharmacology Study (Page 7)",
                    "page_number": 7,
                    "section_name": "Results",
                    "exact_quote": excerpt,
                    "verification_status": "verified_chunk",
                }
            ],
            "pages_referenced": [7],
        }


class FakeGeminiClient:
    def __init__(self):
        self.prompts = []

        async def generate_content(*, model, contents, config=None):
            self.prompts.append(contents)
            return SimpleNamespace(
                text="Mean Cmax was 142.6 ng/mL (Clinical Pharmacology Study, page 7)."
            )

        self.aio = SimpleNamespace(
            models=SimpleNamespace(generate_content=generate_content)
        )


async def test_document_qa_uses_authenticated_supabase_context_and_gemini():
    repository = FakeDocumentRepository()
    gemini_client = FakeGeminiClient()
    service = ChatResearcherService(
        ai_service=GeminiResearcherService(api_key="AIzaTest", client=gemini_client),
        supabase_repo=repository,
    )
    user = AuthenticatedUser(
        id="00000000-0000-0000-0000-000000000001",
        email="researcher@example.com",
    )

    response = await service.handle_chat_message(
        "What Cmax was reported?",
        domain="medical_healthcare",
        document_id="paper-123",
        current_user=user,
    )

    assert repository.calls == [(user.id, "paper-123", "What Cmax was reported?", 5, 6000)]
    assert response.retrieval_mode == "pdf_document"
    assert response.citations[0].page_number == 7
    assert "Mean Cmax was 142.6 ng/mL" in response.reply
    assert "Mean Cmax was 142.6 ng/mL" in gemini_client.prompts[0]


async def test_pdf_ask_endpoint_uses_gemini_chat_response():
    original_service = pdf_router.document_chat_researcher
    user = AuthenticatedUser(
        id="00000000-0000-0000-0000-000000000002",
        email="pdf-endpoint@example.com",
    )
    pdf_router.document_chat_researcher = ChatResearcherService(
        ai_service=GeminiResearcherService(
            api_key="AIzaTest", client=FakeGeminiClient()
        ),
        supabase_repo=FakeDocumentRepository(),
    )
    backend_main.app.dependency_overrides[get_current_user] = lambda: user
    try:
        async with AsyncClient(
            transport=ASGITransport(app=backend_main.app),
            base_url="http://test",
        ) as client:
            response = await client.post(
                "/pdf/documents/paper-123/ask",
                json={"question": "What Cmax was reported?"},
            )

        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["answer"].startswith("Mean Cmax was 142.6")
        assert payload["document_id"] == "paper-123"
        assert payload["document_title"] == "Clinical Pharmacology Study"
        assert payload["pages_referenced"] == [7]
        assert payload["citations"][0]["page_number"] == 7
    finally:
        backend_main.app.dependency_overrides.pop(get_current_user, None)
        pdf_router.document_chat_researcher = original_service
