"""
Chat Researcher Service for ResearchMind AI.
Orchestrates:
1. Natural-language intent & filter extraction (year, author, topic, related work)
2. Selective multi-source scholarly retrieval via AcademicAggregator
3. Grounded uploaded PDF chunk retrieval via the authenticated Supabase repository
4. Real AI synthesis via GeminiResearcherService (google-genai)
"""

import asyncio
import re
from typing import Any, Awaitable, Callable, Dict, List, Optional

from fastapi import HTTPException

from services.aggregator import AcademicAggregator
from services.auth import AuthenticatedUser
from services.gemini_researcher import (
    GeminiResearcherService,
    ResearchContext,
    GeminiSynthesisResult,
)
from services.models import Author, ChatCitation, ChatResponse, NormalizedPaper
from services.supabase_store import SupabaseRepository, supabase_store as default_supabase_store


class DocumentNotFoundError(Exception):
    """Raised when a caller requests a document_id that does not exist."""

class ProjectNotFoundError(Exception):
    """Raised when a caller requests a project that does not exist or is not owned."""


RETRIEVAL_CUE_PATTERNS = [
    r"\b(?:find|search|look\s+up|list|show\s+me|give\s+me|recommend|retrieve)\s+(?:the\s+)?(?:recent|latest|top|best|key)?\s*(?:papers|studies|articles|publications|literature|research)\b",
    r"\b(?:papers|studies|articles|publications)\s+(?:on|about|regarding|for|by|supporting|contradicting)\b",
    r"\bwhat\s+does\s+(?:recent|current|latest)?\s*research\s+say\b",
    r"\b(?:latest|recent)\s+(?:developments|advances|findings|studies|evidence|research)\b",
    r"\b(?:compare|synthesize|review)\s+(?:recent\s+)?(?:studies|papers|literature)\b",
    r"\bidentify\s+research\s+gaps\b",
    r"\bresearch\s+gaps\s+(?:in|on|for)\b",
    r"\bstudies\s+(?:supporting|showing|evaluating|comparing)\b",
    r"\bclinical\s+trials?\s+(?:on|for|in)\b",
    r"\bmeta-analysis\b",
    r"\bsystematic\s+review\b",
]

CONCEPTUAL_EXCLUSION_PATTERNS = [
    r"^(?:explain|define|describe|what\s+is|what\s+are|how\s+does|difference\s+between|what\s+is\s+the\s+difference\s+between)\b",
    r"\bexplain\s+(?:this|that|it|the\s+concept)\s+simply\b",
]

