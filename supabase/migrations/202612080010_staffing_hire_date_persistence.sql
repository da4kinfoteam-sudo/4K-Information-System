-- Correct Staffing Date Hired classification without changing existing records.
-- Existing signatures, security settings and execution privileges are retained.
begin;
set local lock_timeout='5s';

create or replace function public.dcf_check_field_change(p_actor public.users,p_type text,p_record jsonb,p_field text,p_value jsonb,p_reason text,p_source text,p_create boolean default false) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare action_name text; old_value jsonb:=case when p_create then null else public.dcf_project_record(p_type,p_record)->p_field end; old_line jsonb; line jsonb; month_value text; financial_changed boolean; physical_date boolean; begin
  if p_field in ('details','expenses') then
    if jsonb_typeof(p_value) is distinct from 'array' then raise exception 'Budget items must be an array.'; end if;
    if exists(select 1 from jsonb_array_elements(p_value) x where nullif(x->>'id','') is null)
      or exists(select 1 from jsonb_array_elements(p_value) x group by x->>'id' having count(*)>1) then raise exception 'Budget item identities must be unique and nonempty.'; end if;
    if public.dcf_project_embedded('budget',p_value) is distinct from p_value then raise exception 'Unsupported budget-item fields cannot be changed through this operation.' using errcode='42501'; end if;
    if p_create or public.dcf_line_plans(p_value) is distinct from public.dcf_line_plans(old_value) then
      -- The ordinary create gate allows its initial plan even when imported as Ongoing.
      if not p_create then perform public.dcf_check_action(p_actor,p_type,p_record,'editBudget',p_reason); end if;
    end if;
    if public.dcf_line_actuals(p_value,'physical') is distinct from public.dcf_line_actuals(old_value,'physical') then
      perform public.dcf_check_action(p_actor,p_type,p_record,'editPhysicalAccomplishment',p_reason);
      for line in select value from jsonb_array_elements(p_value) loop
        select value into old_line from jsonb_array_elements(coalesce(nullif(old_value,'null'),'[]')) where value->>'id'=line->>'id';
        if public.dcf_actual_fragment(line,'physical') is distinct from public.dcf_actual_fragment(old_line,'physical') then
          month_value:=coalesce(nullif(line->>'actualDeliveryDate',''),nullif(old_line->>'actualDeliveryDate',''));
          perform public.dcf_check_action(p_actor,p_type,p_record,'editPhysicalAccomplishment',p_reason,month_value);
        end if;
      end loop;
    end if;
    for line in select value from jsonb_array_elements(p_value) loop
      select value into old_line from jsonb_array_elements(coalesce(nullif(old_value,'null'),'[]')) where value->>'id'=line->>'id';
      financial_changed:=public.dcf_actual_fragment(line,'financial') is distinct from public.dcf_actual_fragment(old_line,'financial');
      if financial_changed then
        perform public.dcf_check_action(p_actor,p_type,p_record,'editFinancialAccomplishment',p_reason);
        if not p_create then raise exception 'Financial actuals must use explicit entry operations, not a budget-item replacement.' using errcode='42501'; end if;
        foreach month_value in array array[nullif(line->>'actualObligationDate',''),nullif(line->>'actualDisbursementDate','')] loop
          if month_value is not null then perform public.dcf_check_action(p_actor,p_type,p_record,'editFinancialAccomplishment',p_reason,month_value); end if;
        end loop;
        for month_value in select value->>'date' from jsonb_array_elements(coalesce(nullif(line->'obligations','null'),'[]')||coalesce(nullif(line->'disbursements','null'),'[]')) loop
          perform public.dcf_check_action(p_actor,p_type,p_record,'editFinancialAccomplishment',p_reason,month_value);
        end loop;
      end if;
    end loop;
    return;
  end if;
  physical_date:=p_field='actualObligationDate' and (p_type='staffing_requirements' or (p_type='office_requirements' and p_source in ('physical','physical-acf','physical-accomplishment')));
  financial_changed:=p_field in ('obligations','disbursements','actualAmount','actualObligationAmount','actualDisbursementAmount','actualDisbursementDate') or p_field like 'actualDisbursement%' or (p_field='actualObligationDate' and not physical_date);
  if financial_changed then
    if p_create and p_value in ('null'::jsonb,'0'::jsonb,'""'::jsonb,'[]'::jsonb) then return; end if;
    perform public.dcf_check_action(p_actor,p_type,p_record,'editFinancialAccomplishment',p_reason);
    if not p_create then raise exception 'Financial actuals must use explicit entry operations.' using errcode='42501'; end if;
    if p_field in ('actualObligationDate','actualDisbursementDate') then perform public.dcf_check_action(p_actor,p_type,p_record,'editFinancialAccomplishment',p_reason,nullif(p_value#>>'{}','')); end if;
    if p_field in ('obligations','disbursements') then
      for month_value in select value->>'date' from jsonb_array_elements(p_value) loop perform public.dcf_check_action(p_actor,p_type,p_record,'editFinancialAccomplishment',p_reason,month_value); end loop;
    end if;
    return;
  end if;
  action_name:=case when p_field like 'actual%' or p_field in ('accomplishmentRemarks','catchUpPlanRemarks') then 'editPhysicalAccomplishment'
    when p_field in ('fundYear','fundingYear','fundType','tier','fundSource','fundSourceUid','numberOfUnits','pricePerUnit','amount','annualSalary','obligationDate','disbursementDate','physicalDeliveryDate') or p_field like 'disbursement%' then 'editBudget' else 'editDetails' end;
  if p_create and (action_name<>'editPhysicalAccomplishment' or p_value in ('null'::jsonb,'0'::jsonb,'""'::jsonb,'false'::jsonb)) then return; end if;
  if p_source in ('physical','physical-acf','physical-accomplishment') and p_field in ('date','endDate','participantsMale','participantsFemale') then action_name:='editBudget'; end if;
  month_value:=case when action_name='editPhysicalAccomplishment' and p_field in ('actualDate','actualEndDate','actualCompletionDate','actualObligationDate') then coalesce(nullif(p_value#>>'{}',''),nullif(old_value#>>'{}','')) else null end;
  perform public.dcf_check_action(p_actor,p_type,p_record,action_name,p_reason,month_value);
end $$;

create or replace function public.dcf_apply_financial(p_actor public.users,p_type text,p_record jsonb,p_base jsonb,p_edits jsonb,p_reason text) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb:=p_record; edit jsonb; op jsonb; baseline jsonb; current_stage jsonb; entry jsonb; current_entry jsonb; intended jsonb; line jsonb; lines jsonb; item text; stage_value text; table_value text; date_column text; new_id bigint; mapped_id bigint; maps jsonb; entry_date text; item_ids text[]; total numeric; last_date text; arr jsonb; month_names text[]:=array['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']; i integer; begin
  if jsonb_typeof(p_edits) is distinct from 'array' then raise exception 'Invalid financial operations.'; end if;
  if exists(select 1 from jsonb_array_elements(p_edits) x group by x->>'itemId',x->>'stage' having count(*)>1) then raise exception 'Each financial stage may be changed only once per save.'; end if;
  for edit in select value from jsonb_array_elements(p_edits) loop
    stage_value:=edit->>'stage'; item:=nullif(edit->>'itemId','');
    if stage_value not in ('obligation','disbursement') or jsonb_typeof(edit->'operations') is distinct from 'array' then raise exception 'Invalid financial stage.'; end if;
    if jsonb_array_length(edit->'operations')=0 then continue; end if;
    perform public.dcf_check_action(p_actor,p_type,r,'editFinancialAccomplishment',p_reason);
    if p_type in ('activities','subprojects','staffing_requirements') and item is not null then
      select value into line from jsonb_array_elements(coalesce(r->case when p_type='subprojects' then 'details' else 'expenses' end,'[]')) where value->>'id'=item;
      if line is null or coalesce((line->>'isCancelled')::boolean,false) or coalesce((line->>'isSuperseded')::boolean,false) then raise exception 'The financial item is unavailable, cancelled or superseded.' using errcode='40001'; end if;
      if line->>'fundingOrigin'='SupplementalDraft' or (nullif(line->>'supplementUid','') is not null and line->>'supplementStatus' is distinct from 'APPROVED') then raise exception 'The supplement is not approved.' using errcode='42501'; end if;
    elsif p_type in ('activities','subprojects') or item is not null then raise exception 'The financial item identity is invalid.'; end if;
    baseline:=p_base->'financial'->'stages'->coalesce(item,'$parent')->stage_value;
    if baseline is null and item is not null and not exists(select 1 from jsonb_array_elements(coalesce(p_base->'record'->case when p_type='subprojects' then 'details' else 'expenses' end,'[]')) where value->>'id'=item) then baseline:='{"source":"legacy","entries":[]}'::jsonb; end if;
    current_stage:=public.dcf_financial_stage(p_type,r,item,stage_value);
    if baseline is null then raise exception 'The financial baseline is missing. Reopen before saving.' using errcode='40001'; end if;
    if baseline->>'source' is distinct from current_stage->>'source' then raise exception 'Financial storage changed. Reopen before saving.' using errcode='40001'; end if;
    table_value:=case when stage_value='obligation' then 'financial_obligations' else 'financial_disbursements' end; date_column:=case when stage_value='obligation' then 'obligation_date' else 'disbursement_date' end;
    maps:='{}';
    if current_stage->>'source'='legacy' then
      if baseline is distinct from current_stage then raise exception 'Legacy actuals changed. Reopen before saving.' using errcode='40001'; end if;
      for entry in select value from jsonb_array_elements(current_stage->'entries') loop
        entry_date:=nullif(entry->>'date','');
        if entry_date is null then select value->'value'->>'date' into entry_date from jsonb_array_elements(edit->'operations') where value->>'id'=entry->>'id' and value->>'action'='update'; end if;
        if entry_date is null then raise exception 'An existing legacy actual needs its date corrected before saving.'; end if;
        execute format('insert into public.%I(entity_type,parent_id,item_id,%I,amount,remarks) values($1,$2,$3,$4::date,$5,$6) returning id',table_value,date_column) into new_id using public.dcf_financial_type(p_type),(r->>'id')::bigint,item,entry_date,(entry->>'amount')::numeric,coalesce(entry->>'remarks','');
        maps:=maps||jsonb_build_object(entry->>'id',new_id);
        insert into public.dcf_financial_lineage values(p_type,(r->>'id')::bigint,coalesce(item,''),stage_value,entry->>'id',new_id,(select operation_id from public.dcf_revision_context where transaction_id=txid_current())) on conflict do nothing;
      end loop;
    end if;
    for op in select value from jsonb_array_elements(edit->'operations') loop
      if op->>'action' not in ('insert','update','delete') then raise exception 'Unsupported financial operation.'; end if;
      intended:=op->'value';
      if op->>'action'<>'insert' then
        if jsonb_typeof(op->'expected') is distinct from 'object' then raise exception 'The expected actual entry is required before an update or removal.' using errcode='40001'; end if;
        select value into entry from jsonb_array_elements(current_stage->'entries') where value->>'id'=op->>'id';
        if entry is null then raise exception 'This actual entry no longer exists. Reopen before saving.' using errcode='40001'; end if;
        if op ? 'expected' and jsonb_build_object('date',coalesce(entry->>'date',''),'amount',coalesce((entry->>'amount')::numeric,0),'remarks',coalesce(entry->>'remarks','')) is distinct from jsonb_build_object('date',coalesce(op->'expected'->>'date',''),'amount',coalesce((op->'expected'->>'amount')::numeric,0),'remarks',coalesce(op->'expected'->>'remarks','')) then raise exception 'This actual entry changed. Reopen before saving.' using errcode='40001'; end if;
        mapped_id:=coalesce((maps->>(op->>'id'))::bigint,case when op->>'id' ~ '^\d+$' then (op->>'id')::bigint end);
        if mapped_id is null then raise exception 'The actual entry identity is invalid.'; end if;
      end if;
      if op->>'action'<>'delete' then
        if nullif(intended->>'date','') is null or coalesce((intended->>'amount')::numeric,0)=0 then raise exception 'Actual entries require a valid date and nonzero amount.'; end if;
        if stage_value='disbursement' and (intended->>'amount')::numeric<0 then raise exception 'Disbursements cannot be negative.'; end if;
        if op->>'action'='insert' or intended->>'date' is distinct from entry->>'date' then perform public.dcf_check_action(p_actor,p_type,r,'editFinancialAccomplishment',p_reason,intended->>'date'); end if;
      end if;
      if op->>'action'='delete' then
        perform public.dcf_check_action(p_actor,p_type,r,'editFinancialAccomplishment',p_reason,entry->>'date');
        execute format('delete from public.%I where id=$1 and entity_type=$2 and parent_id=$3 and item_id::text is not distinct from $4',table_value) using mapped_id,public.dcf_financial_type(p_type),(r->>'id')::bigint,item;
      elsif op->>'action'='insert' then
        execute format('insert into public.%I(entity_type,parent_id,item_id,%I,amount,remarks) values($1,$2,$3,$4::date,$5,$6) returning id',table_value,date_column) into new_id using public.dcf_financial_type(p_type),(r->>'id')::bigint,item,intended->>'date',(intended->>'amount')::numeric,coalesce(intended->>'remarks','');
        if nullif(op->>'historicalId','') is not null then
          insert into public.dcf_financial_lineage values(p_type,(r->>'id')::bigint,coalesce(item,''),stage_value,op->>'historicalId',new_id,(select operation_id from public.dcf_revision_context where transaction_id=txid_current())) on conflict(entity_type,parent_id,item_id,stage,historical_id) do update set live_id=excluded.live_id,operation_id=excluded.operation_id;
        end if;
      else
        execute format('update public.%I set %I=$1::date,amount=$2,remarks=$3 where id=$4 and entity_type=$5 and parent_id=$6 and item_id::text is not distinct from $7',table_value,date_column) using intended->>'date',(intended->>'amount')::numeric,coalesce(intended->>'remarks',''),mapped_id,public.dcf_financial_type(p_type),(r->>'id')::bigint,item;
      end if;
    end loop;
    if p_type='activities' then insert into public.activity_financial_entry_state values((r->>'id')::bigint,item,stage_value) on conflict do nothing;
    elsif p_type='subprojects' then insert into public.subproject_financial_entry_state values((r->>'id')::bigint,item,stage_value) on conflict do nothing;
    else insert into public.dcf_financial_entry_state values(p_type,(r->>'id')::bigint,coalesce(item,''),stage_value) on conflict do nothing; end if;
    current_stage:=public.dcf_financial_stage(p_type,r,item,stage_value); arr:=current_stage->'entries';
    select coalesce(sum((value->>'amount')::numeric),0),max(nullif(value->>'date','')) into total,last_date from jsonb_array_elements(arr);
    intended:=jsonb_build_object(case when stage_value='obligation' then 'obligations' else 'disbursements' end,arr,case when stage_value='obligation' then 'actualObligationAmount' else 'actualDisbursementAmount' end,total,case when stage_value='obligation' then 'actualObligationDate' else 'actualDisbursementDate' end,last_date);
    if p_type not in ('activities','subprojects') and stage_value='disbursement' then
      for i in 1..12 loop select coalesce(sum((value->>'amount')::numeric),0) into total from jsonb_array_elements(arr) where extract(month from (value->>'date')::date)=i; intended:=intended||jsonb_build_object('actualDisbursement'||month_names[i],total); end loop;
    end if;
    -- The Staffing parent date records hiring, even for legacy root-ledger records.
    if p_type='staffing_requirements' and item is null and stage_value='obligation' then intended:=intended-'actualObligationDate'; end if;
    if item is null then r:=r||intended;
    else
      select jsonb_agg(case when value->>'id'=item then value||intended else value end order by ordinality) into lines from jsonb_array_elements(r->case when p_type='subprojects' then 'details' else 'expenses' end) with ordinality;
      r:=r||jsonb_build_object(case when p_type='subprojects' then 'details' else 'expenses' end,lines);
    end if;
  end loop;
  if p_type='staffing_requirements' and coalesce(jsonb_array_length(r->'expenses'),0)>0 then
    select coalesce(sum((value->>'actualObligationAmount')::numeric),0)
      into total from jsonb_array_elements(r->'expenses');
    -- Financial totals belong to the parent, but its date-hired field remains
    -- physical data; changing a financial month must not change hiring history.
    r:=r||jsonb_build_object('actualObligationAmount',total,'actualDisbursementAmount',(select coalesce(sum((value->>'actualDisbursementAmount')::numeric),0) from jsonb_array_elements(r->'expenses')));
  end if;
  return r;
end $$;

create or replace function public.dcf_check_retry_access(p_actor public.users,p_type text,p_current jsonb,p_base jsonb,p_changes jsonb,p_financial jsonb,p_create boolean) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare k text; v jsonb; needs_source boolean:=p_create; needs_physical boolean:=false; needs_financial boolean:=coalesce(p_financial,'[]')<>'[]'::jsonb; begin
  perform public.dcf_check_access(p_actor,p_type,p_current,false);
  if p_actor.role='Guest' then raise exception 'Write permission is no longer available.' using errcode='42501'; end if;
  for k,v in select * from jsonb_each(p_changes) loop
    if k in ('history','updated_at','created_at') then continue; end if;
    if k='workflow_status' and p_actor.role not in ('Super Admin','Administrator','Management') then raise exception 'Approval permission is no longer available.' using errcode='42501'; end if;
    if k in ('details','expenses') then
      needs_source:=needs_source or public.dcf_line_plans(v) is distinct from public.dcf_line_plans(coalesce(p_base->'record',p_base)->k);
      needs_physical:=needs_physical or public.dcf_line_actuals(v,'physical') is distinct from public.dcf_line_actuals(coalesce(p_base->'record',p_base)->k,'physical');
      needs_financial:=needs_financial or public.dcf_line_actuals(v,'financial') is distinct from public.dcf_line_actuals(coalesce(p_base->'record',p_base)->k,'financial');
    elsif p_type='staffing_requirements' and k='actualObligationDate' then needs_physical:=true;
    elsif k=any(public.dcf_financial_fields()) then needs_financial:=true;
    elsif k like 'actual%' then needs_physical:=true;
    else needs_source:=true; end if;
  end loop;
  if needs_source or (not needs_physical and not needs_financial) then perform public.dcf_check_access(p_actor,p_type,p_current,true); end if;
  if needs_physical then perform public.dcf_check_access(p_actor,p_type,p_current,true,'Accomplishment - Physical'); end if;
  if needs_financial then perform public.dcf_check_access(p_actor,p_type,p_current,true,'Accomplishment - Financial'); end if;
end $$;

commit;

