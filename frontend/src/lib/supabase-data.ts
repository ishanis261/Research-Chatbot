import { supabase } from './supabase-browser';
import type { ChatMessage, ChatSession, Paper, ProjectWorkspace, ResearchDomain, UploadedDoc } from './types';

async function currentUserId(): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error('Please sign in again.');
  return user.id;
}

export async function listWorkspaces(): Promise<ProjectWorkspace[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('workspaces').select('*').order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description || '',
    domain: row.domain as ResearchDomain,
    is_private: row.is_private,
    paper_count: 0,
    citation_count: 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
    tags: [],
  }));
}

export async function createWorkspace(input: { title: string; description: string; domain: ResearchDomain; is_private: boolean }): Promise<ProjectWorkspace> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const userId = await currentUserId();
  const { data, error } = await supabase.from('workspaces').insert({ user_id: userId, ...input }).select('*').single();
  if (error) throw new Error(error.message);
  return { id: data.id, title: data.title, description: data.description || '', domain: data.domain, is_private: data.is_private, paper_count: 0, citation_count: 0, created_at: data.created_at, updated_at: data.updated_at, tags: [] };
}

export async function updateWorkspace(id: string, updates: Partial<{ title: string; description: string; is_private: boolean }>): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('workspaces').update({ ...updates, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function listSavedPapers(): Promise<Paper[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('saved_papers').select('paper,reading_status,notes').order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map((row) => ({ ...row.paper, is_saved: true, reading_status: row.reading_status, notes: row.notes || '' }) as Paper);
}

export async function savePaper(paper: Paper, workspaceId?: string | null): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const userId = await currentUserId();
  const { error } = await supabase.from('saved_papers').upsert({ user_id: userId, workspace_id: workspaceId || null, paper_id: paper.id, paper, reading_status: paper.reading_status || 'to_read', notes: paper.notes || '' }, { onConflict: 'user_id,paper_id' });
  if (error) throw new Error(error.message);
}

export async function unsavePaper(paperId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('saved_papers').delete().eq('paper_id', paperId);
  if (error) throw new Error(error.message);
}

export async function listChatSessions(): Promise<ChatSession[]> {
  if (!supabase) return [];
  const { data: sessions, error: sessionError } = await supabase.from('chat_sessions').select('*').order('updated_at', { ascending: false });
  if (sessionError) throw new Error(sessionError.message);
  if (!sessions?.length) return [];
  const ids = sessions.map((session) => session.id);
  const { data: messages, error: messageError } = await supabase.from('chat_messages').select('*').in('session_id', ids).order('created_at', { ascending: true });
  if (messageError) throw new Error(messageError.message);
  return sessions.map((session) => ({
    id: session.id,
    title: session.title,
    domain: session.specialized_agent_role === 'general_researcher' ? 'computer_science_ai' : 'computer_science_ai',
    document_id: 'all',
    workspace_id: session.workspace_id,
    created_at: session.created_at,
    updated_at: session.updated_at,
    messages: (messages || []).filter((message) => message.session_id === session.id).map((message): ChatMessage => ({
      id: message.id,
      session_id: message.session_id,
      sender: message.sender,
      content: message.content,
      timestamp: message.created_at,
      is_suggestion: message.is_suggestion,
      has_medical_content: message.has_medical_content,
      citations: message.metadata?.citations,
      papers: message.metadata?.papers,
      sources: message.metadata?.sources,
      followups: message.metadata?.followups,
      retrieval_mode: message.metadata?.retrieval_mode,
      model_used: message.metadata?.model_used,
      finish_reason: message.metadata?.finish_reason,
      is_complete: message.metadata?.is_complete,
      continuation_count: message.metadata?.continuation_count,
      filters_detected: message.metadata?.filters_detected,
    })),
  }));
}

export async function createChatSession(title: string, workspaceId: string | null, domain: ResearchDomain): Promise<ChatSession> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const userId = await currentUserId();
  let ownedWorkspace = workspaceId;
  if (!ownedWorkspace) {
    const { data: workspace } = await supabase.from('workspaces').select('id').eq('user_id', userId).order('created_at', { ascending: true }).limit(1).maybeSingle();
    ownedWorkspace = workspace?.id || null;
  }
  if (!ownedWorkspace) throw new Error('Create a research workspace before starting a persistent chat.');
  const { data, error } = await supabase.from('chat_sessions').insert({ workspace_id: ownedWorkspace, user_id: userId, title, specialized_agent_role: 'general_researcher' }).select('*').single();
  if (error) throw new Error(error.message);
  return { id: data.id, title: data.title, domain, document_id: 'all', workspace_id: ownedWorkspace, messages: [], created_at: data.created_at, updated_at: data.updated_at };
}

export async function appendChatMessage(sessionId: string, message: ChatMessage): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('chat_messages').insert({
    session_id: sessionId,
    sender: message.sender,
    content: message.content,
    is_suggestion: message.is_suggestion || false,
    has_medical_content: message.has_medical_content || false,
    metadata: {
      citations: message.citations,
      papers: message.papers,
      sources: message.sources,
      followups: message.followups,
      retrieval_mode: message.retrieval_mode,
      model_used: message.model_used,
      finish_reason: message.finish_reason,
      is_complete: message.is_complete,
      continuation_count: message.continuation_count,
      filters_detected: message.filters_detected,
    },
  });
  if (error) throw new Error(error.message);
}
