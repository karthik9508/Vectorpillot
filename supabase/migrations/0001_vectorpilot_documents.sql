-- VectorPilot documents (Stage 8)
-- Accounts and sessions are managed by Supabase Auth (`auth.users`).
-- Apply this migration in the Supabase SQL Editor or with `supabase db push`.

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  artboard jsonb not null check (jsonb_typeof(artboard) = 'object'),
  groups jsonb not null default '[]'::jsonb check (jsonb_typeof(groups) = 'array'),
  shapes jsonb not null default '[]'::jsonb check (jsonb_typeof(shapes) = 'array'),
  shape_count integer not null default 0 check (shape_count >= 0),
  version integer not null default 3,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists documents_owner_updated_idx
  on public.documents (owner_id, updated_at desc);

alter table public.documents enable row level security;

revoke all on table public.documents from anon;
grant select, insert, update, delete on table public.documents to authenticated;

drop policy if exists "Users can read their own documents" on public.documents;
create policy "Users can read their own documents"
  on public.documents for select
  to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists "Users can create their own documents" on public.documents;
create policy "Users can create their own documents"
  on public.documents for insert
  to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Users can update their own documents" on public.documents;
create policy "Users can update their own documents"
  on public.documents for update
  to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists "Users can delete their own documents" on public.documents;
create policy "Users can delete their own documents"
  on public.documents for delete
  to authenticated
  using ((select auth.uid()) = owner_id);
