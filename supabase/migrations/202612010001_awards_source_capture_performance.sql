-- Preserve the source document contract while avoiding repeated wide JSON scans.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create or replace function public.award_source_document(p_year integer,p_scope jsonb) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare k text:=public.resource_digest(p_scope::text);policy_value jsonb;policy_id uuid;controller_version bigint;head_version bigint;transfers jsonb;
 records jsonb;settings_value jsonb;manual_value jsonb;fund_references jsonb;ipo_references jsonb;periods jsonb:='[]';q text;period public.reportorial_periods%rowtype;ev jsonb;
 baseline public.award_result_versions%rowtype;baseline_value jsonb;dependencies jsonb:='[]';document jsonb;fund_keys text[];ipo_keys text[];
begin
 if p_year is null or p_year not between 1900 and 9999 then raise exception 'Choose an Awards Year.' using errcode='22023';end if;
 select v.policy,v.id into policy_value,policy_id from public.award_policy_heads h join public.award_policy_versions v on v.id=h.policy_id where h.awards_year=p_year and h.scope_key=k;
 if policy_value is null then policy_value:=jsonb_build_object('schemaVersion',1,'mode','Legacy','awardsYear',p_year,'physicalStart',p_year::text||'-01-01','physicalCutoff',p_year::text||'-11-15','financialStart',p_year::text||'-01-01','financialCutoff',p_year::text||'-10-15','transitionApproved',false,'baselineResultId',null,'formulaVersion','awards-v2');end if;
 perform public.award_validate_policy(p_year,policy_value);
 if policy_value->>'mode'='Cutoff' and policy_value->'baselineResultId'='null'::jsonb and exists(select 1 from public.award_result_heads h join public.award_result_versions r on r.id=h.active_result_id where h.awards_year=p_year-1 and h.scope_key=k and r.snapshot->'policy'->>'mode'='Cutoff') then
   raise exception 'Select the preceding finalized baseline before continuing the annual recognition cycle.' using errcode='22023';
 end if;
 if policy_value->'baselineResultId'<>'null'::jsonb then
   select r.* into baseline from public.award_result_versions r where r.awards_year=p_year-1 and r.scope_key=k and r.id=(policy_value->>'baselineResultId')::uuid;
   if not found then raise exception 'The selected finalized baseline is unavailable. Review the annual policy.' using errcode='40001';end if;
   if baseline.snapshot->'policy'->>'mode' is distinct from 'Cutoff' then raise exception 'Review the opening transition instead of carrying a legacy calculation as a cutoff baseline.' using errcode='22023';end if;
   if (policy_value->>'physicalStart')::date<>(baseline.snapshot->'policy'->>'physicalCutoff')::date+1 or (policy_value->>'financialStart')::date<>(baseline.snapshot->'policy'->>'financialCutoff')::date+1 then raise exception 'Recognition windows must continue from the selected baseline without gaps or overlap.' using errcode='22023';end if;
   baseline_value:=jsonb_build_object('id',baseline.id,'awardsYear',baseline.awards_year,'policy',baseline.snapshot->'policy','carryHash',baseline.carry_hash,'carry',coalesce(baseline.snapshot->'carry','[]'),'recognizedEvents',coalesce(baseline.snapshot->'recognizedEvents','[]'),'sourceDataAsOf',baseline.source_data_as_of);
   dependencies:=jsonb_build_array(jsonb_build_object('awardsYear',baseline.awards_year,'carryHash',baseline.carry_hash,'resultId',baseline.id));
 end if;
 select coalesce(version,0) into controller_version from public.award_controller_state;
 select coalesce(version,0) into head_version from public.award_result_heads where awards_year=p_year and scope_key=k;
 select coalesce(settings,'{}') into settings_value from public.award_ranking_settings where settings_key='awards_and_rankings';
 select coalesce(jsonb_agg(to_jsonb(m) order by m.period,m.operating_unit),'[]') into manual_value from public.award_manual_scores m where m.fund_year=p_year and p_scope->'ous' ? m.operating_unit;
 with raw as (
   select 'subprojects' entity_type,to_jsonb(t) body from public.subprojects t where p_scope->'ous' ? t."operatingUnit"
   union all select 'activities',to_jsonb(t) from public.activities t where p_scope->'ous' ? t."operatingUnit"
   union all select 'office_requirements',to_jsonb(t) from public.office_requirements t where p_scope->'ous' ? t."operatingUnit"
   union all select 'staffing_requirements',to_jsonb(t) from public.staffing_requirements t where p_scope->'ous' ? t."operatingUnit"
   union all select 'other_program_expenses',to_jsonb(t) from public.other_program_expenses t where p_scope->'ous' ? t."operatingUnit"
 ), scoped as not materialized (
   select entity_type,body from raw
   where coalesce(body->>'workflow_status','APPROVED')='APPROVED'
     and (nullif(body->>'budgetItemTransferId','') is null or body->>'workflow_status'='APPROVED')
     and (p_scope->'tiers'='null'::jsonb or p_scope->'tiers' ? (body->>'tier'))
     and (p_scope->'fundTypes'='null'::jsonb or p_scope->'fundTypes' ? (body->>'fundType'))
     and (p_scope->'fundSources'='null'::jsonb or p_scope->'fundSources' ? public.award_source_fund_key(body))
     and (p_scope->'sourceFundYears'='null'::jsonb or p_scope->'sourceFundYears' ? coalesce(body->>'fundingYear',body->>'fundYear'))
 ), identities as materialized (
   select entity_type,body->>'id' parent_id,body->>'operatingUnit' operating_unit from scoped
 ), bundled as materialized (select public.award_source_parent(entity_type,body) value from scoped), selected as (
   select value from bundled where public.award_source_relevant(value,p_year,policy_value)
     or exists(select 1 from jsonb_array_elements(coalesce(baseline_value->'carry','[]')) c where c->>'entityType'=value->>'entityType' and c->>'parentId'=value->'record'->>'id'
       and (c->>'kind'='physical' or coalesce((c->>'closingAllotment')::numeric,0)<>0 or coalesce((c->>'closingUnpaidObligations')::numeric,0)<>0 or coalesce((c->>'targetClosing')::numeric,0)<>0))
   order by value->>'entityType',(value->'record'->>'id')::bigint limit 10001
 ) select coalesce((select jsonb_agg(value order by value->>'entityType',(value->'record'->>'id')::bigint) from selected),'[]'),
   coalesce((select jsonb_agg(link order by link->>'resolvedAt',link->>'id') from (
     select jsonb_build_object('id',t.id,'entityType',s.entity_type,'sourceId',t.source_id::text,'destinationId',t.destination_id::text,'itemIds',to_jsonb(t.selected_item_ids),
       'sourceOu',s.operating_unit,'destinationOu',d.operating_unit,'resolvedAt',t.resolved_at) link
     from public.budget_item_transfers t join identities s on s.entity_type=case t.source_type when 'activity' then 'activities' else 'subprojects' end and s.parent_id=t.source_id::text
     join identities d on d.entity_type=s.entity_type and d.parent_id=t.destination_id::text
     where t.status='applied' order by t.resolved_at,t.id limit 20001
   ) edges),'[]') into records,transfers;
 if jsonb_array_length(records)>10000 then raise exception 'The Awards source scope is too large. Select a narrower comparison scope.' using errcode='54000';end if;
 if jsonb_array_length(transfers)>20000 then raise exception 'The Awards transfer lineage exceeds the capture limit. Narrow the comparison scope.' using errcode='54000';end if;
 -- Extract identity keys once rather than rescanning every captured record per reference.
 select array_agg(distinct public.award_source_fund_key(p->'record')) into fund_keys from jsonb_array_elements(records) p;
 select array_agg(distinct id_value) into ipo_keys from (
   select p->'record'->>'ipo_id' id_value from jsonb_array_elements(records) p where p->>'entityType'='subprojects'
   union all
   select id_value from jsonb_array_elements(records) p cross join lateral jsonb_array_elements_text(
     case when p->>'entityType'='activities' and jsonb_typeof(p->'record'->'participating_ipo_ids')='array' then p->'record'->'participating_ipo_ids' else '[]'::jsonb end) id_value
 ) ids;
 select coalesce(jsonb_agg(public.dcf_project_embedded('fundSource',to_jsonb(f)) order by f.uid),'[]') into fund_references from public.ref_fund_sources f
 where p_scope->'fundSources' ? f.uid or f.uid=any(fund_keys);
 select coalesce(jsonb_agg(public.dcf_project_embedded('ipo-reference',to_jsonb(i)) order by i.id),'[]') into ipo_references from public.ipos i
 where i.id::text=any(ipo_keys);
 foreach q in array array['Q1','Q2','Q3','Q4'] loop
   select * into period from public.reportorial_periods where reporting_year=p_year and quarter=q;
   ev:=null;
   if period.source='Repository' then
     if period.state='Finalized' then select evidence into ev from public.reportorial_snapshots where id=period.snapshot_id;
       if ev is null then raise exception 'Finalized Repository evidence is unavailable.' using errcode='55000';end if;
     else ev:=public.resource_reportorial_live(p_year,q,statement_timestamp())-'cutoff';end if;
     ev:=ev||jsonb_build_object('rows',coalesce((select jsonb_agg(v order by v->>'operating_unit') from jsonb_array_elements(coalesce(ev->'rows','[]')) v where p_scope->'ous' ? (v->>'operating_unit')),'[]'),
       'evidence',coalesce((select jsonb_agg(v order by v->>'operating_unit',v->>'entry_id') from jsonb_array_elements(coalesce(ev->'evidence','[]')) v where p_scope->'ous' ? (v->>'operating_unit')),'[]'));
   end if;
   periods:=periods||jsonb_build_array(jsonb_build_object('quarter',q,'source',coalesce(period.source,'Manual'),'state',coalesce(period.state,'Open'),'version',coalesce(period.version,0),'snapshotId',period.snapshot_id,'summary',ev));
 end loop;
 document:=jsonb_build_object('schemaVersion',1,'awardsYear',p_year,'scope',p_scope,'scopeKey',k,'policy',policy_value,'policyId',policy_id,'policyVersion',(select version from public.award_policy_versions where id=policy_id),'controllerVersion',coalesce(controller_version,0),'headVersion',coalesce(head_version,0),'settings',coalesce(settings_value,'{}'),'manual',manual_value,'records',records,'transferLinks',transfers,'fundSourceReferences',fund_references,'ipoReferences',ipo_references,'reportorialPeriods',periods,'baseline',baseline_value,'dependencies',dependencies);
 if octet_length(document::text)>20000000 then raise exception 'The Awards source evidence exceeds the safe capture size. Narrow the scope.' using errcode='54000';end if;
 return document;
end $$;

-- PostgREST reads these entry-point settings before starting the RPC statement.
-- The installation timeout above alone would not affect later API requests.
alter function public.award_capture_sources(text,integer,jsonb) set statement_timeout='30s';
alter function public.award_refresh_capture(text,uuid) set statement_timeout='30s';
alter function public.award_commit_calculated(text,uuid,jsonb,uuid,text) set statement_timeout='30s';
notify pgrst,'reload schema';
commit;
