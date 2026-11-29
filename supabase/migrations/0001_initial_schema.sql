-- =============================================================================
-- Migration: 0001_initial_schema.sql
-- Project: ResearchMind AI
-- Description: Complete initial schema with multi-disciplinary academic support,
--              Row-Level Security (RLS), vector embeddings (pgvector), and RAG helpers.
-- =============================================================================

-- Enable essential extensions
create extension if not exists "uuid-ossp";
create extension if not exists "vector";

-- -----------------------------------------------------------------------------
-- 1. Profiles Table (Linked to Supabase Auth)
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    full_name text not null,
    avatar_url text,
    institution text,
    primary_domain text check (primary_domain in (
        'engineering',
        'medical_healthcare',
        'biotechnology',
        'computer_science_ai',
        'agriculture',
        'science_environment',
        'social_sciences_humanities'
    )),
    academic_role text default 'researcher',
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Trigger to automatically create a profile when a new user signs up in Supabase Auth
create or replace function public.handle_new_user()
returns trigger as $$
begin
    insert into public.profiles (id, full_name, avatar_url, primary_domain)
    values (
        new.id,
        coalesce(new.raw_user_meta_data->>'full_name', 'Researcher'),
        new.raw_user_meta_data->>'avatar_url',
        coalesce(new.raw_user_meta_data->>'primary_domain', 'computer_science_ai')
    );
    return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 2. Workspaces (Project Boundaries for User Isolation)