GREETING_PATTERN = re.compile(
    r"^\s*(?:(?:hi|hello|hey|good\s+(?:morning|afternoon|evening))"
    r"(?:\s+there)?[!,. ]*)+$",
    re.IGNORECASE,
)
CAPABILITY_PATTERN = re.compile(
    r"^\s*(?:(?:hi|hello|hey)[,!. ]+)?"
    r"(?:what\s+can\s+you\s+do|what\s+can\s+you\s+help\s+me\s+with|"
    r"how\s+can\s+you\s+help(?:\s+me)?|what\s+are\s+you\s+for)"
    r"[?!.\s]*$",
    re.IGNORECASE,
)
OFF_TOPIC_PATTERNS = [
    r"\b(?:recipe|recipes|cook(?:ing)?|bake|baking|ingredients|dinner|lunch|"
    r"breakfast|celebrity|gossip|dating|tell\s+me\s+a\s+joke|"
    r"how\s+was\s+your\s+day|how\s+are\s+you|i(?:'m| am)\s+bored|"
    r"what\s+should\s+i\s+(?:eat|wear|watch))\b",
]
EXPLICIT_RECIPE_REQUEST_PATTERN = re.compile(
    r"\b(?:give|make|write|share|need|want)\s+(?:me\s+)?(?:a\s+)?recipes?\b|"
    r"\bhow\s+to\s+(?:cook|bake)\b",
    re.IGNORECASE,
)
ACADEMIC_SCOPE_PATTERN = re.compile(
    r"\b(?:academic|research|scientific|science|scholarly|literature|"
    r"study|studies|paper|papers|publication|publications|peer.reviewed|"
    r"journal|evidence|experiment|experimental|hypothesis|methodology|"
    r"method|methods|findings|results|clinical|trial|trials|biomedical|"
    r"medical|healthcare|medicine|biology|biological|biotechnology|"
    r"agriculture|engineering|physics|chemistry|mathematics|statistics|"
    r"environment|environmental|climate|psychology|sociology|humanities|"
    r"history|linguistics|economics|political\s+science|education|"
    r"computer\s+science|programming|software|algorithm|algorithms|"
    r"natural\s+language\s+processing|nlp|computer\s+vision|robotics|"
    r"cybersecurity|cryptography|database|distributed\s+systems|"
    r"artificial\s+intelligence|machine\s+learning|deep\s+learning|"
    r"neural\s+network|transformer|attention|backpropagation|"
    r"gradient\s+descent|fourier|regression|classification|"
    r"reinforcement\s+learning|quantum|photosynthesis|data\s+analysis|"
    r"statistical|cancer|vaccine|disease|diagnosis|treatment|"
    r"drug|protein|gene|genome|cell|ecosystem|renewable\s+energy|"
    r"social\s+science|capitalism|inequality|policy|llm|ai)\b",
    re.IGNORECASE,
)
DOCUMENT_FOLLOWUP_PATTERN = re.compile(
    r"\b(?:this|that|it|the\s+(?:paper|document|pdf|study)|"
    r"first|second|third|above|uploaded)\b",
    re.IGNORECASE,
)
DOCUMENT_QUESTION_PATTERN = re.compile(
    r"^\s*(?:what|who|when|where|why|how|explain|summari[sz]e|compare|"
    r"describe|define|list|identify|tell\s+me|give\s+me)\b",
    re.IGNORECASE,
)
SEARCH_QUERY_STOPWORDS = {
    "a", "about", "after", "all", "an", "and", "are", "as", "at", "be",
    "best", "between", "can", "could", "describe", "does", "explain", "find",
    "for", "from", "give", "how", "in", "is", "it", "latest", "me",
    "more", "most", "my", "of", "on", "or", "paper", "papers", "please",
    "published", "recent", "research", "show", "some", "study", "studies",
    "tell", "the", "to", "top", "what", "when", "where", "which", "who",
    "why", "with", "would", "you",
}


