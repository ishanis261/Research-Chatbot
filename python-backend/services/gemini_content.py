"""Shared Google GenAI helpers for embeddings and scanned-PDF OCR."""

import os
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

from google import genai
from google.genai import types


EMBEDDING_MODEL = "gemini-embedding-001"
EMBEDDING_DIMENSION = 768
EMBEDDING_BATCH_SIZE = 32
OCR_MODEL = "gemini-2.5-flash"
OCR_TIMEOUT_MS = 15_000
OCR_MAX_OUTPUT_TOKENS = 8192
PLACEHOLDER_API_KEYS = {
    "",
    "your-gemini-api-key",
    "your_gemini_api_key",
    "changeme",
    "none",
    "null",
}


class GoogleGenAIContentService:
    def __init__(self, api_key: Optional[str] = None, client: Optional[Any] = None):
        self.api_key = (
            api_key if api_key is not None else os.getenv("GEMINI_API_KEY", "")
        ).strip()
        self._client = client

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        if self.api_key.lower() in PLACEHOLDER_API_KEYS:
            raise RuntimeError("A valid GEMINI_API_KEY is required for this operation.")
        self._client = genai.Client(
            api_key=self.api_key,
            http_options=types.HttpOptions(timeout=OCR_TIMEOUT_MS),
        )
        return self._client

    def embed_texts(self, texts: Sequence[str]) -> List[List[float]]:
        """Embed texts in bounded batches using the database's 768-value dimension."""
        vectors: List[List[float]] = []
        for start in range(0, len(texts), EMBEDDING_BATCH_SIZE):
            batch = list(texts[start : start + EMBEDDING_BATCH_SIZE])
            response = self._get_client().models.embed_content(
                model=EMBEDDING_MODEL,
                contents=batch,
                config=types.EmbedContentConfig(
                    output_dimensionality=EMBEDDING_DIMENSION
                ),
            )
            batch_embeddings = getattr(response, "embeddings", None) or []
            if len(batch_embeddings) != len(batch):
                raise ValueError("Gemini returned an incomplete embedding batch.")

            for embedding in batch_embeddings:
                values = getattr(embedding, "values", None)
                if values is None or len(values) != EMBEDDING_DIMENSION:
                    raise ValueError(
                        f"Gemini returned an embedding that is not {EMBEDDING_DIMENSION}-dimensional."
                    )
                vectors.append([float(value) for value in values])
        return vectors

    def embed_query(self, query: str) -> List[float]:
        vectors = self.embed_texts([query])
        if not vectors:
            raise ValueError("Gemini returned no embedding for the query.")
        return vectors[0]

    def extract_text_from_images(
        self, pages: Sequence[Tuple[int, bytes]]
    ) -> Dict[int, str]:
        """OCR several rendered pages in one bounded multimodal request."""
        if not pages:
            return {}

        contents: List[Any] = [
            "Transcribe all readable text from each supplied document page exactly. "
            "Do not summarize or infer missing text. For every page, return exactly "
            "one block in this format: [[PAGE_N_START]] followed by that page's text "
            "and then [[PAGE_N_END]], substituting the supplied page number for N. "
            "Return an empty block for a page with no legible text."
        ]
        for page_number, image_bytes in pages:
            contents.extend(
                [
                    f"Transcribe this as PDF page {page_number}:",
                    types.Part.from_bytes(data=image_bytes, mime_type="image/png"),
                ]
            )

        response = self._get_client().models.generate_content(
            model=OCR_MODEL,
            contents=contents,
            config=types.GenerateContentConfig(
                temperature=0,
                max_output_tokens=OCR_MAX_OUTPUT_TOKENS,
            ),
        )
        response_text = getattr(response, "text", None) or ""
        results: Dict[int, str] = {}
        for page_number, _ in pages:
            match = re.search(
                rf"\[\[PAGE_{page_number}_START\]\](.*?)"
                rf"\[\[PAGE_{page_number}_END\]\]",
                response_text,
                flags=re.IGNORECASE | re.DOTALL,
            )
            if match:
                results[page_number] = match.group(1).strip()

        if len(pages) == 1 and not results and response_text.strip():
            results[pages[0][0]] = response_text.strip()
        return results
