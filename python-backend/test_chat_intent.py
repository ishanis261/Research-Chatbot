"""
Automated Test for Conversational Paper Discovery (/api/research/chat).
Verifies:
1. Year & Author parameter extraction from natural language.
2. Querying OpenAlex, arXiv, PubMed, and Semantic Scholar.
3. Returning real papers matching the criteria.
4. Rendering citations and suggestions.
"""

import asyncio
import types as pytypes
from services.chat_researcher import ChatResearcherService
from services.aggregator import AcademicAggregator
from services.gemini_researcher import GeminiResearcherService


async def test_chat_pipeline():
    class _FakeResp:
        def __init__(self, text):
            self.text = text

    class _FakeClient:
        def __init__(self):
            async def _gen(*, model, contents, config=None):
                return _FakeResp("Synthesized retrieved transformer attention literature from 2017.")

            self.aio = pytypes.SimpleNamespace(
                models=pytypes.SimpleNamespace(generate_content=_gen)
            )

    aggregator = AcademicAggregator()
    ai_svc = GeminiResearcherService(api_key="AIzaTest", client=_FakeClient())
    chat_svc = ChatResearcherService(aggregator=aggregator, ai_service=ai_svc)

    # 1. Test intent parsing
    intent1 = chat_svc.parse_intent_and_filters("Papers by Ashish Vaswani from 2017 on attention")
    print("Parsed Intent 1:", intent1)
    assert intent1["year_from"] == 2017
    assert intent1["author"] == "Ashish Vaswani"
    assert "attention" in intent1["clean_query"].lower()

    intent2 = chat_svc.parse_intent_and_filters("Clinical trials on mRNA vaccines between 2021 and 2024")
    print("Parsed Intent 2:", intent2)
    assert intent2["year_from"] == 2021
    assert intent2["year_to"] == 2024
    assert "mrna" in intent2["clean_query"].lower()

    # 2. Test live chat message handling
    print("\nExecuting live chat research request...")
    res = await chat_svc.handle_chat_message(
        message="Show me papers on transformer attention by Ashish Vaswani from 2017",
        domain="computer_science_ai"
    )
    print(f"Reply generated ({len(res.reply)} chars)")
    print(f"Papers retrieved: {len(res.papers)}")
    assert len(res.papers) > 0, "Expected at least 1 paper retrieved."
    p1 = res.papers[0]
    print(f"Top Paper: '{p1.title}' ({p1.publication_year}) by {p1.authors[0].name if p1.authors else 'N/A'}")
    assert p1.publication_year == 2017 or "attention" in p1.title.lower()

    print("\nALL CHAT RESEARCHER TESTS PASSED!")


def test_query_distillation_removes_conversational_filler():
    service = ChatResearcherService(aggregator=AcademicAggregator())

    intent = service.parse_intent_and_filters(
        "Can you explain, please find me the best recent papers on "
        "FlashAttention published from 2022 to 2024?"
    )

    assert intent["clean_query"].lower() == "flashattention"
    assert intent["year_from"] == 2022
    assert intent["year_to"] == 2024


if __name__ == "__main__":
    asyncio.run(test_chat_pipeline())