class ChatResearcherService:
    def __init__(
        self,
        aggregator: Optional[AcademicAggregator] = None,
        ai_service: Optional[GeminiResearcherService] = None,
        supabase_repo: Optional[SupabaseRepository] = None,
    ):
        self.aggregator = aggregator or AcademicAggregator()
        self.ai_service = ai_service or GeminiResearcherService()
        self.supabase_repo = supabase_repo or default_supabase_store

    @staticmethod
    def _is_off_topic_or_gibberish(message: str) -> bool:
        text = message.strip()
        is_explicitly_off_topic = any(
            re.search(pattern, text, re.IGNORECASE) for pattern in OFF_TOPIC_PATTERNS
        )
        if is_explicitly_off_topic and (
            EXPLICIT_RECIPE_REQUEST_PATTERN.search(text)
            or not ACADEMIC_SCOPE_PATTERN.search(text)
        ):
            return True

        words = re.findall(r"[a-z]+", text.lower())
        if not words:
            return True
        if re.search(r"(.)\1{4,}", text.lower()):
            return True
        if re.search(r"(?:asdf|qwer|zxcv|hjkl|poiuy|lkjh|mnbv)", text.lower()):
            return True
        long_words = [word for word in words if len(word) >= 5]
        if long_words and sum(not re.search(r"[aeiou]", word) for word in long_words) >= max(
            1, (len(long_words) + 1) // 2
        ):
            return True
        return False

    @staticmethod
    def _distill_search_query(query: str) -> str:
        """Removes conversational framing and generic search words before retrieval."""
        distilled = re.sub(r"\b(?:can|could)\s+you\s+", "", query, flags=re.IGNORECASE)
        distilled = re.sub(
            r"\b(?:please|tell\s+me\s+about|what\s+is\s+the\s+best|"
            r"what\s+are\s+the\s+best|what\s+is|what\s+are|"
            r"give\s+me|show\s+me|find\s+me|search\s+for|"
            r"papers?\s+(?:on|about)|studies?\s+(?:on|about)|"
            r"research\s+(?:on|about)|literature\s+(?:on|about))\b",
            " ",
            distilled,
            flags=re.IGNORECASE,
        )
        tokens = re.findall(r"[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*", distilled)
        clean_tokens = [
            token for token in tokens if token.lower() not in SEARCH_QUERY_STOPWORDS
        ]
        return " ".join(clean_tokens).strip() or query.strip()

    @staticmethod
    def _filter_relevant_papers(
        papers: List[NormalizedPaper], query: str
    ) -> List[NormalizedPaper]:
        terms = [
            term.lower()
            for term in re.findall(r"[A-Za-z0-9]+", query)
            if len(term) > 1 and term.lower() not in SEARCH_QUERY_STOPWORDS
        ]
        if not terms:
            return []

        relevant: List[NormalizedPaper] = []
        for paper in papers:
            title = paper.title.lower()
            abstract = (paper.abstract or "").lower()
            authors = " ".join(author.name for author in paper.authors).lower()
            title_matches = sum(
                bool(re.search(rf"\b{re.escape(term)}s?\b", title)) for term in terms
            )
            combined = f"{title} {abstract} {authors}"
            matched_terms = sum(
                bool(re.search(rf"\b{re.escape(term)}s?\b", combined))
                for term in terms
            )
            minimum_title_matches = 1 if len(terms) <= 2 else 2
            if (
                title_matches >= minimum_title_matches
                or matched_terms / len(terms) >= 0.25
            ):
                relevant.append(paper)
        return relevant

    @staticmethod
    def _scope_response_kind(
        message: str,
        history: List[Dict[str, str]],
        has_document_context: bool,
    ) -> Optional[str]:
        if GREETING_PATTERN.fullmatch(message) or CAPABILITY_PATTERN.fullmatch(message):
            return "capability"
        if ChatResearcherService._is_off_topic_or_gibberish(message):
            return "boundary"

        history_text = " ".join(
            turn.get("content", "") for turn in history[-6:] if turn.get("content")
        )
        if ACADEMIC_SCOPE_PATTERN.search(message) or ACADEMIC_SCOPE_PATTERN.search(history_text):
            return None
        if has_document_context and (
            DOCUMENT_FOLLOWUP_PATTERN.search(message)
            or DOCUMENT_QUESTION_PATTERN.search(message)
        ):
            return None
        return "boundary"

    def parse_intent_and_filters(self, prompt: str) -> Dict[str, Any]:
        """
        Extracts year, author, title/topic, and related paper cues from prompt.
        """
        text = prompt.strip()
        filters: Dict[str, Any] = {
            "query": text,
            "year_from": None,
            "year_to": None,
            "author": None,
            "related_to": None,
            "is_related_query": False,
        }

        # 1. Detect Year Ranges: e.g. "between 2019 and 2024", "from 2020 to 2023", "2020-2024"
        range_match = re.search(
            r"\b(?:between|from)?\s*(\d{4})\s*(?:and|to|-)\s*(\d{4})\b",
            text,
            re.IGNORECASE,
        )
        if range_match:
            y1 = int(range_match.group(1))
            y2 = int(range_match.group(2))
            filters["year_from"] = min(y1, y2)
            filters["year_to"] = max(y1, y2)
            text = re.sub(
                r"\b(?:between|from)?\s*\d{4}\s*(?:and|to|-)\s*\d{4}\b",
                "",
                text,
                flags=re.IGNORECASE,
            )
        else:
            single_year_match = re.search(
                r"\b(?:in|from|since|after|of|year)\s+(\d{4})\b",
                text,
                re.IGNORECASE,
            )
            if single_year_match:
                y = int(single_year_match.group(1))
                filters["year_from"] = y
                filters["year_to"] = y
                text = re.sub(
                    r"\b(?:in|from|since|after|of|year)\s+\d{4}\b",
                    "",
                    text,
                    flags=re.IGNORECASE,
                )
            else:
                stand_alone_year = re.search(r"\b(19[7-9]\d|20[0-2]\d)\b", text)
                if stand_alone_year:
                    y = int(stand_alone_year.group(1))
                    filters["year_from"] = y
                    filters["year_to"] = y
                    text = re.sub(r"\b(19[7-9]\d|20[0-2]\d)\b", "", text)

        if re.search(r"\b(recent|latest|newest|current)\b", text, re.IGNORECASE):
            if not filters["year_from"]:
                filters["year_from"] = 2022
                filters["year_to"] = 2026
            text = re.sub(
                r"\b(recent|latest|newest|current)\b", "", text, flags=re.IGNORECASE
            )

        # 2. Detect Author
        author_match = re.search(
            r"\b(?:written\s+by|papers\s+by|by\s+author|by)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b",
            text,
        )
        if author_match:
            author_candidate = author_match.group(1).strip()
            stopwords = {
                "ai",
                "deep",
                "machine",
                "neural",
                "nature",
                "science",
                "arxiv",
                "transformers",
            }
            if author_candidate.lower() not in stopwords:
                filters["author"] = author_candidate
                text = re.sub(
                    r"\b(?:written\s+by|papers\s+by|by\s+author|by)\s+"
                    + re.escape(author_candidate)
                    + r"\b",
                    "",
                    text,
                )
        else:
            auth_explicit = re.search(
                r"\bauthor:\s*([A-Za-z\s]+?)(?:$|\s+(?:in|from|about|on|with))",
                text,
                re.IGNORECASE,
            )
            if auth_explicit:
                filters["author"] = auth_explicit.group(1).strip()
                text = re.sub(
                    r"\bauthor:\s*[A-Za-z\s]+?(?:$|\s+(?:in|from|about|on|with))",
                    "",
                    text,
                    flags=re.IGNORECASE,
                )

        # 3. Detect "related to"
        related_match = re.search(
            r"\b(?:related\s+to|similar\s+to|citing)\s+[\"']?([^\"'\n\.,;]+?)[\"']?(?:$|\s+(?:in|from|by))",
            text,
            re.IGNORECASE,
        )
        if related_match:
            filters["related_to"] = related_match.group(1).strip()
            filters["is_related_query"] = True

        # 4. Clean query
        cleaned = text.strip()
        prefixes_to_strip = [
            r"^(?:can\s+you\s+)?(?:please\s+)?(?:give\s+me|find|show\s+me|search|look\s+up|what\s+are\s+some|get\s+me|list)\s+(?:the\s+)?(?:best\s+)?(?:papers|research|articles|studies|publications)?\s*(?:on|about|regarding|for)?\s*",
            r"^(?:papers|articles|studies)\s+(?:on|about|for)?\s*",
            r"^(?:i\s+want\s+to\s+see|i\s+need|looking\s+for)\s+(?:papers|articles|research)?\s*(?:on|about)?\s*",
        ]
        for p in prefixes_to_strip:
            cleaned = re.sub(p, "", cleaned, flags=re.IGNORECASE).strip()

        if not cleaned and filters["author"]:
            cleaned = filters["author"]
        elif not cleaned and filters["related_to"]:
            cleaned = filters["related_to"]
        elif not cleaned:
            cleaned = prompt.strip()

        search_query = cleaned
        if filters["author"] and filters["author"].lower() not in search_query.lower():
            search_query = f"{search_query} {filters['author']}"

        filters["clean_query"] = self._distill_search_query(search_query)
        return filters

    def should_retrieve_literature(
        self, message: str, filters: Dict[str, Any]
    ) -> bool:
        """
        Determines whether the prompt requires live academic paper retrieval
        versus general conceptual/methodological AI assistance.
        """
        if (
            filters.get("year_from")
            or filters.get("year_to")
            or filters.get("author")
            or filters.get("is_related_query")
        ):
            return True

        q_lower = message.strip().lower()
        for pattern in RETRIEVAL_CUE_PATTERNS:
            if re.search(pattern, q_lower):
                return True

        # If it clearly looks like a conceptual explanation without literature cues, skip API search
        for pattern in CONCEPTUAL_EXCLUSION_PATTERNS:
            if re.search(pattern, q_lower):
                return False

        return False

    def _build_paper_citations_and_sources(
        self, papers: List[NormalizedPaper]
    ) -> tuple[List[ChatCitation], List[Dict[str, Any]]]:
        citations: List[ChatCitation] = []
        sources: List[Dict[str, Any]] = []

        for idx, p in enumerate(papers[:5]):
            author_names = ", ".join(a.name for a in p.authors[:2])
            if len(p.authors) > 2:
                author_names += " et al."

            citations.append(
                ChatCitation(
                    id=f"cite-{idx + 1}",
                    doi=p.doi,
                    source_title=f"{p.title} ({author_names or 'Authors n.d.'}, {p.publication_year or 'n.d.'})",
                    authors=author_names or None,
                    year=p.publication_year,
                    exact_quote=(
                        p.abstract[:180].rstrip() + "..."
                        if p.abstract
                        else f"Publication indexed in {p.source}."
                    ),
                    verification_status="verified_doi" if p.doi else "verified_openalex",
                )
            )
            sources.append(
                {
                    "type": "scholarly_paper",
                    "id": p.id,
                    "title": p.title,
                    "authors": [a.name for a in p.authors],
                    "publication_year": p.publication_year,
                    "doi": p.doi,
                    "source": p.source,
                    "abstract": p.abstract,
                    "url": p.url,
                    "open_access_pdf": p.open_access_pdf,
                    "is_peer_reviewed": p.is_peer_reviewed,
                }
            )

        return citations, sources

    async def handle_chat_message(
        self,
        message: str,
        domain: str = "computer_science_ai",
        document_id: Optional[str] = None,
        history: Optional[List[Dict[str, str]]] = None,
        workspace_id: Optional[str] = None,
        workspace_title: Optional[str] = None,
        current_user: Optional[AuthenticatedUser] = None,
        project_id: Optional[str] = None,
        status_callback: Optional[Callable[[str], Awaitable[None]]] = None,
        token_callback: Optional[Callable[[str], Awaitable[None]]] = None,
    ) -> ChatResponse:
        """
        Coordinates research inquiry:
        1. If document_id is explicitly selected, retrieves relevant PDF chunks and grounds Gemini in them
           through the authenticated Supabase repository.
        2. Otherwise, checks whether scholarly retrieval is warranted; if so, fetches deduplicated papers via AcademicAggregator.
        3. Generates the final academic answer via GeminiResearcherService.
        """
        clean_history = history or []
        scope_result = self._scope_response_kind(
            message,
            clean_history,
            bool(
                (document_id and document_id.strip())
                or (project_id and project_id.strip())
            ),
        )
        if scope_result == "capability":
            return ChatResponse(
                reply=(
                    "ResearchMind AI helps with academic research questions, scientific "
                    "literature, and uploaded research PDFs across its supported domains. "
                    "Ask a research question or select/upload a PDF and ask about its contents."
                ),
                retrieval_mode="general_knowledge",
            )
        if scope_result == "boundary":
            return ChatResponse(
                reply=(
                    "ResearchMind AI only handles academic research, scientific literature, "
                    "and uploaded research documents across its supported domains, so I "
                    "can’t help with unrelated requests. Please ask a research question."
                ),
                retrieval_mode="general_knowledge",
            )

        # --- Branch 1: Selected Uploaded PDF Document ---
        if document_id and document_id.strip():
            if current_user is None:
                raise HTTPException(
                    status_code=401,
                    detail="Authentication is required to access uploaded documents.",
                )
            if status_callback:
                await status_callback("Searching uploaded PDFs...")
            target_doc_id = document_id.strip()
            try:
                doc_ctx = await asyncio.to_thread(
                    self.supabase_repo.get_relevant_context,
                    current_user,
                    target_doc_id,
                    message,
                    5,
                    6000,
                )
            except HTTPException as exc:
                if exc.status_code == 404:
                    raise DocumentNotFoundError(
                        f"Uploaded document '{target_doc_id}' was not found."
                    ) from exc
                raise
            if not doc_ctx:
                raise DocumentNotFoundError(
                    f"Uploaded document '{target_doc_id}' was not found."
                )

            target_doc = doc_ctx["document"]
            doc_title = doc_ctx["document_title"]
            chunks = doc_ctx["chunks"]
            raw_citations = doc_ctx["citations"]

            citations = [
                ChatCitation(
                    id=c["id"],
                    source_title=c["source_title"],
                    page_number=c.get("page_number"),
                    section_name=c.get("section_name"),
                    exact_quote=c.get("exact_quote"),
                    verification_status=c.get("verification_status", "verified_chunk"),
                )
                for c in raw_citations
            ]

            sources = [
                {
                    "type": "uploaded_pdf",
                    "document_id": target_doc["id"],
                    "document_name": target_doc.get("filename"),
                    "document_title": doc_title,
                    "page_number": c.get("page_number"),
                    "section": c.get("section_name"),
                    "excerpt": c.get("exact_quote"),
                }
                for c in raw_citations
            ]

            doc_paper = NormalizedPaper(
                id=target_doc["id"],
                title=doc_title,
                authors=[Author(name=target_doc.get("author", "Researcher"))],
                publication_year=None,
                journal="Uploaded Research Workspace Document",
                abstract=(target_doc.get("executive_summary") or "")[:300] or None,
                has_abstract=bool(target_doc.get("executive_summary")),
                citation_count=None,
                is_open_access=True,
                source="UploadedDoc",
                domain=target_doc.get("domain", domain),
                is_peer_reviewed=None,
                verification_status="verified_chunk",
                url=None,
            )

            filters_detected: Dict[str, Any] = {
                "document_mode": True,
                "document_id": target_doc["id"],
                "document_title": doc_title,
                "pages_referenced": doc_ctx["pages_referenced"],
            }

            ai_ctx = ResearchContext(
                question=message,
                domain=target_doc.get("domain") or domain,
                history=clean_history,
                document=target_doc,
                document_chunks=chunks,
                workspace_id=workspace_id,
                workspace_title=workspace_title,
                retrieval_mode="pdf_document",
                filters_detected=filters_detected,
            )
            if status_callback:
                await status_callback("Synthesizing response...")
            synthesis = await self._generate_response(ai_ctx, token_callback)

            return ChatResponse(
                reply=synthesis.reply,
                papers=[doc_paper],
                citations=citations,
                sources=sources,
                followups=synthesis.followups,
                has_medical_content=synthesis.has_medical_content,
                is_suggestion=synthesis.is_suggestion,
                retrieval_mode="pdf_document",
                model_used=synthesis.model_used,
                finish_reason=synthesis.finish_reason,
                is_complete=synthesis.is_complete,
                continuation_count=synthesis.continuation_count,
                filters_detected=filters_detected,
            )

        # --- Branch 2: All uploaded PDFs in an authenticated project ---
        if project_id and project_id.strip():
            if current_user is None:
                raise ProjectNotFoundError("Project retrieval requires an authenticated user.")
            if status_callback:
                await status_callback("Searching uploaded PDFs...")
            target_project_id = project_id.strip()
            try:
                project_ctx = await asyncio.to_thread(
                    self.supabase_repo.get_project_relevant_context,
                    current_user,
                    target_project_id,
                    message,
                    5,
                    6000,
                )
            except HTTPException as exc:
                if exc.status_code == 404:
                    raise ProjectNotFoundError(
                        f"Project '{target_project_id}' was not found."
                    ) from exc
                raise

            chunks = project_ctx["chunks"]
            citations = [
                ChatCitation(
                    id=c["id"],
                    source_title=c["source_title"],
                    page_number=c.get("page_number"),
                    section_name=c.get("section_name"),
                    exact_quote=c.get("exact_quote"),
                    verification_status=c.get("verification_status", "verified_chunk"),
                )
                for c in project_ctx["citations"]
            ]
            sources = [
                {
                    "type": "uploaded_pdf",
                    "document_id": c.get("paper_id"),
                    "document_title": c.get("paper_title"),
                    "page_number": c.get("page_number"),
                    "section": c.get("section_name"),
                    "excerpt": c.get("exact_quote"),
                }
                for c in project_ctx["citations"]
            ]
            project_title = project_ctx["project_title"]
            filters_detected = {
                "project_document_mode": True,
                "project_id": target_project_id,
                "project_title": project_title,
                "pages_referenced": project_ctx["pages_referenced"],
            }
            ai_ctx = ResearchContext(
                question=message,
                domain=project_ctx.get("domain") or domain,
                history=clean_history,
                document_chunks=chunks,
                project_title=project_title,
                workspace_id=target_project_id,
                workspace_title=project_title,
                retrieval_mode="project_documents",
                filters_detected=filters_detected,
            )
            if status_callback:
                await status_callback("Synthesizing response...")
            synthesis = await self._generate_response(ai_ctx, token_callback)
            return ChatResponse(
                reply=synthesis.reply,
                citations=citations,
                sources=sources,
                followups=synthesis.followups,
                has_medical_content=synthesis.has_medical_content,
                is_suggestion=synthesis.is_suggestion,
                retrieval_mode="project_documents",
                model_used=synthesis.model_used,
                finish_reason=synthesis.finish_reason,
                is_complete=synthesis.is_complete,
                continuation_count=synthesis.continuation_count,
                filters_detected=filters_detected,
            )

        # --- Branch 2: Literature Retrieval vs. General Academic Assistance ---
        filters = self.parse_intent_and_filters(message)
        needs_retrieval = self.should_retrieve_literature(message, filters)

        papers: List[NormalizedPaper] = []
        sources_contacted: List[str] = []
        source_errors: Dict[str, str] = {}
        retrieval_mode = "general_knowledge"

        if needs_retrieval:
            if status_callback:
                await status_callback("Searching academic databases...")
            clean_query = filters["clean_query"]
            search_res = await self.aggregator.search(
                query=clean_query,
                domain=domain,
                year_from=filters["year_from"],
                year_to=filters["year_to"],
                limit=5,
                sort_by="relevance",
            )
            papers = self._filter_relevant_papers(
                search_res.results, clean_query
            )[:5]
            sources_contacted = search_res.sources_contacted
            source_errors = search_res.source_errors

            if not papers and (filters["year_from"] or filters["author"]):
                broader_query = (
                    clean_query.split()[0] if clean_query.split() else message.strip()
                )
                fallback_res = await self.aggregator.search(
                    query=broader_query,
                    domain=domain,
                    limit=5,
                    sort_by="relevance",
                )
                papers = self._filter_relevant_papers(
                    fallback_res.results, clean_query
                )[:5]
                if not sources_contacted:
                    sources_contacted = fallback_res.sources_contacted

            retrieval_mode = (
                "literature_search" if papers else "literature_search_empty"
            )

        citations, sources = self._build_paper_citations_and_sources(papers)

        ai_ctx = ResearchContext(
            question=message,
            domain=domain,
            history=clean_history,
            papers=papers,
            workspace_id=workspace_id,
            workspace_title=workspace_title,
            retrieval_mode=retrieval_mode,
            filters_detected=filters,
            sources_contacted=sources_contacted,
            source_errors=source_errors,
        )
        if status_callback:
            await status_callback("Synthesizing response...")
        synthesis = await self._generate_response(ai_ctx, token_callback)

        return ChatResponse(
            reply=synthesis.reply,
            papers=papers[:4],
            citations=citations,
            sources=sources,
            followups=synthesis.followups,
            has_medical_content=synthesis.has_medical_content,
            is_suggestion=synthesis.is_suggestion,
            retrieval_mode=retrieval_mode,
            model_used=synthesis.model_used,
            finish_reason=synthesis.finish_reason,
            is_complete=synthesis.is_complete,
            continuation_count=synthesis.continuation_count,
            filters_detected=filters,
        )

    async def _generate_response(
        self,
        context: ResearchContext,
        token_callback: Optional[Callable[[str], Awaitable[None]]],
    ) -> GeminiSynthesisResult:
        if token_callback:
            return await self.ai_service.generate_research_response(
                context, token_callback=token_callback
            )
        return await self.ai_service.generate_research_response(context)
