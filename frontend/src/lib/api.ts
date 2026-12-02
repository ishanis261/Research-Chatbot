import {
  Paper,
  ResearchDomain,
  SearchBackendResponse,
  UploadedDoc,
  VerifiedCitation,
} from './types';
import { supabase } from './supabase-browser';

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_FASTAPI_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:8000'
).replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;
  endpoint: string;

  constructor(message: string, status = 0, endpoint = '') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.endpoint = endpoint;
  }
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === 'string' && data.detail.trim()) {
      return data.detail;
    }
    if (Array.isArray(data?.detail) && data.detail.length > 0) {
      return data.detail
        .map((item: { msg?: string }) => item.msg || JSON.stringify(item))
        .join('; ');
    }
    if (typeof data?.message === 'string' && data.message.trim()) {
      return data.message;
    }
  } catch {
    // Ignore non-JSON error body
  }
  return `${fallback} (HTTP ${res.status})`;
}

const DEFAULT_API_TIMEOUT_MS = 45000;
const CHAT_API_TIMEOUT_MS = 240000;
const PDF_API_TIMEOUT_MS = 120000;

interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
}

async function apiFetch<T>(path: string, init?: ApiFetchOptions): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  const { timeoutMs = DEFAULT_API_TIMEOUT_MS, signal: externalSignal, ...fetchInit } = init || {};
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const authHeaders = new Headers(fetchInit.headers || undefined);
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (accessToken) authHeaders.set('Authorization', `Bearer ${accessToken}`);
  }

  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
      : null;

  let res: Response;
  try {
    res = await fetch(url, { ...fetchInit, signal: controller.signal, headers: authHeaders });
  } catch (err) {
    if (timedOut) {
      throw new ApiError(
        `Request timed out after ${Math.round(timeoutMs / 1000)}s while waiting for ResearchMind backend. Please retry.`,
        408,
        url
      );
    }
    const detail =
      err instanceof Error ? err.message : 'Network request failed';
    throw new ApiError(
      `Unable to reach ResearchMind backend (${API_BASE_URL}): ${detail}`,
      0,
      url
    );
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  if (!res.ok) {
    const msg = await parseErrorMessage(res, `Request failed`);
    throw new ApiError(msg, res.status, url);
  }

  return (await res.json()) as T;
}

export function normalizePaper(raw: Record<string, unknown>): Paper {
  const p = raw as unknown as Paper & { journal?: string | null };
  return {
    ...p,
    journal_or_conference: p.journal_or_conference ?? p.journal ?? null,
    authors: Array.isArray(p.authors) ? p.authors : [],
    is_open_access: Boolean(p.is_open_access),
  };
}

export function normalizeUploadedDoc(raw: Record<string, unknown>): UploadedDoc {
  const d = raw as unknown as UploadedDoc & {
    chunks?: unknown[];
  };
  const resolvedPages =
    typeof d.pages === 'number'
      ? d.pages
      : typeof d.total_pages === 'number'
        ? d.total_pages
        : 0;
  const resolvedChunks =
    typeof d.chunk_count === 'number'
      ? d.chunk_count
      : typeof d.chunks_count === 'number'
        ? d.chunks_count
        : Array.isArray(d.chunks)
          ? d.chunks.length
          : 0;
  const resolvedTitle = d.inferred_title || d.title || d.filename;

  return {
    ...d,
    pages: resolvedPages,
    total_pages: resolvedPages,
    chunk_count: resolvedChunks,
    chunks_count: resolvedChunks,
    inferred_title: resolvedTitle,
    title: d.title || resolvedTitle,
    sections_extracted: Array.isArray(d.sections_extracted)
      ? d.sections_extracted
      : Array.isArray(d.section_breakdown)
        ? d.section_breakdown.map((s) => s.title)
        : [],
  };
}