-- -----------------------------------------------------------------------------
create table if not exists public.workspaces (
    id uuid primary key default uuid_generate_v4(),
    user_id uuid references public.profiles(id) on delete cascade not null,
    title text not null,
    description text,
    domain text not null,
    is_private boolean default true not null,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_workspaces_user on public.workspaces(user_id);

-- -----------------------------------------------------------------------------
-- 3. Papers (Catalog of Discovered & Uploaded Papers)
-- -----------------------------------------------------------------------------
create table if not exists public.papers (
    id uuid primary key default uuid_generate_v4(),
    workspace_id uuid references public.workspaces(id) on delete cascade not null,
    user_id uuid references public.profiles(id) on delete cascade not null,
    title text not null,
    authors jsonb not null default '[]'::jsonb, -- array of {name, affiliation, orcid}
    abstract text,
    publication_year int,
    journal_or_conference text,
    doi text, -- verified against Crossref / OpenAlex
    arxiv_id text,
    pubmed_id text,
    openalex_id text,
    is_uploaded_pdf boolean default false,
    pdf_storage_path text, -- Supabase Storage private bucket path
    parsed_metadata jsonb default '{}'::jsonb, -- tables, figures, methodology labels
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_papers_workspace on public.papers(workspace_id);
create index if not exists idx_papers_user on public.papers(user_id);
create index if not exists idx_papers_doi on public.papers(doi);

-- -----------------------------------------------------------------------------
-- 4. Paper Chunks & Vector Embeddings (Hierarchical Chunking for RAG)
-- -----------------------------------------------------------------------------
create table if not exists public.paper_chunks (
    id uuid primary key default uuid_generate_v4(),
    paper_id uuid references public.papers(id) on delete cascade not null,
    workspace_id uuid references public.workspaces(id) on delete cascade not null,
    section_name text default 'body', -- abstract, methodology, results, discussion, conclusion
    page_number int,
    chunk_index int not null,
    content text not null,
    token_count int not null,
    embedding vector(768), -- Gemini text-embedding-004 dimension (768)
    metadata jsonb default '{}'::jsonb,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_chunks_paper on public.paper_chunks(paper_id);
create index if not exists idx_chunks_workspace on public.paper_chunks(workspace_id);
-- Fast Approximate Nearest Neighbor search via HNSW
create index if not exists idx_chunks_embedding_hnsw 
    on public.paper_chunks using hnsw (embedding vector_cosine_ops);

-- -----------------------------------------------------------------------------
-- 5. Chat Sessions & Grounded Messages
-- -----------------------------------------------------------------------------
create table if not exists public.chat_sessions (
    id uuid primary key default uuid_generate_v4(),
    workspace_id uuid references public.workspaces(id) on delete cascade not null,
    user_id uuid references public.profiles(id) on delete cascade not null,
    title text not null default 'Research Conversation',
    specialized_agent_role text default 'general_researcher',
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_chat_sessions_workspace on public.chat_sessions(workspace_id);

create table if not exists public.chat_messages (
    id uuid primary key default uuid_generate_v4(),
    session_id uuid references public.chat_sessions(id) on delete cascade not null,
    sender text check (sender in ('user', 'assistant', 'system')) not null,
    content text not null,
    is_suggestion boolean default false, -- Rule: AI suggestions clearly flagged
    has_medical_content boolean default false, -- Rule: Clinical non-diagnostic banner
    metadata jsonb default '{}'::jsonb,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_messages_session on public.chat_messages(session_id);

-- -----------------------------------------------------------------------------
-- 6. Traceable Message Citations (Grounding & Anti-Hallucination)
-- -----------------------------------------------------------------------------
create table if not exists public.message_citations (
    id uuid primary key default uuid_generate_v4(),
    message_id uuid references public.chat_messages(id) on delete cascade not null,
    paper_id uuid references public.papers(id) on delete set null,
    chunk_id uuid references public.paper_chunks(id) on delete set null,
    doi text,
    citation_text text not null,
    page_number int,
    exact_quote text,
    verification_status text check (
        verification_status in ('verified_doi', 'verified_chunk', 'external_openalex', 'unverified')
    ) not null default 'unverified',
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_citations_message on public.message_citations(message_id);

-- -----------------------------------------------------------------------------
-- 7. Literature Reviews & Synthesis Matrices
-- -----------------------------------------------------------------------------
create table if not exists public.literature_reviews (
    id uuid primary key default uuid_generate_v4(),
    workspace_id uuid references public.workspaces(id) on delete cascade not null,
    user_id uuid references public.profiles(id) on delete cascade not null,
    title text not null,
    topic text not null,
    synthesis_markdown text not null,
    thematic_matrix jsonb not null default '[]'::jsonb,
    referenced_paper_ids uuid[] not null default '{}',
    created_at timestamp with time zone default timezone('utc'::text, now()) not null,
    updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_lit_reviews_workspace on public.literature_reviews(workspace_id);

-- -----------------------------------------------------------------------------
-- 8. Research Gaps & Novelty Analysis
-- -----------------------------------------------------------------------------
create table if not exists public.research_gaps (
    id uuid primary key default uuid_generate_v4(),
    workspace_id uuid references public.workspaces(id) on delete cascade not null,
    user_id uuid references public.profiles(id) on delete cascade not null,
    domain text not null,
    title text not null,
    description text not null,
    evidence_paper_ids uuid[] default '{}',
    gap_type text check (gap_type in (
        'methodological', 
        'empirical_contradiction', 
        'under_explored_sample', 
        'technological_lag', 
        'theoretical'
    )) not null,
    feasibility_score int check (feasibility_score between 1 and 10),
    is_ai_suggestion boolean default true,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_research_gaps_workspace on public.research_gaps(workspace_id);

-- -----------------------------------------------------------------------------
-- 9. Paper Comparisons (Side-by-side matrices)
-- -----------------------------------------------------------------------------
create table if not exists public.paper_comparisons (
    id uuid primary key default uuid_generate_v4(),
    workspace_id uuid references public.workspaces(id) on delete cascade not null,
    user_id uuid references public.profiles(id) on delete cascade not null,
    title text not null,
    compared_paper_ids uuid[] not null,
    comparison_matrix jsonb not null default '{}'::jsonb, -- methodology, dataset, metrics, limitations
    summary_markdown text,
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_paper_comparisons_workspace on public.paper_comparisons(workspace_id);

-- -----------------------------------------------------------------------------
-- 10. Saved Research Datasets
-- -----------------------------------------------------------------------------
create table if not exists public.saved_datasets (
    id uuid primary key default uuid_generate_v4(),
    workspace_id uuid references public.workspaces(id) on delete cascade not null,
    user_id uuid references public.profiles(id) on delete cascade not null,
    name text not null,
    source text not null, -- Kaggle, HuggingFace, Zenodo, Dryad, etc.
    source_url text not null,
    description text,
    size_info text,
    license text,
    associated_paper_ids uuid[] default '{}',
    created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_saved_datasets_workspace on public.saved_datasets(workspace_id);

-- =============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- Enforce strict private-by-default isolation for all user data
-- =============================================================================

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.papers enable row level security;
alter table public.paper_chunks enable row level security;
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;
alter table public.message_citations enable row level security;
alter table public.literature_reviews enable row level security;
alter table public.research_gaps enable row level security;
alter table public.paper_comparisons enable row level security;
alter table public.saved_datasets enable row level security;

-- Profiles: Users can view and update only their own profile
create policy "Users can view own profile"
    on public.profiles for select
    using (auth.uid() = id);

create policy "Users can update own profile"
    on public.profiles for update
    using (auth.uid() = id);

-- Workspaces: Strict ownership isolation
create policy "Users can manage own workspaces"
    on public.workspaces for all
    using (auth.uid() = user_id);

-- Papers: Accessible only by the owner
create policy "Users can manage own papers"
    on public.papers for all
    using (auth.uid() = user_id);

-- Paper Chunks: Accessible only if user owns the parent paper
create policy "Users can access chunks of own papers"
    on public.paper_chunks for all
    using (
        exists (
            select 1 from public.papers
            where public.papers.id = public.paper_chunks.paper_id
            and public.papers.user_id = auth.uid()
        )
    );

-- Chat Sessions & Messages: Owner access
create policy "Users can manage own chat sessions"
    on public.chat_sessions for all
    using (auth.uid() = user_id);

create policy "Users can access messages from own sessions"
    on public.chat_messages for all
    using (
        exists (
            select 1 from public.chat_sessions
            where public.chat_sessions.id = public.chat_messages.session_id
            and public.chat_sessions.user_id = auth.uid()
        )
    );

create policy "Users can access citations from own messages"
    on public.message_citations for all
    using (
        exists (
            select 1 from public.chat_messages
            join public.chat_sessions on public.chat_sessions.id = public.chat_messages.session_id
            where public.chat_messages.id = public.message_citations.message_id
            and public.chat_sessions.user_id = auth.uid()
        )
    );

-- Literature Reviews, Gaps, Comparisons, Datasets
create policy "Users can manage own literature reviews"
    on public.literature_reviews for all
    using (auth.uid() = user_id);

create policy "Users can manage own research gaps"
    on public.research_gaps for all
    using (auth.uid() = user_id);

create policy "Users can manage own paper comparisons"
    on public.paper_comparisons for all
    using (auth.uid() = user_id);

create policy "Users can manage own saved datasets"
    on public.saved_datasets for all
    using (auth.uid() = user_id);

-- =============================================================================
-- HELPER STORED FUNCTIONS (Vector Similarity Search / RAG)
-- =============================================================================

-- Hybrid / Dense Semantic Vector Search function for RAG
create or replace function public.match_paper_chunks(
    query_embedding vector(768),
    match_threshold float default 0.65,
    match_count int default 8,
    target_workspace_id uuid default null,
    target_paper_id uuid default null
)
returns table (
    id uuid,
    paper_id uuid,
    section_name text,
    page_number int,
    chunk_index int,
    content text,
    similarity float,
    metadata jsonb
)
language plpgsql
security definer
as $$
begin
    return query
    select
        pc.id,
        pc.paper_id,
        pc.section_name,
        pc.page_number,
        pc.chunk_index,
        pc.content,
        1 - (pc.embedding <=> query_embedding) as similarity,
        pc.metadata
    from public.paper_chunks pc
    join public.papers p on p.id = pc.paper_id
    where p.user_id = auth.uid()
      and (target_workspace_id is null or pc.workspace_id = target_workspace_id)
      and (target_paper_id is null or pc.paper_id = target_paper_id)
      and (1 - (pc.embedding <=> query_embedding)) > match_threshold
    order by pc.embedding <=> query_embedding
    limit match_count;
end;
$$;
