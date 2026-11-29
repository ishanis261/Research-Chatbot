import asyncio
import types as pytypes
from services.doc_store import document_store
from services.chat_researcher import ChatResearcherService
from services.gemini_researcher import GeminiResearcherService

async def test():
    # 1. Test doc store retrieval
    docs = document_store.get_all()
    print(f"Total stored documents: {len(docs)}")
    assert len(docs) >= 2, "Expected at least 2 seeded documents"
    
    # 2. Test Module 3 question
    ans = document_store.answer_question("doc-module-3", "What is the Cmax and AUC reported?")
    print("Answer for Cmax:")
    print(ans["answer"][:150] + "...")
    assert len(ans["citations"]) > 0
    print("Citations count:", len(ans["citations"]))
    
    # 3. Test Chat Researcher with explicit document_id and mocked Gemini client
    class _FakeResp:
        def __init__(self, text):
            self.text = text

    class _FakeClient:
        def __init__(self):
            async def _gen(*, model, contents, config=None):
                return _FakeResp("MODULE 3 uses two-compartment pharmacokinetic modeling and LC-MS/MS (Page 7).")

            self.aio = pytypes.SimpleNamespace(
                models=pytypes.SimpleNamespace(generate_content=_gen)
            )

    ai_svc = GeminiResearcherService(api_key="AIzaTest", client=_FakeClient())
    service = ChatResearcherService(ai_service=ai_svc)
    chat_resp = await service.handle_chat_message(
        "Can you summarize the methodology in MODULE 3?",
        document_id="doc-module-3"
    )
    print("\nChatbot Response for MODULE 3:")
    print(chat_resp.reply[:200] + "...")
    print("Papers count:", len(chat_resp.papers))
    print("Citations count:", len(chat_resp.citations))
    assert chat_resp.citations[0].verification_status == "verified_chunk"
    print("\nALL BACKEND DOCUMENT TESTS PASSED!")

if __name__ == "__main__":
    asyncio.run(test())
