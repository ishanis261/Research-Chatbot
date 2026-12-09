'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import {
  Send,
  Sparkles,
  CheckCircle2,
  Bot,
  Trash2,
  BookOpen,
  Filter,
  FileText,
  X,
  ArrowRight,
  AlertCircle,
  Plus,
  History,
  Minimize2,
  Maximize2,
  RefreshCw,
  FolderKanban,
  MessageSquarePlus,
  StopCircle,
} from 'lucide-react';
import {
  ChatMessage,
  ChatSession,
  Paper,
  ProjectWorkspace,
  ResearchDomain,
  UploadedDoc,
} from '@/lib/types';
import { DOMAIN_LIST, RESEARCH_DOMAINS } from '@/lib/domains';
import {
  ChatHistoryEntry,
  ChatQueryResponse,
  ChatStreamResult,
  clearChatSessionMessagesApi,
  createChatSessionApi,
  deleteChatSessionApi,
  listChatSessionsApi,
  listDocuments,
  listProjectsApi,
  sendChatQuery,
  streamChatQuery,
  updateChatSessionApi,
} from '@/lib/api';
import {
  clearStoredChatSessions,
  createNewSession,
  generateSessionTitle,
  loadActiveSessionId,
  loadChatSessions,
  saveActiveSessionId,
  saveChatSessions,
} from '@/lib/chat-sessions';
import { useAuthProfile } from '@/components/auth/AuthProfileProvider';
import { MarkdownRenderer } from './MarkdownRenderer';
import { VerifiedCitationPill } from '@/components/academic/VerifiedCitationPill';
import { PaperCard } from '@/components/academic/PaperCard';
import { PaperDetailModal } from '@/components/academic/PaperDetailModal';
import { ClinicalDisclaimerBanner } from '@/components/academic/ClinicalDisclaimerBanner';
import { SuggestionBadge } from '@/components/academic/SuggestionBadge';
import { Button } from '@/components/ui/Button';

const SESSIONS_SYNC_EVENT = 'researchmind:sessions-updated';

const EXAMPLE_PROMPTS = [
  {
    title: 'Concept & Follow-up',
    query: 'Explain machine learning clearly with key paradigms.',
    domain: 'computer_science_ai' as ResearchDomain,
  },
  {
    title: 'Literature Retrieval',
    query: 'Find recent papers on generative diffusion models from 2022 to 2025',
    domain: 'computer_science_ai' as ResearchDomain,
  },
  {
    title: 'Clinical Trial Evidence',
    query: 'Give me clinical trial papers on mRNA vaccines between 2021 and 2024',
    domain: 'medical_healthcare' as ResearchDomain,
  },
  {
    title: 'Uploaded PDF Analysis',
    query: 'What is the Cmax, Tmax, and AUC reported in MODULE 3?',
    domain: 'medical_healthcare' as ResearchDomain,
  },
];

interface ChatError {
  message: string;
  retryQuery: string;
}

interface ChatGenerationState {
  loading: boolean;
  content: string;
  status: string;
}

interface ResearchChatWorkspaceProps {
  variant?: 'page' | 'widget';
  initialDocId?: string | null;
  onMinimize?: () => void;
  onClose?: () => void;
}

