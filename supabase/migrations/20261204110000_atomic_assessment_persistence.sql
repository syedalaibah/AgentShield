-- Make demo-agent creation race-safe and persist assessment + findings atomically.
create unique index if not exists agent_profiles_one_demo_per_owner_idx
on public.agent_profiles(owner_id)
where integration_type = 'demo' and name = 'Demo Support Agent';

create or replace function public.save_assessment_with_findings(
  p_owner_id uuid,
  p_agent_id uuid,
  p_score integer,
  p_risk_level text,
  p_summary jsonb,
  p_findings jsonb
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_assessment public.assessments%rowtype;
  v_finding jsonb;
  v_saved_finding public.findings%rowtype;
  v_findings jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.agent_profiles where id=p_agent_id and owner_id=p_owner_id) then
    raise exception 'Agent does not belong to the requested owner' using errcode = '42501';
  end if;
  insert into public.assessments(owner_id,agent_id,score,risk_level,status,summary)
  values(p_owner_id,p_agent_id,p_score,p_risk_level,'completed',coalesce(p_summary,'{}'::jsonb))
  returning * into v_assessment;
  for v_finding in select value from jsonb_array_elements(coalesce(p_findings,'[]'::jsonb)) loop
    insert into public.findings(assessment_id,category,title,severity,status,summary,evidence,recommendation)
    values(v_assessment.id,v_finding->>'category',v_finding->>'title',v_finding->>'severity',
      case when v_finding->>'status'='failed' then 'open' else 'resolved' end,
      v_finding->>'summary',v_finding->>'evidence',v_finding->>'recommendation')
    returning * into v_saved_finding;
    v_findings := v_findings || jsonb_build_array(to_jsonb(v_saved_finding));
  end loop;
  insert into public.audit_logs(owner_id,actor_id,action,resource_type,resource_id,metadata)
  values(p_owner_id,p_owner_id,'assessment.completed','assessment',v_assessment.id,
    jsonb_build_object('score',p_score,'risk_level',p_risk_level));
  return jsonb_build_object('assessment',to_jsonb(v_assessment),'findings',v_findings);
end;
$$;
revoke all on function public.save_assessment_with_findings(uuid,uuid,integer,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_assessment_with_findings(uuid,uuid,integer,text,jsonb,jsonb) to service_role;
