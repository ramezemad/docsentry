-- DocSentry schema.
--
-- Tenant isolation is enforced by Postgres row-level security, not only by
-- WHERE clauses in application code. Every query that touches user data runs
-- inside a transaction that switches to the restricted role `docsentry_app`
-- and sets `app.user_id`. If the setting is missing, the policies match no
-- rows (fail closed).

create extension if not exists vector;
create extension if not exists pgcrypto;

-- Restricted role used for all tenant-scoped queries. NOLOGIN: the app
-- connects as the owner and switches with SET LOCAL ROLE, so RLS applies
-- even when the connecting role could bypass it.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'docsentry_app') then
    create role docsentry_app nologin nobypassrls;
  end if;
end
$$;
grant docsentry_app to current_user;

create table if not exists users (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('github', 'guest')),
  github_id   bigint unique,
  login       text not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz,
  check ((kind = 'github') = (github_id is not null))
);

create table if not exists sessions (
  -- SHA-256 of the session token. The raw token only lives in the
  -- user's httpOnly cookie, so a database leak does not leak sessions.
  token_hash  bytea primary key,
  user_id     uuid not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists sessions_user_idx on sessions(user_id);
create index if not exists sessions_expiry_idx on sessions(expires_at);

-- Current tenant, or null when unset. Policies compare against this.
create or replace function app_user_id() returns uuid
language sql stable
as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create table if not exists documents (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default app_user_id() references users(id) on delete cascade,
  filename           text not null,
  mime_type          text not null,
  size_bytes         integer not null,
  chunk_count        integer not null default 0,
  quarantined_count  integer not null default 0,
  flagged_count      integer not null default 0,
  created_at         timestamptz not null default now(),
  unique (id, user_id)
);
create index if not exists documents_user_idx on documents(user_id, created_at desc);

create table if not exists chunks (
  id               uuid primary key default gen_random_uuid(),
  document_id      uuid not null,
  user_id          uuid not null default app_user_id() references users(id) on delete cascade,
  ordinal          integer not null,
  content          text not null,
  tsv              tsvector generated always as (to_tsvector('english', content)) stored,
  embedding        vector(1024) not null,
  embedding_model  text not null,
  risk_score       real not null default 0,
  risk_flags       text[] not null default '{}',
  quarantined      boolean not null default false,
  -- Composite key: a chunk can only belong to a document of the same user,
  -- even though foreign-key checks themselves bypass RLS.
  foreign key (document_id, user_id) references documents(id, user_id) on delete cascade
);
create index if not exists chunks_user_idx on chunks(user_id);
create index if not exists chunks_document_idx on chunks(document_id, ordinal);
create index if not exists chunks_tsv_idx on chunks using gin(tsv);

alter table documents enable row level security;
alter table documents force row level security;
alter table chunks enable row level security;
alter table chunks force row level security;

drop policy if exists documents_owner on documents;
create policy documents_owner on documents
  using (user_id = app_user_id())
  with check (user_id = app_user_id());

drop policy if exists chunks_owner on chunks;
create policy chunks_owner on chunks
  using (user_id = app_user_id())
  with check (user_id = app_user_id());

grant usage on schema public to docsentry_app;
grant select, insert, delete on documents to docsentry_app;
grant select, insert, delete on chunks to docsentry_app;
grant update (chunk_count, quarantined_count, flagged_count) on documents to docsentry_app;

-- Public sample corpus copied into each guest workspace. Read-only for the
-- app role; embeddings are computed once by scripts/seed-samples.ts.
create table if not exists sample_documents (
  id                 uuid primary key default gen_random_uuid(),
  filename           text not null unique,
  mime_type          text not null,
  size_bytes         integer not null,
  chunk_count        integer not null,
  quarantined_count  integer not null,
  flagged_count      integer not null
);

create table if not exists sample_chunks (
  id               uuid primary key default gen_random_uuid(),
  document_id      uuid not null references sample_documents(id) on delete cascade,
  ordinal          integer not null,
  content          text not null,
  embedding        vector(1024) not null,
  embedding_model  text not null,
  risk_score       real not null,
  risk_flags       text[] not null,
  quarantined      boolean not null
);
grant select on sample_documents, sample_chunks to docsentry_app;

-- Sliding-window rate limiting. Buckets look like "ask:<user>" or
-- "guest-ip:<hmac>"; no raw IPs are stored.
create table if not exists rate_events (
  id          bigserial primary key,
  bucket      text not null,
  created_at  timestamptz not null default now()
);
create index if not exists rate_events_bucket_idx on rate_events(bucket, created_at);

create table if not exists schema_migrations (
  name        text primary key,
  applied_at  timestamptz not null default now()
);
