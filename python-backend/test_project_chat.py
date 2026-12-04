import json
import types

import pytest

from services.chat_researcher import ChatResearcherService
from services.auth import AuthenticatedUser
from services.gemini_researcher import (
    GeminiResearcherService,
    GeminiSynthesisResult,
    ResearchContext,
)
from services.models import ChatRequest, ChatResponse
from services.supabase_store import SupabaseRepository


PROJECT_ID = "11111111-1111-1111-1111-111111111111"
USER_ID = "22222222-2222-2222-2222-222222222222"


class _EmbeddingService:
    def embed_query(self, _query):
        return [0.1] * 768


def test_project_retrieval_searches_chunks_across_project_papers():
    papers = [
        {"id": "paper-a", "title": "Aurora Study"},
        {"id": "paper-b", "title": "Signal Study"},
    ]
    chunks = [
        {
            "id": "keyword-chunk",
            "paper_id": "paper-a",
            "chunk_index": 0,
            "page_number": 2,
            "section_name": "Results",
            "content": "Aurora signal was recorded during the experiment.",
        },
        {
            "id": "vector-chunk",
            "paper_id": "paper-b",
            "chunk_index": 1,
            "page_number": 4,
            "section_name": "Methods",
            "content": "A passage about a different calibration method.",
        },
    ]

    class _Query:
        def __init__(self, table_name):
            self.table_name = table_name
            self.paper_ids = None

        def select(self, *_args, **_kwargs):
            return self

        def eq(self, *_args, **_kwargs):
            return self

        def in_(self, _column, values):
            self.paper_ids = values
            return self

        def order(self, *_args, **_kwargs):
            return self

        def execute(self):
            if self.table_name == "papers":
                return types.SimpleNamespace(data=papers)
            return types.SimpleNamespace(
                data=[chunk for chunk in chunks if chunk["paper_id"] in self.paper_ids]
            )

    class _Client:
        def __init__(self):
            self.rpc_call = None

        def table(self, table_name):
            return _Query(table_name)

        def rpc(self, name, params):
            self.rpc_call = (name, params)
            return types.SimpleNamespace(
                execute=lambda: types.SimpleNamespace(
                    data=[{"id": "vector-chunk", "similarity": 0.99}]
                )
            )

    client = _Client()
    repository = SupabaseRepository(
        client_factory=lambda _user: client,
        embedding_service=_EmbeddingService(),
    )
    repository.verify_workspace_ownership = lambda _user, _project_id: {
        "title": "Project Alpha",
        "domain": "engineering",
    }

    result = repository.get_project_relevant_context(
        types.SimpleNamespace(id=USER_ID),
        PROJECT_ID,
        "Aurora signal",
        top_k=2,
    )

    assert client.rpc_call[0] == "match_paper_chunks"
    assert client.rpc_call[1]["target_workspace_id"] == PROJECT_ID
    assert result["chunks"][0]["id"] == "vector-chunk"
    assert result["chunks"][0]["paper_title"] == "Signal Study"
    assert result["citations"][0]["source_title"] == "Signal Study"
    assert result["citations"][0]["page_number"] == 4


@pytest.mark.asyncio
async def test_project_chat_uses_project_context_and_prompt_citation_labels():
    chunk = {
        "id": "chunk-1",
        "paper_id": "paper-a",
        "paper_title": "Project Paper",
        "chunk_index": 0,
        "page_number": 4,
        "section_name": "Results",
        "content": "The project paper reports a measured improvement.",
    }
    project_context = {
        "project_title": "Project Alpha",
        "domain": "engineering",
        "chunks": [chunk],
        "citations": [
            {
                "id": "cite-1",
                "paper_id": "paper-a",
                "paper_title": "Project Paper",
                "source_title": "Project Paper",
                "page_number": 4,
                "section_name": "Results",
                "exact_quote": "The project paper reports a measured improvement.",
                "verification_status": "verified_chunk",
            }
        ],
        "pages_referenced": [4],
    }

    class _Repository:
        def get_project_relevant_context(self, user, project_id, query, *_args):
            assert user.id == USER_ID
            assert project_id == PROJECT_ID
            assert query == "What improved?"
            return project_context

    class _AiService:
        def __init__(self):
            self.context = None

        async def generate_research_response(self, context):
            self.context = context
            return GeminiSynthesisResult(
                reply="The measured improvement is reported on page 4.",
                model_used="test-model",
                is_suggestion=False,
                has_medical_content=False,
            )

    class _Aggregator:
        async def search(self, **_kwargs):
            raise AssertionError("Project PDF chat must not search external papers.")

    ai_service = _AiService()
    service = ChatResearcherService(
        aggregator=_Aggregator(),
        ai_service=ai_service,
        supabase_repo=_Repository(),
    )
    response = await service.handle_chat_message(
        message="What improved?",
        project_id=PROJECT_ID,
        current_user=AuthenticatedUser(id=USER_ID, email="researcher@example.com"),
    )

    assert response.retrieval_mode == "project_documents"
    assert response.citations[0].source_title == "Project Paper"
    assert response.citations[0].page_number == 4
    prompt = GeminiResearcherService(api_key="test").build_prompt_contents(
        ai_service.context
    )
    assert "[Project Paper, p. 4]" in prompt
    assert "cite the matching source label exactly as [Paper Title, p. N]" in prompt


