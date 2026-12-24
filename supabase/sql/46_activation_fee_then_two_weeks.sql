-- Hifreety | 46 | Activation: pay the Activation Fee, then the first two weeks together within 48 hours
-- Owner rule, 24 December 2026. Before this, the first contribution also took a first week together with the fee, so a
-- member paid three weeks to start. Now a FIRST contribution (account activation) takes only the fee and starts at week 0;
-- pay_activation_advance() then pays weeks 1 and 2. Missing the window still cancels it with no refund.
-- Later contributions are unchanged: fee + first week together. No contribution existed when this was applied.
-- The live function is patched in place; every edit must match exactly once or nothing changes. Run after 45.
do $mig$
declare v text := pg_get_functiondef('public.create_savings_slot(uuid,text)'::regprocedure); e text[];
begin
  foreach e slice 1 in array array[
    ['if v_wallet.balance_kobo < v_package.registration_fee_kobo + v_package.weekly_amount_kobo then
    raise exception ''Insufficient wallet balance for the activation fee and first weekly thrift'';',
     'if v_wallet.balance_kobo < v_package.registration_fee_kobo + (case when v_state = ''inactive'' then 0 else v_package.weekly_amount_kobo end) then
    raise exception ''Insufficient wallet balance to start this contribution'';'],
    ['    1, case when v_package.duration_weeks = 1 then ''matured''',
     '    case when v_state = ''inactive'' then 0 else 1 end, case when v_package.duration_weeks = 1 and v_state <> ''inactive'' then ''matured'''],
    ['case when v_package.duration_weeks = 1 then null else v_next_local',
     'case when v_package.duration_weeks = 1 and v_state <> ''inactive'' then null else v_next_local'],
    ['  insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
  values (v_wallet.id,v_user,''slot_opening_contribution''',
     '  if v_state <> ''inactive'' then
  insert into public.wallet_ledger(wallet_id,member_id,kind,direction,amount_kobo,reference,description,metadata)
  values (v_wallet.id,v_user,''slot_opening_contribution'''],
    ['jsonb_build_object(''cycle'',1,''source'',''wallet''));',
     'jsonb_build_object(''cycle'',1,''source'',''wallet''));
  end if;'],
    ['  if v_package.duration_weeks = 1 then
    update', '  if v_package.duration_weeks = 1 and v_state <> ''inactive'' then
    update'],
    ['2), v_package.duration_weeks - 1);', '2), v_package.duration_weeks);'],
    ['''Pay '' || v_adv || '' weeks of Weekly Thrift together within ''',
     '''Pay your first '' || v_adv || '' weeks of Weekly Thrift together within '''],
    ['''Pay your first Weekly Thrift in advance to finish', '''Pay your first weeks of Weekly Thrift to finish']
  ] loop
    if (length(v) - length(replace(v, e[1], ''))) <> length(e[1]) then raise exception 'Edit does not match exactly once: %', left(e[1], 80); end if;
    v := replace(v, e[1], e[2]);
  end loop;
  execute v;
end $mig$;
