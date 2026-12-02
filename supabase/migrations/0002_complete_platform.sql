-- =============================================================================
-- Migration: 0002_complete_platform.sql
-- Project: ResearchMind AI
-- Description: Extends profiles (username, research interests, bio, preferences),
--              papers (library metadata, reading status, optional workspace),
--              chat_sessions (domain, linked paper), and configures private
--              Supabase Storage buckets with strict per-user RLS policies.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend Profiles for Complete Profile Management & Preferences
-- -----------------------------------------------------------------------------
alter table public.profiles
    add column if not exists username text,
    add column if not exists research_interests text[] not null default '{}',
    add column if not exists biography text,
    add column if not exists preferences jsonb not null default '{"privateByDefault": true, "enforceDoiChecks": true}'::jsonb;

create unique index if not exists idx_profiles_username_unique
    on public.profiles (lower(username))
    where username is not null and btrim(username) <> '';

-- Allow authenticated users to insert/upsert their own profile row cleanly
drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
    on public.profiles for insert
    with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
    on public.profiles for update
    using (auth.uid() = id)
    with check (auth.uid() = id);

-- Update auth trigger so registration metadata populates profile fields immediately
create or replace function public.handle_new_user()
returns trigger as $$
declare
    requested_domain text;
    requested_username text;
begin
    requested_domain := coalesce(new.raw_user_meta_data->>'primary_domain', 'computer_science_ai');
    if requested_domain not in (
        'engineering',
        'medical_healthcare',
        'biotechnology',
        'computer_science_ai',
        'agriculture',
        'science_environment',
        'social_sciences_humanities'
    ) then
        requested_domain := 'computer_science_ai';
    end if;

    requested_username := nullif(btrim(coalesce(new.raw_user_meta_data->>'username', '')), '');

    insert into public.profiles (
        id,
        full_name,
        username,
        avatar_url,
        institution,
        primary_domain
    )
    values (
        new.id,
        coalesce(nullif(btrim(new.raw_user_meta_data->>'full_name'), ''), 'Researcher'),
        requested_username,
        new.raw_user_meta_data->>'avatar_url',
        nullif(btrim(coalesce(new.raw_user_meta_data->>'institution', '')), ''),
        requested_domain
    )
    on conflict (id) do nothing;

    return new;
end;
$$ language plpgsql security definer;

-- -----------------------------------------------------------------------------
-- 2. Extend Papers Table (Saved Library Papers + Uploaded PDFs)
-- -----------------------------------------------------------------------------
alter table public.papers
    alter column workspace_id drop not null;

alter table public.papers
    add column if not exists source text,
    add column if not exists url text,
    add column if not exists open_access_pdf text,
    add column if not exists citation_count int,
    add column if not exists is_open_access boolean not null default false,
    add column if not exists is_peer_reviewed boolean,
    add column if not exists verification_status text not null default 'unverified',
    add column if not exists domain text,
    add column if not exists tags text[] not null default '{}',
    add column if not exists is_saved boolean not null default false,
    add column if not exists reading_status text not null default 'to_read',
    add column if not exists notes text;

do $$
begin
    if not exists (
        select 1 from pg_constraint where conname = 'papers_reading_status_check'
    ) then
        alter table public.papers
            add constraint papers_reading_status_check
            check (reading_status in ('to_read', 'reading', 'completed'));
    end if;
end $$;

create index if not exists idx_papers_user_saved
    on public.papers(user_id, is_saved)
    where is_saved = true;

-- Ensure paper_chunks can link cleanly even when workspace_id is null
alter table public.paper_chunks
    alter column workspace_id drop not null;

-- -----------------------------------------------------------------------------
-- 3. Extend Chat Sessions (Domain & Optional Linked PDF / Workspace)
-- -----------------------------------------------------------------------------
alter table public.chat_sessions
    alter column workspace_id drop not null;

alter table public.chat_sessions
    add column if not exists domain text not null default 'computer_science_ai',
    add column if not exists document_id uuid references public.papers(id) on delete set null;

create index if not exists idx_chat_sessions_user
    on public.chat_sessions(user_id, updated_at desc);

-- Ensure explicit WITH CHECK clauses on user-owned tables
drop policy if exists "Users can manage own workspaces" on public.workspaces;
create policy "Users can manage own workspaces"
    on public.workspaces for all
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can manage own papers" on public.papers;
create policy "Users can manage own papers"
    on public.papers for all
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "Users can manage own chat sessions" on public.chat_sessions;
create policy "Users can manage own chat sessions"
    on public.chat_sessions for all
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 4. Private Storage for Uploaded PDFs & User-Scoped Avatars
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'research-pdfs',
    'research-pdfs',
    false,
    20971520,
    array['application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = 20971520,
    allowed_mime_types = array['application/pdf'];

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'profile-avatars',
    'profile-avatars',
    true,
    2097152,
    array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = true,
    file_size_limit = 2097152,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

-- Private PDF Storage RLS: users may only read/upload/update/delete inside <auth.uid()>/...
drop policy if exists "Users can view own private PDFs" on storage.objects;
create policy "Users can view own private PDFs"
    on storage.objects for select
    to authenticated
    using (
        bucket_id = 'research-pdfs'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "Users can upload own private PDFs" on storage.objects;
create policy "Users can upload own private PDFs"
    on storage.objects for insert
    to authenticated
    with check (
        bucket_id = 'research-pdfs'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "Users can update own private PDFs" on storage.objects;
create policy "Users can update own private PDFs"
    on storage.objects for update
    to authenticated
    using (
        bucket_id = 'research-pdfs'
        and (storage.foldername(name))[1] = auth.uid()::text
    )
    with check (
        bucket_id = 'research-pdfs'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "Users can delete own private PDFs" on storage.objects;
create policy "Users can delete own private PDFs"
    on storage.objects for delete
    to authenticated
    using (
        bucket_id = 'research-pdfs'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

-- Profile avatars: public read, strict user-folder write/delete
drop policy if exists "Public can view profile avatars" on storage.objects;
create policy "Public can view profile avatars"
    on storage.objects for select
    using (bucket_id = 'profile-avatars');

drop policy if exists "Users can manage own profile avatars" on storage.objects;
create policy "Users can manage own profile avatars"
    on storage.objects for insert
    to authenticated
    with check (
        bucket_id = 'profile-avatars'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "Users can update own profile avatars" on storage.objects;
create policy "Users can update own profile avatars"
    on storage.objects for update
    to authenticated
    using (
        bucket_id = 'profile-avatars'
        and (storage.foldername(name))[1] = auth.uid()::text
    )
    with check (
        bucket_id = 'profile-avatars'
        and (storage.foldername(name))[1] = auth.uid()::text
    );

drop policy if exists "Users can delete own profile avatars" on storage.objects;
create policy "Users can delete own profile avatars"
    on storage.objects for delete
    to authenticated
    using (
        bucket_id = 'profile-avatars'
        and (storage.foldername(name))[1] = auth.uid()::text
    );
