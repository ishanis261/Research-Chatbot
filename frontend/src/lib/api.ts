import { createClient } from './supabase/client';
import {
  ChatSession,
  Paper,
  ProjectWorkspace,
  ResearchDomain,
  SearchBackendResponse,
  UploadedDoc,
  UserProfile,
  VerifiedCitation,
} from './types';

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

async function getAccessToken(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const supabase = createClient();
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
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
  const { timeoutMs = DEFAULT_API_TIMEOUT_MS, signal: externalSignal, headers, ...fetchInit } =
    init || {};

  const token = await getAccessToken();
  const mergedHeaders = new Headers(headers || {});
  if (token && !mergedHeaders.has('Authorization')) {
    mergedHeaders.set('Authorization', `Bearer ${token}`);
  }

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

  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  let res: Response;
  try {
    res = await fetch(url, {
      ...fetchInit,
      headers: mergedHeaders,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new ApiError(
        `Request timed out after ${Math.round(timeoutMs / 1000)}s while waiting for ResearchMind backend. Please retry.`,
        408,
        url
      );
    }
    const detail = err instanceof Error ? err.message : 'Network request failed';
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
    const msg = await parseErrorMessage(res, 'Request failed');
    if (res.status === 401 && typeof window !== 'undefined') {
      const currentPath = window.location.pathname;
      if (currentPath !== '/login' && currentPath !== '/register') {
        window.location.href = `/login?redirectTo=${encodeURIComponent(currentPath)}`;
      }
    }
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

// -----------------------------------------------------------------------------
// Profile Management API
// -----------------------------------------------------------------------------
export async function fetchUserProfileApi(): Promise<UserProfile> {
  return apiFetch<UserProfile>('/api/profile');
}

export async function updateUserProfileApi(
  payload: Partial<UserProfile>
): Promise<UserProfile> {
  return apiFetch<UserProfile>('/api/profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function uploadProfileAvatarApi(file: File): Promise<UserProfile> {
  const formData = new FormData();
  formData.append('file', file);
  return apiFetch<UserProfile>('/api/profile/avatar', {
    method: 'POST',
    body: formData,
  });
}

// -----------------------------------------------------------------------------
// Workspaces / Projects API
// -----------------------------------------------------------------------------
export async function listProjectsApi(): Promise<ProjectWorkspace[]> {
  return apiFetch<ProjectWorkspace[]>('/api/projects');
}

export async function createProjectApi(payload: {
  title: string;
  description?: string;
  domain: ResearchDomain | string;
  is_private: boolean;
}): Promise<ProjectWorkspace> {
  return apiFetch<ProjectWorkspace>('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateProjectApi(
  workspaceId: string,
  payload: Partial<Pick<ProjectWorkspace, 'title' | 'description' | 'domain' | 'is_private'>>
): Promise<ProjectWorkspace> {
  return apiFetch<ProjectWorkspace>(
    `/api/projects/${encodeURIComponent(workspaceId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteProjectApi(
  workspaceId: string
): Promise<{ status: string; id: string }> {
  return apiFetch<{ status: string; id: string }>(
    `/api/projects/${encodeURIComponent(workspaceId)}`,
    { method: 'DELETE' }
  );
}

// -----------------------------------------------------------------------------
// Saved Library API
// -----------------------------------------------------------------------------
export async function listLibraryPapersApi(): Promise<Paper[]> {
  const raw = await apiFetch<Record<string, unknown>[]>('/api/library');
  return Array.isArray(raw) ? raw.map(normalizePaper) : [];
}

export async function savePaperToLibraryApi(paper: Paper): Promise<Paper> {
  const raw = await apiFetch<Record<string, unknown>>('/api/library', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(paper),
  });
  return normalizePaper(raw);
}

export async function updateLibraryPaperApi(
  paperId: string,
  payload: {
    reading_status?: 'to_read' | 'reading' | 'completed';
    notes?: string;
    is_saved?: boolean;
  }
): Promise<Paper> {
  const raw = await apiFetch<Record<string, unknown>>(
    `/api/library/${encodeURIComponent(paperId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  return normalizePaper(raw);
}

export async function removeLibraryPaperApi(
  paperId: string
): Promise<{ status: string; id: string }> {
  return apiFetch<{ status: string; id: string }>(
    `/api/library/${encodeURIComponent(paperId)}`,
    { method: 'DELETE' }
  );
}

// -----------------------------------------------------------------------------
// Persistent Chat Sessions API
// -----------------------------------------------------------------------------
export async function listChatSessionsApi(): Promise<ChatSession[]> {
  return apiFetch<ChatSession[]>('/api/chat/sessions');
}

export async function createChatSessionApi(payload: {
  title?: string;
  domain: ResearchDomain | string;
  document_id?: string | null;
  workspace_id?: string | null;
}): Promise<ChatSession> {
  return apiFetch<ChatSession>('/api/chat/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function updateChatSessionApi(
  sessionId: string,
  payload: Partial<Pick<ChatSession, 'title' | 'domain' | 'document_id' | 'workspace_id'>>
): Promise<ChatSession> {
  return apiFetch<ChatSession>(
    `/api/chat/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function clearChatSessionMessagesApi(
  sessionId: string
): Promise<{ status: string; id: string }> {
  return apiFetch<{ status: string; id: string }>(
    `/api/chat/sessions/${encodeURIComponent(sessionId)}/messages`,
    { method: 'DELETE' }
  );
}

export async function deleteChatSessionApi(
  sessionId: string
): Promise<{ status: string; id: string }> {
  return apiFetch<{ status: string; id: string }>(
    `/api/chat/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' }
  );
}

// -----------------------------------------------------------------------------
// Chat & Research API
// -----------------------------------------------------------------------------
export interface ChatHistoryEntry {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ChatQueryPayload {
  message: string;
  domain?: ResearchDomain | string;
  document_id?: string | null;
  project_id?: string | null;
  workspace_id?: string | null;
  workspace_title?: string | null;
  session_id?: string | null;
  is_retry?: boolean;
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

export interface ChatStreamResult extends ChatQueryResponse {
  session_id: string | null;
  user_message_id: string | null;
  assistant_message_id: string | null;
}

export interface ChatStreamCallbacks {
  onStatus: (message: string) => void;
  onToken: (text: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeChatResponse(raw: Record<string, unknown>): ChatQueryResponse {
  if (typeof raw.reply !== 'string') {
    throw new ApiError('Chat response did not contain a valid reply.');
  }
  return {
    reply: raw.reply,
    papers: Array.isArray(raw.papers)
      ? raw.papers.filter(isRecord).map(normalizePaper)
      : [],
    citations: Array.isArray(raw.citations)
      ? raw.citations.filter(isRecord) as unknown as VerifiedCitation[]
      : [],
    sources: Array.isArray(raw.sources)
      ? raw.sources.filter(isRecord)
      : [],
    followups: Array.isArray(raw.followups)
      ? raw.followups.filter((value): value is string => typeof value === 'string')
      : [],
    has_medical_content: Boolean(raw.has_medical_content),
    is_suggestion: Boolean(raw.is_suggestion),
    retrieval_mode: typeof raw.retrieval_mode === 'string' ? raw.retrieval_mode : null,
    model_used: typeof raw.model_used === 'string' ? raw.model_used : null,
    finish_reason: typeof raw.finish_reason === 'string' ? raw.finish_reason : null,
    is_complete: typeof raw.is_complete === 'boolean' ? raw.is_complete : true,
    continuation_count:
      typeof raw.continuation_count === 'number' ? raw.continuation_count : 0,
    filters_detected: isRecord(raw.filters_detected) ? raw.filters_detected : {},
  };
}

export async function sendChatQuery(
  payload: ChatQueryPayload,
  signal?: AbortSignal
): Promise<ChatQueryResponse> {
  const raw = await apiFetch<Record<string, unknown>>('/api/research/chat', {
    method: 'POST',
    timeoutMs: CHAT_API_TIMEOUT_MS,
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: payload.message,
      domain: payload.domain || 'computer_science_ai',
      document_id: payload.document_id ?? null,
      project_id: payload.project_id ?? null,
      workspace_id: payload.workspace_id ?? null,
      workspace_title: payload.workspace_title ?? null,
      session_id: payload.session_id ?? null,
      is_retry: Boolean(payload.is_retry),
      history: payload.history ?? [],
    }),
  });

  return normalizeChatResponse(raw);
}

export async function streamChatQuery(
  payload: ChatQueryPayload,
  callbacks: ChatStreamCallbacks,
  signal?: AbortSignal
): Promise<ChatStreamResult> {
  const url = `${API_BASE_URL}/api/research/chat/stream`;
  const token = await getAccessToken();
  const headers = new Headers({
    Accept: 'text/event-stream',
    'Content-Type': 'application/json',
  });
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, CHAT_API_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        message: payload.message,
        domain: payload.domain || 'computer_science_ai',
        document_id: payload.document_id ?? null,
        project_id: payload.project_id ?? null,
        workspace_id: payload.workspace_id ?? null,
        workspace_title: payload.workspace_title ?? null,
        session_id: payload.session_id ?? null,
        is_retry: Boolean(payload.is_retry),
        history: payload.history ?? [],
      }),
    });

    if (!response.ok) {
      const message = await parseErrorMessage(response, 'Chat stream request failed');
      if (response.status === 401 && typeof window !== 'undefined') {
        const currentPath = window.location.pathname;
        if (currentPath !== '/login' && currentPath !== '/register') {
          window.location.href = `/login?redirectTo=${encodeURIComponent(currentPath)}`;
        }
      }
      throw new ApiError(message, response.status, url);
    }

    if (!response.headers.get('content-type')?.includes('text/event-stream')) {
      throw new ApiError('Chat stream endpoint did not return an event stream.', response.status, url);
    }
    if (!response.body) {
      throw new ApiError('Chat stream response did not include a readable body.', response.status, url);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result: ChatStreamResult | null = null;
    const dispatchEvent = (block: string) => {
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length === 0) return;

      let data: unknown;
      try {
        data = JSON.parse(dataLines.join('\n'));
      } catch {
        throw new ApiError('Chat stream returned malformed event data.', 0, url);
      }
      if (!isRecord(data)) {
        throw new ApiError('Chat stream returned an invalid event payload.', 0, url);
      }

      if (eventName === 'status' && typeof data.message === 'string') {
        callbacks.onStatus(data.message);
      } else if (eventName === 'token' && typeof data.text === 'string') {
        callbacks.onToken(data.text);
      } else if (eventName === 'error') {
        throw new ApiError(
          typeof data.message === 'string' ? data.message : 'Chat streaming failed.',
          typeof data.status === 'number' ? data.status : 0,
          url
        );
      } else if (eventName === 'done') {
        const normalized = normalizeChatResponse(data);
        result = {
          ...normalized,
          session_id: typeof data.session_id === 'string' ? data.session_id : null,
          user_message_id:
            typeof data.user_message_id === 'string' ? data.user_message_id : null,
          assistant_message_id:
            typeof data.assistant_message_id === 'string'
              ? data.assistant_message_id
              : null,
        };
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let boundary = /\r?\n\r?\n/.exec(buffer);
        while (boundary) {
          const block = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          dispatchEvent(block);
          boundary = /\r?\n\r?\n/.exec(buffer);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) dispatchEvent(buffer);
    } finally {
      reader.releaseLock();
    }

    if (!result) {
      throw new ApiError('Chat stream ended before the final response event.', 0, url);
    }
    return result;
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof ApiError) throw error;
    if (timedOut) {
      throw new ApiError(
        `Request timed out after ${Math.round(CHAT_API_TIMEOUT_MS / 1000)}s while waiting for ResearchMind backend. Please retry.`,
        408,
        url
      );
    }
    const detail = error instanceof Error ? error.message : 'Network request failed';
    throw new ApiError(`Unable to read ResearchMind chat stream: ${detail}`, 0, url);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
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

// -----------------------------------------------------------------------------
// PDF Upload & Document API
// -----------------------------------------------------------------------------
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

export async function getDocumentDownloadUrlApi(
  docId: string
): Promise<{ url: string; expires_in: number }> {
  return apiFetch<{ url: string; expires_in: number }>(
    `/pdf/documents/${encodeURIComponent(docId)}/download-url`
  );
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
