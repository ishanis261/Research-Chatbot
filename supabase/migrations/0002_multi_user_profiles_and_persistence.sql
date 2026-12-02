-- ResearchMind AI: multi-user persistence and private profile fields
alter table public.profiles
  add column if not exists username text unique,
  add column if not exists research_interests text[] not null default '{}',
  add column if not exists biography text,
  add column if not exists private_by_default boolean not null default true,
  add column if not exists enforce_doi_checks boolean not null default true;

alter table public.profiles
  add constraint profiles_username_format
  check (username is null or (username ~ '^[a-z0-9][a-z0-9._-]{2,31}$'));

create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (
    id, full_name, avatar_url, primary_domain, academic_role, private_by_default, enforce_doi_checks
  )
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', 'Researcher'),
    new.raw_user_meta_data->>'avatar_url',
    coalesce(new.raw_user_meta_data->>'primary_domain', 'computer_science_ai'),
    coalesce(new.raw_user_meta_data->>'academic_role', 'researcher'),
    true,
    true
  )
  on conflict (id) do update set
    full_name = excluded.full_name,
    avatar_url = excluded.avatar_url,
    primary_domain = excluded.primary_domain,
    updated_at = timezone('utc'::text, now());
  return new;
end;
$$ language plpgsql security definer;

create table if not exists public.saved_papers (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid references public.profiles(id) on delete cascade not null,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  paper_id text not null,
  paper jsonb not null,
  reading_status text not null default 'to_read'
    check (reading_status in ('to_read', 'reading', 'completed')),
  notes text,
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now()),
  unique(user_id, paper_id)
);

create table if not exists public.uploaded_documents (
  id text primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  filename text not null,
  inferred_title text,
  domain text,
  size_bytes bigint not null default 0,
  pages integer not null default 0,
  chunk_count integer not null default 0,
  storage_path text,
  status text not null default 'indexed'
    check (status in ('uploading', 'parsing', 'indexed', 'failed')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc'::text, now()),
  updated_at timestamptz not null default timezone('utc'::text, now())
);

create index if not exists idx_saved_papers_user on public.saved_papers(user_id);
create index if not exists idx_saved_papers_workspace on public.saved_papers(workspace_id);
create index if not exists idx_uploaded_documents_user on public.uploaded_documents(user_id);
create index if not exists idx_uploaded_documents_workspace on public.uploaded_documents(workspace_id);

alter table public.saved_papers enable row level security;
alter table public.uploaded_documents enable row level security;

create policy "Users can manage own saved papers"
  on public.saved_papers for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can manage own uploaded documents"
  on public.uploaded_documents for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('researchmind-pdfs', 'researchmind-pdfs', false, 20971520, array['application/pdf'])
on conflict (id) do update set
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = array['application/pdf'];

create policy "Users can read own private PDFs"
  on storage.objects for select
  using (bucket_id = 'researchmind-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can upload own private PDFs"
  on storage.objects for insert
  with check (bucket_id = 'researchmind-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can update own private PDFs"
  on storage.objects for update
  using (bucket_id = 'researchmind-pdfs' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'researchmind-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "Users can delete own private PDFs"
  on storage.objects for delete
  using (bucket_id = 'researchmind-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);
