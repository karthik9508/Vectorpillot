-- VectorPilot multi-page documents.
-- Adds an optional JSONB page list; existing single-page rows remain valid and
-- are treated as one-page documents until they are saved again.
-- Apply this migration in the Supabase SQL Editor or with `supabase db push`.

alter table public.documents
  add column if not exists pages jsonb not null default '[]'::jsonb;

alter table public.documents
  drop constraint if exists documents_pages_array;

alter table public.documents
  add constraint documents_pages_array check (jsonb_typeof(pages) = 'array');