export const ResearchChatWorkspace: React.FC<ResearchChatWorkspaceProps> = ({
  variant = 'page',
  initialDocId = null,
  onMinimize,
  onClose,
}) => {
  const isWidget = variant === 'widget';

  const { user, loading: authLoading } = useAuthProfile();
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [hydrated, setHydrated] = useState(false);

  const [documents, setDocuments] = useState<UploadedDoc[]>([]);
  const [projects, setProjects] = useState<ProjectWorkspace[]>([]);
  const [draftsBySession, setDraftsBySession] = useState<Record<string, string>>({});
  const [generationBySession, setGenerationBySession] = useState<
    Record<string, ChatGenerationState>
  >({});
  const [chatErrorsBySession, setChatErrorsBySession] = useState<
    Record<string, ChatError>
  >({});
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [selectedPaperForModal, setSelectedPaperForModal] = useState<Paper | null>(null);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const requestControllersRef = useRef(new Map<string, AbortController>());
  const streamedContentRef = useRef<Record<string, string>>({});
  const activeSessionIdRef = useRef(activeSessionId);
  const isUserScrolledUpRef = useRef(false);
  const prevSessionIdRef = useRef<string>('');

  activeSessionIdRef.current = activeSessionId;

  const syncFromStorage = useCallback((docOverride?: string | null) => {
    let loaded = loadChatSessions();
    if (loaded.length === 0) {
      const initial = createNewSession('computer_science_ai', docOverride || 'all');
      loaded = [initial];
      saveChatSessions(loaded);
      saveActiveSessionId(initial.id);
    }

    const storedActiveId = loadActiveSessionId();
    const targetSession =
      loaded.find((s) => s.id === storedActiveId) || loaded[0];

    if (docOverride && targetSession.document_id !== docOverride) {
      const updated = loaded.map((s) =>
        s.id === targetSession.id ? { ...s, document_id: docOverride } : s
      );
      loaded = updated;
      saveChatSessions(updated);
    }

    setSessions(loaded);
    setActiveSessionId(targetSession.id);
    activeSessionIdRef.current = targetSession.id;
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      requestControllersRef.current.forEach((controller) => controller.abort());
      requestControllersRef.current.clear();
      clearStoredChatSessions();
      setSessions([]);
      setActiveSessionId('');
      activeSessionIdRef.current = '';
      setDraftsBySession({});
      setGenerationBySession({});
      setChatErrorsBySession({});
      streamedContentRef.current = {};
      setDocuments([]);
      setProjects([]);
      setHydrated(true);
      return;
    }

    let cancelled = false;

    async function hydrateFromBackend() {
      // Quick initial state from local cache while fetching Supabase-backed history
      syncFromStorage(initialDocId);

      try {
        let remoteSessions = await listChatSessionsApi();
        if (cancelled) return;

        if (remoteSessions.length === 0) {
          const created = await createChatSessionApi({
            title: 'New Research Session',
            domain: 'computer_science_ai',
            document_id: initialDocId || 'all',
            workspace_id: null,
          });
          if (cancelled) return;
          remoteSessions = [created];
        }

        const storedActiveId = loadActiveSessionId();
        let target =
          remoteSessions.find((s) => s.id === storedActiveId) || remoteSessions[0];

        if (initialDocId && target && target.document_id !== initialDocId) {
          target = { ...target, document_id: initialDocId };
          remoteSessions = remoteSessions.map((s) =>
            s.id === target.id ? target : s
          );
          updateChatSessionApi(target.id, { document_id: initialDocId }).catch(
            () => {}
          );
        }

        saveChatSessions(remoteSessions);
        if (target) saveActiveSessionId(target.id);
        setSessions(remoteSessions);
        if (target) setActiveSessionId(target.id);
        setHydrated(true);
      } catch {
        // Offline/unconfigured Supabase fallback already loaded via syncFromStorage
      }
    }

    hydrateFromBackend();

    const handleSync = () => {
      syncFromStorage();
    };
    window.addEventListener(SESSIONS_SYNC_EVENT, handleSync);
    return () => {
      cancelled = true;
      window.removeEventListener(SESSIONS_SYNC_EVENT, handleSync);
    };
  }, [authLoading, user, initialDocId, syncFromStorage]);

  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;

    async function fetchContextData() {
      const [docsResult, projectsResult] = await Promise.allSettled([
        listDocuments(),
        listProjectsApi(),
      ]);
      if (cancelled) return;
      if (docsResult.status === 'fulfilled') {
        setDocuments(docsResult.value);
      }
      if (projectsResult.status === 'fulfilled') {
        setProjects(projectsResult.value);
      }
    }

    fetchContextData();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user]);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;
  const messages = activeSession?.messages || [];
  const inputValue = activeSessionId ? draftsBySession[activeSessionId] || '' : '';
  const activeGeneration = activeSessionId
    ? generationBySession[activeSessionId]
    : undefined;
  const isLoading = Boolean(activeGeneration?.loading);
  const streamingContent = activeGeneration?.content || '';
  const streamingStatus = activeGeneration?.status || '';
  const chatError = activeSessionId ? chatErrorsBySession[activeSessionId] || null : null;
  const activeDomain: ResearchDomain =
    activeSession?.domain || 'computer_science_ai';
  const selectedDocId = activeSession?.document_id || 'all';
  const selectedWorkspaceId = activeSession?.workspace_id || '';

  const activeDoc =
    selectedDocId !== 'all'
      ? documents.find((d) => d.id === selectedDocId) || null
      : null;
  const activeWorkspace = selectedWorkspaceId
    ? projects.find((p) => p.id === selectedWorkspaceId) || null
    : null;
  const projectDocuments = selectedWorkspaceId
    ? documents.filter((doc) => doc.workspace_id === selectedWorkspaceId)
    : documents;
  const hasProjectDocuments = Boolean(activeWorkspace && projectDocuments.length > 0);
  const activeMeta =
    RESEARCH_DOMAINS[activeDomain] || RESEARCH_DOMAINS.computer_science_ai;

  // Keep the latest response in view unless the reader has scrolled up.
  const handleFeedScroll = () => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isUserScrolledUpRef.current = distanceFromBottom > 120;
  };

  useEffect(() => {
    if (!hydrated) return;

    const sessionChanged = prevSessionIdRef.current !== activeSessionId;
    prevSessionIdRef.current = activeSessionId;

    if (sessionChanged) isUserScrolledUpRef.current = false;
    if (isUserScrolledUpRef.current) return;

    const container = messagesContainerRef.current;
    if (!container) return;
    const frame = window.requestAnimationFrame(() => {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: sessionChanged || streamingContent ? 'auto' : 'smooth',
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages.length, isLoading, chatError, activeSessionId, hydrated, streamingContent]);

  // Auto-grow textarea with multiline input
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, isWidget ? 104 : 144)}px`;
  }, [inputValue, isWidget]);

  const persistSessions = (nextSessions: ChatSession[], nextActiveId?: string) => {
    setSessions(nextSessions);
    saveChatSessions(nextSessions);
    if (nextActiveId) {
      setActiveSessionId(nextActiveId);
      activeSessionIdRef.current = nextActiveId;
      saveActiveSessionId(nextActiveId);
    }
    window.dispatchEvent(new Event(SESSIONS_SYNC_EVENT));
  };

  const setSessionGeneration = (
    sessionId: string,
    patch: Partial<ChatGenerationState>
  ) => {
    setGenerationBySession((current) => {
      const previous = current[sessionId] || {
        loading: false,
        content: '',
        status: '',
      };
      return {
        ...current,
        [sessionId]: { ...previous, ...patch },
      };
    });
  };

  const clearSessionGeneration = (sessionId: string) => {
    setGenerationBySession((current) => {
      const next = { ...current };
      delete next[sessionId];
      return next;
    });
    delete streamedContentRef.current[sessionId];
  };

  const setSessionError = (sessionId: string, error: ChatError | null) => {
    setChatErrorsBySession((current) => {
      const next = { ...current };
      if (error) next[sessionId] = error;
      else delete next[sessionId];
      return next;
    });
  };

  const isTempSessionId = (id: string) => id.startsWith('sess-');

  const updateActiveSession = (
    updater: (session: ChatSession) => ChatSession,
    remotePatch?: Partial<
      Pick<ChatSession, 'title' | 'domain' | 'document_id' | 'workspace_id'>
    >
  ) => {
    if (!activeSession) return;
    const next = sessions.map((s) =>
      s.id === activeSession.id ? updater(s) : s
    );
    next.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
    persistSessions(next, activeSession.id);

    if (remotePatch && !isTempSessionId(activeSession.id)) {
      updateChatSessionApi(activeSession.id, remotePatch).catch(() => {});
    }
  };

  const handleNewChat = async () => {
    setShowHistoryDrawer(false);
    let fresh: ChatSession;
    try {
      fresh = await createChatSessionApi({
        title: 'New Research Session',
        domain: activeDomain,
        document_id: selectedDocId,
        workspace_id: selectedWorkspaceId || null,
      });
    } catch {
      fresh = createNewSession(
        activeDomain,
        selectedDocId,
        selectedWorkspaceId || null
      );
    }
    const next = [fresh, ...sessions];
    persistSessions(next, fresh.id);
  };

  const handleSelectSession = (sessionId: string) => {
    setActiveSessionId(sessionId);
    activeSessionIdRef.current = sessionId;
    saveActiveSessionId(sessionId);
    setShowHistoryDrawer(false);
    window.dispatchEvent(new Event(SESSIONS_SYNC_EVENT));
  };

  const handleDeleteSession = async (sessionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    requestControllersRef.current.get(sessionId)?.abort();
    clearSessionGeneration(sessionId);
    setDraftsBySession((current) => {
      const next = { ...current };
      delete next[sessionId];
      return next;
    });
    setSessionError(sessionId, null);
    if (!isTempSessionId(sessionId)) {
      deleteChatSessionApi(sessionId).catch(() => {});
    }
    const remaining = sessions.filter((s) => s.id !== sessionId);
    if (remaining.length === 0) {
      let fresh: ChatSession;
      try {
        fresh = await createChatSessionApi({
          title: 'New Research Session',
          domain: activeDomain,
          document_id: 'all',
          workspace_id: null,
        });
      } catch {
        fresh = createNewSession(activeDomain, 'all', null);
      }
      persistSessions([fresh], fresh.id);
      return;
    }
    const nextActive =
      activeSessionId === sessionId ? remaining[0].id : activeSessionId;
    persistSessions(remaining, nextActive);
  };

  const handleClearConversation = () => {
    if (!activeSession) return;
    requestControllersRef.current.get(activeSession.id)?.abort();
    delete streamedContentRef.current[activeSession.id];
    clearSessionGeneration(activeSession.id);
    setDraftsBySession((current) => ({
      ...current,
      [activeSession.id]: '',
    }));
    setSessionError(activeSession.id, null);
    if (!isTempSessionId(activeSession.id)) {
      clearChatSessionMessagesApi(activeSession.id).catch(() => {});
    }
    updateActiveSession((s) => ({
      ...s,
      title: 'New Research Session',
      messages: [],
      updated_at: new Date().toISOString(),
    }));
  };

  const handleSendMessage = async (customQuery?: string, isRetry = false) => {
    if (!activeSession) return;
    const textToSend = (customQuery ?? inputValue).trim();
    const originSessionId = activeSession.id;
    if (
      !textToSend ||
      isLoading ||
      requestControllersRef.current.has(originSessionId)
    ) return;

    const controller = new AbortController();
    requestControllersRef.current.set(originSessionId, controller);
    setSessionError(originSessionId, null);
    setSessionGeneration(originSessionId, {
      loading: true,
      content: '',
      status: 'Starting response...',
    });
    if (!customQuery) {
      setDraftsBySession((current) => ({
        ...current,
        [originSessionId]: '',
      }));
    }

    let effectiveSessionId = originSessionId;
    const priorMessages = activeSession.messages;
    const historyPayload: ChatHistoryEntry[] = priorMessages.map((m) => ({
      role: m.sender,
      content: m.content,
    }));

    const isFirstUserMsg = !priorMessages.some((m) => m.sender === 'user');
    const nextTitle = isFirstUserMsg
      ? generateSessionTitle(textToSend)
      : activeSession.title;
    let localUserMessageId: string | null = null;
    let workingSessions = sessions;

    try {
      if (isTempSessionId(effectiveSessionId) && user) {
        try {
          const created = await createChatSessionApi({
            title: nextTitle,
            domain: activeDomain,
            document_id: selectedDocId,
            workspace_id: selectedWorkspaceId || null,
          });
          effectiveSessionId = created.id;
        } catch {
          // Keep the local session usable if remote session creation is unavailable.
        }
      }

      if (controller.signal.aborted) {
        if (effectiveSessionId !== originSessionId) {
          deleteChatSessionApi(effectiveSessionId).catch(() => {});
        }
        return;
      }

      if (effectiveSessionId !== originSessionId) {
        requestControllersRef.current.delete(originSessionId);
        requestControllersRef.current.set(effectiveSessionId, controller);
        setGenerationBySession((current) => {
          const next = { ...current };
          const generation = next[originSessionId];
          delete next[originSessionId];
          if (generation) next[effectiveSessionId] = generation;
          return next;
        });
        const partialContent = streamedContentRef.current[originSessionId];
        delete streamedContentRef.current[originSessionId];
        if (partialContent) streamedContentRef.current[effectiveSessionId] = partialContent;
        setDraftsBySession((current) => {
          const next = { ...current };
          const draft = next[originSessionId];
          delete next[originSessionId];
          if (draft !== undefined) next[effectiveSessionId] = draft;
          return next;
        });
      }

      const cachedSessions = loadChatSessions();
      const baseSessions = cachedSessions.length > 0 ? cachedSessions : sessions;
      if (!isRetry) {
        localUserMessageId = `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const userMessage: ChatMessage = {
          id: localUserMessageId,
          session_id: effectiveSessionId,
          sender: 'user',
          content: textToSend,
          timestamp: new Date().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
          domain: activeDomain,
          document_id: selectedDocId !== 'all' ? selectedDocId : null,
          workspace_id: selectedWorkspaceId || null,
        };

        workingSessions = baseSessions.map((session) =>
          session.id === originSessionId
            ? {
                ...session,
                id: effectiveSessionId,
                title: nextTitle,
                messages: [...session.messages, userMessage],
                updated_at: new Date().toISOString(),
              }
            : session
        );
        isUserScrolledUpRef.current = false;
        persistSessions(
          workingSessions,
          activeSessionIdRef.current === originSessionId
            ? effectiveSessionId
            : undefined
        );
      } else if (effectiveSessionId !== originSessionId) {
        workingSessions = baseSessions.map((session) =>
          session.id === originSessionId
            ? { ...session, id: effectiveSessionId }
            : session
        );
        persistSessions(
          workingSessions,
          activeSessionIdRef.current === originSessionId
            ? effectiveSessionId
            : undefined
        );
      }

      isUserScrolledUpRef.current = false;
      const chatPayload = {
        message: textToSend,
        domain: activeDomain,
        document_id: selectedDocId !== 'all' ? selectedDocId : null,
        project_id:
          hasProjectDocuments && selectedDocId === 'all'
            ? activeWorkspace?.id || null
            : null,
        workspace_id: activeWorkspace?.id || null,
        workspace_title: activeWorkspace?.title || null,
        session_id: isTempSessionId(effectiveSessionId) ? null : effectiveSessionId,
        is_retry: isRetry,
        history: historyPayload,
      };
      let data: ChatQueryResponse;
      let streamResult: ChatStreamResult | null = null;
      try {
        streamResult = await streamChatQuery(chatPayload, {
          onStatus: (status) =>
            setSessionGeneration(effectiveSessionId, { status }),
          onToken: (token) => {
            streamedContentRef.current[effectiveSessionId] =
              (streamedContentRef.current[effectiveSessionId] || '') + token;
            setGenerationBySession((current) => ({
              ...current,
              [effectiveSessionId]: {
                loading: true,
                content:
                  (current[effectiveSessionId]?.content || '') + token,
                status: current[effectiveSessionId]?.status || 'Receiving response...',
              },
            }));
          },
        }, controller.signal);
        data = streamResult;
      } catch (streamError) {
        if (controller.signal.aborted) throw streamError;
        streamedContentRef.current[effectiveSessionId] = '';
        setSessionGeneration(effectiveSessionId, {
          content: '',
          status: 'Streaming unavailable; retrying with standard chat...',
        });
        data = await sendChatQuery(chatPayload, controller.signal);
      }

      if (controller.signal.aborted) return;

      const assistantMessage: ChatMessage = {
        id: streamResult?.assistant_message_id || `assistant-${Date.now()}`,
        session_id: effectiveSessionId,
        sender: 'assistant',
        content: data.reply,
        timestamp: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        }),
        domain: activeDomain,
        citations: data.citations || [],
        papers: data.papers || [],
        sources: data.sources || [],
        followups: data.followups || [],
        retrieval_mode: data.retrieval_mode || null,
        model_used: data.model_used || null,
        finish_reason: data.finish_reason ?? null,
        is_complete: data.is_complete ?? true,
        continuation_count: data.continuation_count ?? 0,
        document_id: selectedDocId !== 'all' ? selectedDocId : null,
        document_title: activeDoc
          ? activeDoc.inferred_title || activeDoc.title || activeDoc.filename
          : null,
        workspace_id: activeWorkspace?.id || null,
        filters_detected: data.filters_detected || {},
        is_suggestion: data.is_suggestion || false,
        has_medical_content: data.has_medical_content || false,
      };

      const latest = loadChatSessions();
      const currentSessions = latest.length > 0 ? latest : workingSessions;
      const updated = currentSessions
        .map((s) =>
          s.id === effectiveSessionId
            ? {
                ...s,
                messages: [
                  ...s.messages.map((message) =>
                    message.id === localUserMessageId &&
                    streamResult?.user_message_id
                      ? { ...message, id: streamResult.user_message_id }
                      : message
                  ),
                  assistantMessage,
                ],
                updated_at: new Date().toISOString(),
              }
            : s
        )
        .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));

      persistSessions(updated);
    } catch (err) {
      if (controller.signal.aborted) {
        const partialContent = streamedContentRef.current[effectiveSessionId]?.trim();
        if (partialContent) {
          const latest = loadChatSessions();
          const baseSessions = latest.length > 0 ? latest : workingSessions;
          const partialMessage: ChatMessage = {
            id: `assistant-stopped-${Date.now()}`,
            session_id: effectiveSessionId,
            sender: 'assistant',
            content: partialContent,
            timestamp: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            }),
            domain: activeDomain,
            is_complete: false,
            finish_reason: 'stopped_by_user',
          };
          const updated = baseSessions.map((session) =>
            session.id === effectiveSessionId
              ? { ...session, messages: [...session.messages, partialMessage] }
              : session
          );
          persistSessions(updated);
        }
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : 'Failed to reach ResearchMind AI backend.';
        setSessionError(effectiveSessionId, {
          message: msg,
          retryQuery: textToSend,
        });
      }
    } finally {
      requestControllersRef.current.delete(originSessionId);
      requestControllersRef.current.delete(effectiveSessionId);
      clearSessionGeneration(originSessionId);
      clearSessionGeneration(effectiveSessionId);
    }
  };

  const handleStopGeneration = () => {
    requestControllersRef.current.get(activeSessionId)?.abort();
  };

  const activeDocTitle = activeDoc
    ? activeDoc.inferred_title || activeDoc.title || activeDoc.filename
    : '';
  const activeDocPages = activeDoc
    ? activeDoc.pages ?? activeDoc.total_pages ?? 0
    : 0;

  return (
    <div
      className={`flex h-full bg-canvas text-ink-primary overflow-hidden ${
        isWidget ? 'flex-col' : 'h-[calc(100vh-3.5rem)]'
      }`}
    >
      {/* Desktop Sessions Sidebar (Full Page Mode Only) */}
      {!isWidget && (
        <aside className="hidden lg:flex w-64 border-r border-border bg-surface flex-col shrink-0">
          <div className="p-3 border-b border-border flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink-primary flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-accent" />
              Chat Sessions
            </span>
            <Button variant="primary" size="xs" onClick={handleNewChat}>
              <Plus className="w-3 h-3" />
              New Chat
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {sessions.map((sess) => {
              const isActive = sess.id === activeSession?.id;
              return (
                <div
                  key={sess.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectSession(sess.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectSession(sess.id);
                    }
                  }}
                  className={`group flex items-start justify-between gap-2 p-2.5 rounded-lg text-left cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-accent-soft border border-accent-border text-ink-primary'
                      : 'hover:bg-surface-subtle border border-transparent text-ink-secondary'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs truncate ${
                        isActive ? 'font-semibold text-accent' : 'font-medium text-ink-primary'
                      }`}
                    >
                      {sess.title}
                    </p>
                    <p className="text-[10px] text-ink-muted mt-0.5 truncate">
                      {sess.messages.length} msgs ·{' '}
                      {RESEARCH_DOMAINS[sess.domain]?.shortLabel || sess.domain}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteSession(sess.id, e)}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded text-ink-muted hover:text-status-error transition-opacity"
                    title="Delete session"
                    aria-label={`Delete session ${sess.title}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* Main Conversation Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full relative">
        {/* Header */}
        <header className="bg-surface border-b border-border px-3.5 sm:px-5 py-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-accent-soft border border-accent-border text-accent flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-xs sm:text-sm font-semibold text-ink-primary truncate">
                    ResearchMind AI
                  </h2>
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-status-success bg-status-successBg border border-status-successBorder px-1.5 py-0.5 rounded-full shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
                    Online
                  </span>
                </div>
                <p className="text-[10px] text-ink-secondary truncate">
                  {activeSession?.title || 'New Research Session'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setShowHistoryDrawer((prev) => !prev)}
                className={`p-1.5 rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-muted transition-colors ${
                  !isWidget ? 'lg:hidden' : ''
                }`}
                title="Session history"
                aria-label="Toggle session history"
              >
                <History className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNewChat}
                className="p-1.5 rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-muted transition-colors"
                title="New chat session"
                aria-label="Start new chat session"
              >
                <MessageSquarePlus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleClearConversation}
                className="p-1.5 rounded-lg text-ink-secondary hover:text-status-error hover:bg-status-errorBg transition-colors"
                title="Clear conversation"
                aria-label="Clear current conversation"
              >
                <Trash2 className="w-4 h-4" />
              </button>

              {isWidget && (
                <>
                  <Link
                    href="/chat"
                    className="p-1.5 rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-muted transition-colors"
                    title="Open full chat page"
                    aria-label="Open full chat page"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </Link>
                  {onMinimize && (
                    <button
                      type="button"
                      onClick={onMinimize}
                      className="p-1.5 rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-muted transition-colors"
                      title="Minimize chat"
                      aria-label="Minimize chat"
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onClose && (
                    <button
                      type="button"
                      onClick={onClose}
                      className="p-1.5 rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-muted transition-colors"
                      title="Close chat"
                      aria-label="Close chat"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Context Selectors Bar */}
          <div className="mt-2 pt-2 border-t border-border flex items-center gap-2 flex-wrap text-[11px]">
            <select
              aria-label="Research discipline"
              value={activeDomain}
              onChange={(e) => {
                const nextDom = e.target.value as ResearchDomain;
                updateActiveSession((s) => ({ ...s, domain: nextDom }), {
                  domain: nextDom,
                });
              }}
              className="h-7 bg-surface-subtle border border-border rounded-md px-2 text-[11px] text-ink-primary focus:outline-none focus:border-accent"
            >
              {DOMAIN_LIST.map((dom) => (
                <option key={dom.id} value={dom.id}>
                  {dom.shortLabel}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 min-w-0">
              <FileText className="w-3 h-3 text-accent shrink-0" />
              <select
                aria-label="Uploaded PDF context"
                value={selectedDocId}
                onChange={(e) => {
                  const nextDoc = e.target.value;
                  updateActiveSession((s) => ({ ...s, document_id: nextDoc }), {
                    document_id: nextDoc,
                  });
                }}
                className="h-7 bg-surface-subtle border border-border rounded-md px-2 text-[11px] text-ink-primary focus:outline-none focus:border-accent max-w-[165px] sm:max-w-[210px] truncate"
              >
                <option value="all">
                  {hasProjectDocuments ? 'All Project PDFs' : 'All Scholarly Sources'}
                </option>
                {projectDocuments.map((doc) => {
                  const title = doc.inferred_title || doc.title || doc.filename;
                  const pages = doc.pages ?? doc.total_pages ?? 0;
                  return (
                    <option key={doc.id} value={doc.id}>
                      {title} ({pages}p)
                    </option>
                  );
                })}
              </select>
            </div>

            {!isWidget && (
              <div className="flex items-center gap-1 min-w-0">
                <FolderKanban className="w-3 h-3 text-ink-muted shrink-0" />
                <select
                  aria-label="Research workspace context"
                  value={selectedWorkspaceId}
                  onChange={(e) => {
                    const nextWs = e.target.value || null;
                    updateActiveSession(
                      (s) => ({ ...s, workspace_id: nextWs, document_id: 'all' }),
                      { workspace_id: nextWs, document_id: 'all' }
                    );
                  }}
                  className="h-7 bg-surface-subtle border border-border rounded-md px-2 text-[11px] text-ink-primary focus:outline-none focus:border-accent max-w-[175px] truncate"
                >
                  <option value="">No Workspace</option>
                  {projects.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      {proj.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeDoc && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-accent bg-accent-soft border border-accent-border px-2 py-0.5 rounded-md truncate max-w-[180px]">
                <span className="truncate">{activeDoc.filename}</span>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveSession((s) => ({ ...s, document_id: 'all' }), {
                      document_id: 'all',
                    })
                  }
                  aria-label="Clear PDF context"
                  className="hover:text-accent-hover shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
        </header>

        {/* Session History Popover Drawer (Widget & Mobile Page) */}
        {showHistoryDrawer && (
          <div className="bg-surface border-b border-border p-3 max-h-60 overflow-y-auto space-y-1.5 shadow-subtle shrink-0 z-20">
            <div className="flex items-center justify-between px-1 pb-1">
              <span className="text-[11px] font-semibold text-ink-secondary uppercase tracking-wider">
                Saved Sessions ({sessions.length})
              </span>
              <Button variant="primary" size="xs" onClick={handleNewChat}>
                <Plus className="w-3 h-3" />
                New Chat
              </Button>
            </div>
            {sessions.map((sess) => {
              const isActive = sess.id === activeSession?.id;
              return (
                <div
                  key={sess.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectSession(sess.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectSession(sess.id);
                    }
                  }}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer ${
                    isActive
                      ? 'bg-accent-soft border border-accent-border text-accent font-medium'
                      : 'bg-surface-subtle border border-border text-ink-primary hover:border-border-strong'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{sess.title}</p>
                    <p className="text-[10px] text-ink-muted">
                      {sess.messages.length} messages
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteSession(sess.id, e)}
                    className="p-1 text-ink-muted hover:text-status-error"
                    aria-label={`Delete ${sess.title}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Clinical Disclaimer */}
        {(activeMeta.isClinical ||
          (activeDoc && activeDoc.domain === 'medical_healthcare') ||
          messages.some((m) => m.has_medical_content)) && (
          <div className="px-3.5 sm:px-5 pt-2.5 shrink-0">
            <ClinicalDisclaimerBanner />
          </div>
        )}

        {/* Messages Feed (WhatsApp-style Left/Right Bubbles) */}
        <div
          ref={messagesContainerRef}
          onScroll={handleFeedScroll}
          className={`flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-4 ${
            isWidget ? 'text-xs' : ''
          }`}
        >
          <div className={isWidget ? 'space-y-4' : 'max-w-4xl mx-auto space-y-4'}>
            {messages.length === 0 ? (
              <div className="py-6 text-center space-y-4">
                <div className="w-11 h-11 rounded-xl bg-accent-soft border border-accent-border text-accent flex items-center justify-center mx-auto">
                  <Bot className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <span className="inline-block text-[10px] font-semibold uppercase tracking-wider text-accent bg-accent-soft border border-accent-border px-2 py-0.5 rounded-full">
                    New Conversation
                  </span>
                  <h3 className="text-sm sm:text-base font-semibold text-ink-primary">
                    {activeDoc
                      ? `Ask About ${activeDocTitle}`
                      : 'How can ResearchMind AI help?'}
                  </h3>
                  <p className="text-xs text-ink-secondary max-w-md mx-auto leading-relaxed">
                    {activeDoc
                      ? `Grounded in ${activeDocPages} pages of ${activeDoc.filename}. Ask for summaries, methodologies, or page-specific findings.`
                      : 'Ask conceptual questions, request literature reviews, compare studies, or select a PDF for grounded Q&A.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2 text-left max-w-lg mx-auto">
                  {EXAMPLE_PROMPTS.map((ex, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        updateActiveSession((s) => ({ ...s, domain: ex.domain }));
                        handleSendMessage(ex.query);
                      }}
                      className="p-2.5 rounded-xl border border-border bg-surface hover:border-accent hover:bg-accent-soft/40 transition-colors flex items-center justify-between gap-2 group"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink-primary">
                          {ex.title}
                        </p>
                        <p className="text-[11px] text-ink-secondary truncate">
                          &ldquo;{ex.query}&rdquo;
                        </p>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-ink-muted group-hover:text-accent shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.sender === 'user';

                return (
                  <div
                    key={msg.id}
                    className={`flex items-end gap-2 transition-opacity duration-200 ${
                      isUser ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    {/* Bot Avatar on Left */}
                    {!isUser && (
                      <div className="w-7 h-7 rounded-full bg-accent-soft border border-accent-border text-accent flex items-center justify-center shrink-0 mb-4">
                        <Bot className="w-3.5 h-3.5" />
                      </div>
                    )}

                    {/* Message Bubble Column */}
                    <div
                      className={`flex flex-col max-w-[85%] sm:max-w-[78%] min-w-0 ${
                        isUser ? 'items-end' : 'items-start'
                      }`}
                    >
                      {/* Name Tag + Timestamp Header */}
                      <div
                        className={`flex items-center gap-2 px-1 mb-1 text-[10px] ${
                          isUser ? 'flex-row-reverse' : 'flex-row'
                        }`}
                      >
                        <span className="font-semibold text-ink-primary">
                          {isUser ? 'You' : 'ResearchMind AI'}
                        </span>
                        <span className="text-ink-muted">{msg.timestamp}</span>
                      </div>

                      {/* Bubble */}
                      <div
                        className={`max-w-full min-w-0 px-3.5 py-2.5 shadow-subtle border ${
                          isUser
                            ? 'bg-accent text-white border-accent rounded-2xl rounded-br-sm'
                            : 'bg-surface text-ink-primary border-border rounded-2xl rounded-bl-sm space-y-2.5'
                        }`}
                      >
                        {!isUser && msg.is_suggestion && (
                          <div>
                            <SuggestionBadge label="[SUGGESTION] Hypothesis" size="sm" />
                          </div>
                        )}

                        {!isUser &&
                          msg.filters_detected &&
                          (Boolean(msg.filters_detected.author) ||
                            Boolean(msg.filters_detected.year_from) ||
                            Boolean(msg.filters_detected.document_mode)) && (
                            <div className="p-2 rounded-lg bg-surface-subtle border border-border text-[11px] text-ink-secondary flex items-center gap-2 flex-wrap">
                              <span className="font-medium flex items-center gap-1 text-accent">
                                <Filter className="w-3 h-3" />
                                Context:
                              </span>
                              {Boolean(msg.filters_detected.document_title) && (
                                <span>
                                  PDF:{' '}
                                  <strong className="text-ink-primary">
                                    {String(msg.filters_detected.document_title)}
                                  </strong>
                                </span>
                              )}
                              {Boolean(msg.filters_detected.author) && (
                                <span>
                                  Author:{' '}
                                  <strong className="text-ink-primary">
                                    {String(msg.filters_detected.author)}
                                  </strong>
                                </span>
                              )}
                              {Boolean(msg.filters_detected.year_from) && (
                                <span>
                                  Years:{' '}
                                  <strong className="text-ink-primary">
                                    {msg.filters_detected.year_from ===
                                    msg.filters_detected.year_to
                                      ? String(msg.filters_detected.year_from)
                                      : `${String(msg.filters_detected.year_from)}–${String(
                                          msg.filters_detected.year_to || 'present'
                                        )}`}
                                  </strong>
                                </span>
                              )}
                            </div>
                          )}

                        <MarkdownRenderer content={msg.content} invert={isUser} />

                        {!isUser && msg.is_complete === false && (
                          <div className="p-2 rounded-lg border border-status-warningBorder bg-status-warningBg text-[11px] text-status-warning flex items-center justify-between gap-2 flex-wrap">
                            <span>
                              Response ended early
                              {msg.finish_reason ? ` (${msg.finish_reason})` : ''}.
                            </span>
                            <button
                              type="button"
                              disabled={isLoading}
                              onClick={() =>
                                handleSendMessage(
                                  'Please continue seamlessly from where your previous response stopped without repeating earlier parts.'
                                )
                              }
                              className="font-semibold text-accent hover:text-accent-hover underline underline-offset-2 disabled:opacity-50"
                            >
                              Continue response
                            </button>
                          </div>
                        )}

                        {!isUser && msg.papers && msg.papers.length > 0 && (
                          <div className="pt-2 space-y-2 border-t border-border">
                            <p className="text-[11px] font-semibold text-ink-secondary flex items-center gap-1">
                              <BookOpen className="w-3.5 h-3.5 text-accent" />
                              Sources ({msg.papers.length})
                            </p>
                            <div className="grid grid-cols-1 gap-2">
                              {msg.papers.map((paper) => (
                                <PaperCard
                                  key={paper.id}
                                  paper={paper}
                                  onSelectPaper={(p) => setSelectedPaperForModal(p)}
                                  showDomain={false}
                                />
                              ))}
                            </div>
                          </div>
                        )}

                        {!isUser && msg.citations && msg.citations.length > 0 && (
                          <div className="pt-2 border-t border-border space-y-1">
                            <p className="text-[10px] font-semibold text-ink-secondary uppercase tracking-wider flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3 text-status-success" />
                              Verified Citations
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {msg.citations.map((cite) => (
                                <VerifiedCitationPill key={cite.id} citation={cite} />
                              ))}
                            </div>
                          </div>
                        )}

                        {!isUser && msg.followups && msg.followups.length > 0 && (
                          <div className="pt-2 border-t border-border flex flex-wrap gap-1.5">
                            {msg.followups.map((fq, fIdx) => (
                              <button
                                key={fIdx}
                                type="button"
                                disabled={isLoading}
                                onClick={() => handleSendMessage(fq)}
                                className="text-[11px] bg-surface-subtle hover:bg-accent-soft hover:text-accent hover:border-accent-border border border-border rounded-md px-2 py-1 text-ink-primary transition-colors text-left"
                              >
                                {fq}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {/* Bot Typing Indicator */}
            {isLoading && (
              <div className="flex items-end gap-2 justify-start">
                <div className="w-7 h-7 rounded-full bg-accent-soft border border-accent-border text-accent flex items-center justify-center shrink-0 mb-1">
                  <Bot className="w-3.5 h-3.5" />
                </div>
                <div className="flex flex-col items-start">
                  <span className="text-[10px] font-semibold text-ink-primary px-1 mb-1">
                    ResearchMind AI
                  </span>
                  <div
                    className={`px-3.5 py-2.5 rounded-2xl rounded-bl-sm bg-surface border border-border shadow-subtle ${
                      streamingContent ? 'flex flex-col items-start gap-2' : 'flex items-center gap-2.5'
                    }`}
                    aria-live="polite"
                  >
                    {streamingContent ? (
                      <>
                        <MarkdownRenderer content={streamingContent} />
                        <span className="text-[10px] text-ink-muted">
                          {streamingStatus || 'Receiving response...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="flex items-center gap-1" aria-hidden="true">
                          <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce" />
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce"
                            style={{ animationDelay: '150ms' }}
                          />
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce"
                            style={{ animationDelay: '300ms' }}
                          />
                        </span>
                        <span className="text-[11px] text-ink-secondary">
                          {streamingStatus ||
                            (activeDoc
                              ? `Reading ${activeDoc.filename}...`
                              : 'Synthesizing response...')}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Honest Error Banner with Retry */}
            {chatError && !isLoading && (
              <div className="p-3.5 rounded-xl border border-status-errorBorder bg-status-errorBg text-xs flex items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-status-error shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-status-error">
                      Unable to complete request
                    </p>
                    <p className="text-[11px] text-status-error">{chatError.message}</p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  size="xs"
                  onClick={() => handleSendMessage(chatError.retryQuery, true)}
                  className="shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry
                </Button>
              </div>
            )}

          </div>
        </div>

        {/* Active Document Quick Questions */}
        {activeDoc &&
          activeDoc.suggested_questions &&
          activeDoc.suggested_questions.length > 0 && (
            <div className="px-3.5 sm:px-5 py-1.5 bg-surface border-t border-border shrink-0">
              <div
                className={`flex items-center gap-1.5 overflow-x-auto ${
                  isWidget ? '' : 'max-w-4xl mx-auto'
                }`}
              >
                <span className="text-[10px] font-medium text-ink-secondary whitespace-nowrap flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-accent" />
                  PDF prompts:
                </span>
                {activeDoc.suggested_questions.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(q)}
                    disabled={isLoading}
                    className="text-[11px] bg-surface-subtle hover:bg-accent-soft hover:text-accent hover:border-accent-border border border-border rounded-md px-2 py-0.5 whitespace-nowrap text-ink-primary transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

        {/* Multiline Auto-Growing Input Composer */}
        <div className="sticky bottom-0 z-10 p-3 border-t border-border bg-surface/90 backdrop-blur-xl shrink-0 shadow-[0_-12px_30px_rgba(4,2,12,0.22)]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className={`flex items-end gap-2 ${isWidget ? '' : 'max-w-4xl mx-auto'}`}
          >
            <div className="flex-1 rounded-xl border border-border bg-surface-subtle focus-within:bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15 transition-all px-3 py-2">
              <textarea
                ref={textareaRef}
                rows={1}
                value={inputValue}
                onChange={(e) => {
                  if (!activeSessionId) return;
                  setDraftsBySession((current) => ({
                    ...current,
                    [activeSessionId]: e.target.value,
                  }));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder={
                  activeDoc
                    ? `Ask about ${activeDocTitle}...`
                    : `Ask ResearchMind AI (${activeMeta.shortLabel})...`
                }
                aria-label="Message input"
                className="w-full bg-transparent resize-none border-none text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none leading-relaxed max-h-36 overflow-y-auto"
              />
              {!isWidget && (
                <div className="flex items-center justify-between pt-1 mt-1 border-t border-border text-[10px] text-ink-muted">
                  <span>
                    {activeDoc
                      ? `Grounded in ${activeDoc.filename}`
                      : 'Session history preserved automatically'}
                  </span>
                  <span className="hidden sm:inline">
                    Enter to send · Shift+Enter for new line
                  </span>
                </div>
              )}
            </div>

            {isLoading ? (
              <Button
                type="button"
                variant="danger"
                onClick={handleStopGeneration}
                className="h-10 w-10 p-0 rounded-xl shrink-0"
                title="Stop generating response"
                aria-label="Stop generating response"
              >
                <StopCircle className="w-4 h-4" />
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                disabled={!inputValue.trim()}
                className="h-10 w-10 p-0 rounded-xl shrink-0"
                title="Send message"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </Button>
            )}
          </form>
        </div>
      </div>

      {selectedPaperForModal && (
        <PaperDetailModal
          paper={selectedPaperForModal}
          onClose={() => setSelectedPaperForModal(null)}
        />
      )}
    </div>
  );
};
