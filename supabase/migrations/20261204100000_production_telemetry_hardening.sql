-- Production hardening: correct pgcrypto schema qualification and per-key telemetry throttling.
alter table public.agent_api_keys
  add column if not exists rate_limit_window_started_at timestamptz,
  add column if not exists rate_limit_count integer not null default 0;
alter table public.agent_api_keys
  drop constraint if exists agent_api_keys_rate_limit_count_check;
alter table public.agent_api_keys
  add constraint agent_api_keys_rate_limit_count_check check (rate_limit_count >= 0);

create or replace function public.ingest_agent_event(
  p_api_key text,
  p_event_type text,
  p_payload jsonb default '{}'::jsonb,
  p_request_id text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_key public.agent_api_keys%rowtype; v_event_id uuid;
begin
  if p_api_key is null or length(p_api_key) < 32 or length(p_api_key) > 256 then
    raise exception 'Invalid API key' using errcode = '28000';
  end if;
  select * into v_key from public.agent_api_keys
  where key_hash = encode(extensions.digest(p_api_key, 'sha256'), 'hex')
    and revoked_at is null and (expires_at is null or expires_at > now())
    and 'events:write' = any(scopes)
  limit 1 for update;
  if not found then raise exception 'Invalid or revoked API key' using errcode = '28000'; end if;
  if v_key.rate_limit_window_started_at is null
     or v_key.rate_limit_window_started_at < now() - interval '1 minute' then
    update public.agent_api_keys set last_used_at=now(),rate_limit_window_started_at=now(),rate_limit_count=1 where id=v_key.id;
  elsif v_key.rate_limit_count >= 120 then
    raise exception 'API key rate limit exceeded' using errcode = 'P0001';
  else
    update public.agent_api_keys set last_used_at=now(),rate_limit_count=rate_limit_count+1 where id=v_key.id;
  end if;
  insert into public.agent_events(owner_id,agent_id,event_type,request_id,payload)
  values(v_key.owner_id,v_key.agent_id,p_event_type,p_request_id,coalesce(p_payload,'{}'::jsonb))
  returning id into v_event_id;
  return jsonb_build_object('accepted',true,'event_id',v_event_id);
end;
$$;
revoke all on function public.ingest_agent_event(text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.ingest_agent_event(text,text,jsonb,text) to service_role;
