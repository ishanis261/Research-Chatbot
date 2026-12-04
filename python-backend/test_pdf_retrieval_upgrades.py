import types

import fitz
import pytest

from services.gemini_content import (
    EMBEDDING_DIMENSION,
    EMBEDDING_MODEL,
    GoogleGenAIContentService,
)
from services.pdf_parser import AcademicPDFParser, PDFValidationError
from services.supabase_store import SupabaseRepository, _score_chunks


class _FakeModels:
    def __init__(self, *, embedding_values=None, generated_text=""):
        self.embedding_values = embedding_values
        self.generated_text = generated_text
        self.embedding_calls = []
        self.generation_calls = []

    def embed_content(self, *, model, contents, config):
        self.embedding_calls.append((model, contents, config))
        embeddings = self.embedding_values or [
            [float(index)] * EMBEDDING_DIMENSION for index, _ in enumerate(contents)
        ]
        return types.SimpleNamespace(
            embeddings=[
                types.SimpleNamespace(values=values) for values in embeddings
            ]
        )

    def generate_content(self, *, model, contents, config):
        self.generation_calls.append((model, contents, config))
        return types.SimpleNamespace(text=self.generated_text)


class _FakeEmbeddingService:
    def embed_texts(self, texts):
        return [[0.1] * EMBEDDING_DIMENSION for _ in texts]

    def embed_query(self, _query):
        return [0.2] * EMBEDDING_DIMENSION


def _image_only_pdf(page_count=1):
    document = fitz.open()
    for _ in range(page_count):
        page = document.new_page()
        page.draw_rect(fitz.Rect(20, 20, 100, 100), color=(0, 0, 0), fill=(1, 1, 1))
    content = document.tobytes()
    document.close()
    return content


def test_embeddings_use_schema_dimension_and_batched_google_sdk_calls():
    models = _FakeModels()
    service = GoogleGenAIContentService(
        client=types.SimpleNamespace(models=models)
    )

    vectors = service.embed_texts(["chunk"] * 33)

    assert len(vectors) == 33
    assert all(len(vector) == EMBEDDING_DIMENSION for vector in vectors)
    assert [len(call[1]) for call in models.embedding_calls] == [32, 1]
    assert all(call[0] == EMBEDDING_MODEL for call in models.embedding_calls)
    assert all(
        call[2].output_dimensionality == EMBEDDING_DIMENSION
        for call in models.embedding_calls
    )


def test_gemini_ocr_extracts_page_marked_text_from_rendered_pdf_pages():
    models = _FakeModels(
        generated_text="[[PAGE_1_START]]OCR extracted words[[PAGE_1_END]]"
    )
    service = GoogleGenAIContentService(
        client=types.SimpleNamespace(models=models)
    )
    parser = AcademicPDFParser(ocr_service=service)

    parsed = parser.parse_pdf_bytes(_image_only_pdf())

    assert "OCR extracted words" in parsed["chunks"][0]["content"]
    assert models.generation_calls[0][0] == "gemini-2.5-flash"


def test_unreadable_scan_returns_clear_validation_error():
    class _EmptyOCR:
        def extract_text_from_images(self, _pages):
            return {1: ""}

    with pytest.raises(PDFValidationError, match="unreadable scan"):
        AcademicPDFParser(ocr_service=_EmptyOCR()).parse_pdf_bytes(
            _image_only_pdf()
        )


def test_scanned_pdf_ocr_is_capped_to_five_pages():
    class _CappedOCR:
        def __init__(self):
            self.page_numbers = []

        def extract_text_from_images(self, pages):
            self.page_numbers = [page_number for page_number, _ in pages]
            return {
                page_number: f"Recognized text from page {page_number}."
                for page_number, _ in pages
            }

    ocr = _CappedOCR()
    parsed = AcademicPDFParser(ocr_service=ocr).parse_pdf_bytes(
        _image_only_pdf(page_count=7)
    )

    assert ocr.page_numbers == [1, 2, 3, 4, 5]
    assert parsed["pages"] == 7


def test_hybrid_retrieval_scopes_rpc_to_selected_paper_and_reranks():
    paper_id = "11111111-1111-1111-1111-111111111111"
    chunks = [
        {
            "id": "keyword-chunk",
            "chunk_index": 0,
            "page_number": 1,
            "section_name": "Results",
            "content": "Aurora observation confirms the experimental result.",
        },
        {
            "id": "vector-chunk",
            "chunk_index": 1,
            "page_number": 2,
            "section_name": "Methods",
            "content": "A passage about an unrelated calibration protocol.",
        },
    ]

    class _Query:
        def __init__(self):
            self.filters = []

        def select(self, *_args, **_kwargs):
            return self

        def eq(self, column, value):
            self.filters.append((column, value))
            return self

        def order(self, *_args, **_kwargs):
            return self

        def execute(self):
            return types.SimpleNamespace(data=chunks)

    class _Client:
        def __init__(self):
            self.rpc_call = None

        def table(self, _name):
            return _Query()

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
        embedding_service=_FakeEmbeddingService(),
    )
    repository._get_owned_paper_row = lambda _user, _doc_id: {
        "id": paper_id,
        "user_id": "user-1",
        "title": "Test PDF",
        "authors": [],
        "parsed_metadata": {},
        "domain": "computer_science_ai",
    }

    result = repository.get_relevant_context(
        types.SimpleNamespace(id="user-1"),
        paper_id,
        "Aurora observation",
        top_k=2,
    )

    assert client.rpc_call[0] == "match_paper_chunks"
    assert client.rpc_call[1]["target_paper_id"] == paper_id
    assert result["chunks"][0]["id"] == "vector-chunk"
    assert result["citations"][0]["page_number"] == 2


@pytest.mark.parametrize("rpc_behavior", ["error", "empty"])
def test_keyword_retrieval_remains_available_when_vector_rpc_fails_or_has_no_matches(
    rpc_behavior,
):
    paper_id = "11111111-1111-1111-1111-111111111111"
    chunks = [
        {
            "id": "keyword-chunk",
            "chunk_index": 0,
            "page_number": 3,
            "section_name": "Results",
            "content": "Aurora observation confirms the result.",
        }
    ]

    class _Query:
        def select(self, *_args, **_kwargs):
            return self

        def eq(self, *_args, **_kwargs):
            return self

        def order(self, *_args, **_kwargs):
            return self

        def execute(self):
            return types.SimpleNamespace(data=chunks)

    class _Client:
        def table(self, _name):
            return _Query()

        def rpc(self, *_args, **_kwargs):
            if rpc_behavior == "error":
                raise RuntimeError("RPC unavailable")
            return types.SimpleNamespace(
                execute=lambda: types.SimpleNamespace(data=[])
            )

    repository = SupabaseRepository(
        client_factory=lambda _user: _Client(),
        embedding_service=_FakeEmbeddingService(),
    )
    repository._get_owned_paper_row = lambda _user, _doc_id: {
        "id": paper_id,
        "user_id": "user-1",
        "title": "Test PDF",
        "authors": [],
        "parsed_metadata": {},
        "domain": "computer_science_ai",
    }

    result = repository.get_relevant_context(
        types.SimpleNamespace(id="user-1"),
        paper_id,
        "Aurora observation",
    )

    assert result["chunks"][0]["id"] == "keyword-chunk"
    assert _score_chunks(chunks, "Aurora observation")[0]["id"] == "keyword-chunk"
