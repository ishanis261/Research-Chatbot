import { ChatMessage, ChatSession, ResearchDomain } from './types';

const STORAGE_KEY = 'researchmind.chat.sessions.v1';
const ACTIVE_SESSION_KEY = 'researchmind.chat.active_session.v1';
const MAX_SESSIONS = 30;
const MAX_MESSAGES_PER_SESSION = 100;

export function generateSessionTitle(firstQuery: string): string {
  const cleaned = firstQuery.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Research Session';
  if (cleaned.length <= 48) return cleaned;
  return cleaned.slice(0, 45).trimEnd() + '...';
}

export function createNewSession(
  domain: ResearchDomain = 'computer_science_ai',
  documentId = 'all',
  workspaceId: string | null = null
): ChatSession {
  const now = new Date().toISOString();
  return {
    id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: 'New Research Session',
    domain,
    document_id: documentId,
    workspace_id: workspaceId,
    messages: [],
    created_at: now,
    updated_at: now,
  };
}

function sanitizeStoredMessage(msg: ChatMessage): ChatMessage {
  return {
    id: msg.id,
    session_id: msg.session_id,
    sender: msg.sender,
    content: msg.content,
    timestamp: msg.timestamp,
    is_suggestion: msg.is_suggestion,
    has_medical_content: msg.has_medical_content,
    citations: msg.citations,
    papers: msg.papers,
    sources: msg.sources,
    followups: msg.followups,
    retrieval_mode: msg.retrieval_mode,
    model_used: msg.model_used,
    finish_reason: msg.finish_reason,
    is_complete: msg.is_complete,
    continuation_count: msg.continuation_count,
    document_id: msg.document_id,
    document_title: msg.document_title,
    workspace_id: msg.workspace_id,
    filters_detected: msg.filters_detected,
    domain: msg.domain,
  };
}

export function loadChatSessions(): ChatSession[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is ChatSession => Boolean(s && typeof s.id === 'string'))
      .map((s) => ({
        ...s,
        domain: s.domain || 'computer_science_ai',
        document_id: s.document_id || 'all',
        messages: Array.isArray(s.messages) ? s.messages : [],
      }))
      .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  } catch {
    return [];
  }
}

export function saveChatSessions(sessions: ChatSession[]): void {
  if (typeof window === 'undefined') return;
  try {
    const bounded = sessions
      .slice(0, MAX_SESSIONS)
      .map((s) => ({
        ...s,
        messages: s.messages.slice(-MAX_MESSAGES_PER_SESSION).map(sanitizeStoredMessage),
      }));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota issues safely without breaking chat UX
  }
}

export function loadActiveSessionId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_SESSION_KEY);
  } catch {
    return null;
  }
}

export function saveActiveSessionId(sessionId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_SESSION_KEY, sessionId);
  } catch {
    // Ignore storage issues safely
  }
}

export function clearStoredChatSessions(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // Ignore storage issues safely
  }
}