export interface ChatHistoryEntry {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ChatQueryPayload {
  message: string;
  domain?: ResearchDomain | string;
  document_id?: string | null;
  workspace_id?: string | null;
  workspace_title?: string | null;
  history?: ChatHistoryEntry[];
}

export interface ChatQueryResponse {
  reply: string;
  papers: Paper[];
  citations: VerifiedCitation[];
  sources: Record<string, unknown>[];
  followups: string[];
  has_medical_content: boolean;
  is_suggestion: boolean;
  retrieval_mode?: string | null;
  model_used?: string | null;
  finish_reason?: string | null;
  is_complete?: boolean;
  continuation_count?: number;
  filters_detected: Record<string, unknown>;
}

export async function sendChatQuery(
  payload: ChatQueryPayload
): Promise<ChatQueryResponse> {
  const raw = await apiFetch<{
    reply: string;
    papers?: Record<string, unknown>[];
    citations?: VerifiedCitation[];
    sources?: Record<string, unknown>[];
    followups?: string[];
    has_medical_content?: boolean;
    is_suggestion?: boolean;
    retrieval_mode?: string | null;
    model_used?: string | null;
    finish_reason?: string | null;
    is_complete?: boolean;
    continuation_count?: number;
    filters_detected?: Record<string, unknown>;
  }>('/api/research/chat', {
    method: 'POST',
    timeoutMs: CHAT_API_TIMEOUT_MS,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: payload.message,
      domain: payload.domain || 'computer_science_ai',
      document_id: payload.document_id ?? null,
      workspace_id: payload.workspace_id ?? null,
      workspace_title: payload.workspace_title ?? null,
      history: payload.history ?? [],
    }),
  });

  return {
    reply: raw.reply,
    papers: Array.isArray(raw.papers) ? raw.papers.map(normalizePaper) : [],
    citations: Array.isArray(raw.citations) ? raw.citations : [],
    sources: Array.isArray(raw.sources) ? raw.sources : [],
    followups: Array.isArray(raw.followups) ? raw.followups : [],
    has_medical_content: Boolean(raw.has_medical_content),
    is_suggestion: Boolean(raw.is_suggestion),
    retrieval_mode: raw.retrieval_mode ?? null,
    model_used: raw.model_used ?? null,
    finish_reason: raw.finish_reason ?? null,
    is_complete: raw.is_complete ?? true,
    continuation_count: raw.continuation_count ?? 0,
    filters_detected: raw.filters_detected || {},
  };
}

export async function searchResearchPapers(
  params: URLSearchParams
): Promise<SearchBackendResponse> {
  const raw = await apiFetch<{
    query: string;
    domain?: string | null;
    total_results: number;
    page: number;
    limit: number;
    sources_contacted: string[];
    source_errors: Record<string, string>;
    results?: Record<string, unknown>[];
  }>(`/api/research/search?${params.toString()}`);

  return {
    ...raw,
    results: Array.isArray(raw.results) ? raw.results.map(normalizePaper) : [],
  };
}

export async function listDocuments(workspaceId?: string): Promise<UploadedDoc[]> {
  const qs = workspaceId ? `?workspace_id=${encodeURIComponent(workspaceId)}` : '';
  const raw = await apiFetch<Record<string, unknown>[]>(`/pdf/documents${qs}`);
  return Array.isArray(raw) ? raw.map(normalizeUploadedDoc) : [];
}

export async function uploadPdfDocument(
  file: File,
  workspaceId?: string,
  domain?: ResearchDomain | string
): Promise<UploadedDoc> {
  const formData = new FormData();
  formData.append('file', file);
  if (workspaceId) {
    formData.append('workspace_id', workspaceId);
  }
  if (domain) {
    formData.append('domain', domain);
  }

  const raw = await apiFetch<Record<string, unknown>>('/pdf/parse', {
    method: 'POST',
    timeoutMs: PDF_API_TIMEOUT_MS,
    body: formData,
  });

  return normalizeUploadedDoc(raw);
}

export async function deleteDocument(
  docId: string
): Promise<{ status: string; id: string }> {
  return apiFetch<{ status: string; id: string }>(
    `/pdf/documents/${encodeURIComponent(docId)}`,
    { method: 'DELETE' }
  );
}

export interface DocumentAskResponse {
  answer: string;
  citations: VerifiedCitation[];
  followups: string[];
  document_title?: string;
  document_id?: string;
  pages_referenced?: number[];
}

export async function askDocumentQuestion(
  docId: string,
  question: string
): Promise<DocumentAskResponse> {
  return apiFetch<DocumentAskResponse>(
    `/pdf/documents/${encodeURIComponent(docId)}/ask`,
    {
      method: 'POST',
      timeoutMs: PDF_API_TIMEOUT_MS,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
    }
  );
}
