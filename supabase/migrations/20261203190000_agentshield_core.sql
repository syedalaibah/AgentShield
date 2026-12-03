-- Core AgentShield schema, RLS, API-key hashing and telemetry ingestion.
-- AgentShield database schema. Applied to the connected Supabase project.
-- All user-owned tables use RLS. Service-role credentials must remain backend-only.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.agent_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  framework text not null default 'custom',
  description text,
  integration_type text not null default 'sdk' check (integration_type in ('sdk','webhook','demo')),
  status text not null default 'active' check (status in ('active','paused','archived')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.agent_api_keys (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid not null references public.agent_profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default array['events:write']::text[],
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid references public.agent_profiles(id) on delete set null,
  score integer not null check (score between 0 and 100),
  risk_level text not null check (risk_level in ('low','medium','high','critical')),
  status text not null default 'completed' check (status in ('queued','running','completed','failed')),
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists public.findings (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  category text not null,
  title text not null,
  severity text not null check (severity in ('info','low','medium','high','critical')),
  status text not null default 'open' check (status in ('open','acknowledged','resolved','false_positive')),
  summary text,
  evidence text,
  recommendation text,
  created_at timestamptz not null default now()
);
create table if not exists public.agent_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid not null references public.agent_profiles(id) on delete cascade,
  event_type text not null check (char_length(event_type) between 1 and 100),
  request_id text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  resource_type text not null,
  resource_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists agent_profiles_owner_created_idx on public.agent_profiles(owner_id, created_at desc);
create index if not exists agent_api_keys_agent_active_idx on public.agent_api_keys(agent_id, created_at desc) where revoked_at is null;
create index if not exists agent_api_keys_owner_idx on public.agent_api_keys(owner_id);
create index if not exists assessments_owner_created_idx on public.assessments(owner_id, created_at desc);
create index if not exists assessments_agent_created_idx on public.assessments(agent_id, created_at desc);
create index if not exists findings_assessment_idx on public.findings(assessment_id);
create index if not exists agent_events_owner_created_idx on public.agent_events(owner_id, created_at desc);
create index if not exists agent_events_agent_created_idx on public.agent_events(agent_id, created_at desc);
create index if not exists audit_logs_owner_created_idx on public.audit_logs(owner_id, created_at desc);
create index if not exists audit_logs_actor_idx on public.audit_logs(actor_id);

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles for each row execute function public.set_updated_at();
drop trigger if exists agent_profiles_set_updated_at on public.agent_profiles;
create trigger agent_profiles_set_updated_at before update on public.agent_profiles for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'full_name'))
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.agent_profiles enable row level security;
alter table public.agent_api_keys enable row level security;
alter table public.assessments enable row level security;
alter table public.findings enable row level security;
alter table public.agent_events enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));
drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
drop policy if exists "Owners manage agents" on public.agent_profiles;
create policy "Owners manage agents" on public.agent_profiles for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "Owners manage API keys" on public.agent_api_keys;
create policy "Owners manage API keys" on public.agent_api_keys for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()) and exists (select 1 from public.agent_profiles a where a.id = agent_id and a.owner_id = (select auth.uid())));
drop policy if exists "Owners manage assessments" on public.assessments;
create policy "Owners manage assessments" on public.assessments for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()) and (agent_id is null or exists (select 1 from public.agent_profiles a where a.id = agent_id and a.owner_id = (select auth.uid()))));
drop policy if exists "Owners read findings" on public.findings;
create policy "Owners read findings" on public.findings for select to authenticated using (exists (select 1 from public.assessments a where a.id = assessment_id and a.owner_id = (select auth.uid())));
drop policy if exists "Owners update finding status" on public.findings;
create policy "Owners update finding status" on public.findings for update to authenticated using (exists (select 1 from public.assessments a where a.id = assessment_id and a.owner_id = (select auth.uid()))) with check (exists (select 1 from public.assessments a where a.id = assessment_id and a.owner_id = (select auth.uid())));
drop policy if exists "Owners read events" on public.agent_events;
create policy "Owners read events" on public.agent_events for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists "Owners read audit logs" on public.audit_logs;
create policy "Owners read audit logs" on public.audit_logs for select to authenticated using (owner_id = (select auth.uid()));

drop function if exists public.ingest_agent_event(text,text,jsonb,text);
create function public.ingest_agent_event(p_api_key text, p_event_type text, p_payload jsonb default '{}'::jsonb, p_request_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_key public.agent_api_keys%rowtype; v_event_id uuid;
begin
  if p_api_key is null or length(p_api_key) < 32 or length(p_api_key) > 256 then raise exception 'Invalid API key' using errcode = '28000'; end if;
  select * into v_key from public.agent_api_keys
  where key_hash = encode(digest(p_api_key, 'sha256'), 'hex') and revoked_at is null
    and (expires_at is null or expires_at > now()) and 'events:write' = any(scopes) limit 1;
  if not found then raise exception 'Invalid or revoked API key' using errcode = '28000'; end if;
  update public.agent_api_keys set last_used_at = now() where id = v_key.id;
  insert into public.agent_events(owner_id, agent_id, event_type, request_id, payload)
  values (v_key.owner_id, v_key.agent_id, p_event_type, p_request_id, coalesce(p_payload, '{}'::jsonb)) returning id into v_event_id;
  return jsonb_build_object('accepted', true, 'event_id', v_event_id);
end;
$$;
revoke all on function public.ingest_agent_event(text,text,jsonb,text) from public;
grant execute on function public.ingest_agent_event(text,text,jsonb,text) to anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;


-- Harden direct access to hashed API-key material and privileged RPC.
revoke all on public.agent_api_keys from anon, authenticated;
revoke all on function public.ingest_agent_event(text,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.ingest_agent_event(text,text,jsonb,text) to service_role;
revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;
