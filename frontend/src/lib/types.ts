export type ResearchDomain =
  | 'engineering'
  | 'medical_healthcare'
  | 'biotechnology'
  | 'computer_science_ai'
  | 'agriculture'
  | 'science_environment'
  | 'social_sciences_humanities';

export interface DomainMeta {
  id: ResearchDomain;
  label: string;
  shortLabel: string;
  description: string;
  iconName: string;
  badgeBg: string;
  badgeText: string;
  accentColor: string;
  isClinical?: boolean;
}

export interface Author {
  name: string;
  affiliation?: string;
  orcid?: string;
}

export interface Paper {
  id: string;
  title: string;
  authors: Author[];
  publication_year?: number | null;
  publication_date?: string | null;
  journal_or_conference?: string | null;
  publisher?: string | null;
  doi?: string | null;
  arxiv_id?: string | null;
  pubmed_id?: string | null;
  openalex_id?: string | null;
  abstract?: string | null;
  has_abstract?: boolean;
  citation_count?: number | null;
  is_open_access: boolean;
  open_access_pdf?: string | null;
  domain?: ResearchDomain | string | null;
  tags?: string[];
  is_saved?: boolean;
  reading_status?: 'to_read' | 'reading' | 'completed';
  notes?: string;
  created_at?: string;
  source?: string;
  is_peer_reviewed?: boolean | null;
  verification_status?: string;
  url?: string | null;
}

export interface VerifiedCitation {
  id: string;
  doi?: string;
  source_title: string;
  authors?: string;
  year?: number;
  page_number?: number;
  section_name?: string;
  exact_quote?: string;
  verification_status: 'verified_doi' | 'verified_chunk' | 'external_openalex' | 'unverified';
}

export interface ChatMessage {
  id: string;
  session_id?: string;
  sender: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  is_suggestion?: boolean;
  has_medical_content?: boolean;
  citations?: VerifiedCitation[];
  papers?: Paper[];
  sources?: Record<string, unknown>[];
  followups?: string[];
  retrieval_mode?: string | null;
  model_used?: string | null;
  finish_reason?: string | null;
  is_complete?: boolean;
  continuation_count?: number;
  document_id?: string | null;
  document_title?: string | null;
  workspace_id?: string | null;
  filters_detected?: Record<string, unknown>;
  domain?: ResearchDomain;
  agent_role?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  domain: ResearchDomain;
  document_id: string;
  workspace_id?: string | null;
  messages: ChatMessage[];
  created_at: string;
  updated_at: string;
}

export interface ProjectWorkspace {
  id: string;
  title: string;
  description: string;
  domain: ResearchDomain;
  is_private: boolean;
  paper_count: number;
  citation_count: number;
  created_at: string;
  updated_at: string;
  tags: string[];
}

export interface UserPreferences {
  privateByDefault: boolean;
  enforceDoiChecks: boolean;
}

export interface UserProfile {
  id: string;
  full_name: string;
  username?: string;
  email: string;
  institution: string;
  primary_domain: ResearchDomain;
  role: string;
  academic_role?: string;
  avatar_url?: string | null;
  research_interests?: string[];
  biography?: string;
  preferences?: UserPreferences;
  private_by_default?: boolean;
  enforce_doi_checks?: boolean;
}

export interface DocumentSection {
  section_key: string;
  title: string;
  page_number: number;
  preview: string;
}

export interface UploadedDoc {
  id: string;
  filename: string;
  size_bytes: number;
  upload_timestamp: string;
  status: 'uploading' | 'parsing' | 'indexed' | 'failed';
  pages: number;
  total_pages?: number;
  sections_extracted: string[];
  chunk_count: number;
  chunks_count?: number;
  domain: ResearchDomain;
  inferred_title?: string;
  title?: string;
  author?: string;
  workspace_id?: string;
  is_private?: boolean;
  executive_summary?: string;
  key_methodology?: string;
  main_findings?: string;
  key_takeaways?: string[];
  section_breakdown?: DocumentSection[];
  suggested_questions?: string[];
}

export interface SearchBackendResponse {
  query: string;
  domain?: string | null;
  total_results: number;
  page: number;
  limit: number;
  sources_contacted: string[];
  source_errors: Record<string, string>;
  results: Paper[];
}