@pytest.mark.asyncio
async def test_chat_route_verifies_and_forwards_project_id(monkeypatch):
    from routers import research as research_router
    from services.auth import AuthenticatedUser

    verified = []
    forwarded = {}

    def verify_workspace_ownership(user, workspace_id):
        verified.append((user.id, workspace_id))
        return {"title": "Project Alpha"}

    class _ChatResearcher:
        async def handle_chat_message(self, **kwargs):
            forwarded.update(kwargs)
            return ChatResponse(reply="Project-grounded response.")

    monkeypatch.setattr(
        research_router.supabase_store,
        "verify_workspace_ownership",
        verify_workspace_ownership,
    )
    monkeypatch.setattr(research_router, "chat_researcher", _ChatResearcher())

    user = AuthenticatedUser(id=USER_ID, email="researcher@example.com")
    response = await research_router.chat_research_assistant(
        request=ChatRequest(message="Summarize project PDFs.", project_id=PROJECT_ID),
        user=user,
        _=None,
    )

    assert response.reply == "Project-grounded response."
    assert verified == [(USER_ID, PROJECT_ID)]
    assert forwarded["project_id"] == PROJECT_ID
    assert forwarded["workspace_id"] == PROJECT_ID
    assert forwarded["workspace_title"] == "Project Alpha"


@pytest.mark.asyncio
async def test_chat_stream_emits_status_tokens_and_saved_ids(monkeypatch):
    from routers import research as research_router
    from services.auth import AuthenticatedUser

    session_id = "33333333-3333-3333-3333-333333333333"

    class _ChatResearcher:
        async def handle_chat_message(self, **kwargs):
            await kwargs["status_callback"]("Searching academic databases...")
            await kwargs["token_callback"]("Hello ")
            await kwargs["token_callback"]("world.")
            return ChatResponse(reply="Hello world.")

    monkeypatch.setattr(
        research_router.supabase_store,
        "verify_chat_session_ownership",
        lambda _user, _session_id: {},
    )
    monkeypatch.setattr(
        research_router.supabase_store,
        "append_chat_exchange",
        lambda *_args: {
            "session_id": session_id,
            "user_message_id": "user-message-id",
            "assistant_message_id": "assistant-message-id",
        },
    )
    monkeypatch.setattr(research_router, "chat_researcher", _ChatResearcher())

    response = await research_router.stream_chat_research_assistant(
        request=ChatRequest(message="Hello?", session_id=session_id),
        user=AuthenticatedUser(id=USER_ID, email="researcher@example.com"),
        _=None,
    )
    chunks = [chunk async for chunk in response.body_iterator]
    stream_text = "".join(
        chunk.decode() if isinstance(chunk, bytes) else chunk for chunk in chunks
    )

    assert response.media_type == "text/event-stream"
    assert "event: status" in stream_text
    assert "event: token" in stream_text
    assert "Hello " in stream_text
    assert "event: done" in stream_text
    done_block = next(
        block for block in stream_text.strip().split("\n\n") if block.startswith("event: done")
    )
    done_data = json.loads(
        "\n".join(line[6:] for line in done_block.splitlines() if line.startswith("data:"))
    )
    assert done_data["reply"] == "Hello world."
    assert done_data["session_id"] == session_id
    assert done_data["user_message_id"] == "user-message-id"
    assert done_data["assistant_message_id"] == "assistant-message-id"


@pytest.mark.asyncio
async def test_gemini_streaming_preserves_token_boundaries_and_full_reply():
    streamed_chunks = []

    class _Models:
        async def generate_content_stream(self, **_kwargs):
            async def responses():
                yield types.SimpleNamespace(
                    text="Hello ",
                    candidates=[types.SimpleNamespace(finish_reason=None)],
                )
                yield types.SimpleNamespace(
                    text="world.",
                    candidates=[types.SimpleNamespace(finish_reason="STOP")],
                )

            return responses()

    client = types.SimpleNamespace(
        aio=types.SimpleNamespace(models=_Models())
    )
    service = GeminiResearcherService(api_key="test-key", client=client)

    async def on_token(text):
        streamed_chunks.append(text)

    result = await service.generate_research_response(
        ResearchContext(question="Say hello."),
        token_callback=on_token,
    )

    assert streamed_chunks == ["Hello ", "world."]
    assert result.reply == "Hello world."
