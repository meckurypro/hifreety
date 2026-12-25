-- The chain never leaves an invited friend unlinked.
-- Unchanged: own contributions chain in order (each is the parent of the next); a friend's first contribution goes under
-- the inviter's latest one; the inviter's next own contribution continues from their latest one.
-- Fixed:
-- 1. A friend who starts before the inviter has any contribution is linked as soon as the inviter starts one.
-- 2. A friend is never linked to a cancelled contribution, and is linked again if the inviter's activation was reversed.
-- 3. Two members cannot invite each other (directly or through others), which would make a loop.
-- 4. Cancelled contributions no longer appear in the chain or in its count.
do $mig$
declare v text; a text; b text;
begin
  v := pg_get_functiondef('public.create_savings_slots(uuid,text,integer)'::regprocedure);

  a := 'v_done boolean; v_adv integer; v_hours integer; v_i integer;';
  b := a || ' v_referrer uuid;';
  if position(a in v) = 0 then raise exception 'create_savings_slots has changed (declare)'; end if;
  v := replace(v, a, b);

  a := '  if v_parent is null then
    select s.id into v_parent from public.savings_slots s
      join public.profiles p on p.referred_by = s.member_id
     where p.id = v_user order by s.chain_index desc limit 1;
  end if;';
  b := '  -- Locks go from friend to inviter, and invitations cannot loop, so two people starting together wait their turn.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(''chain:'' || v_user::text, 0));
  if v_parent is null then
    select referred_by into v_referrer from public.profiles where id = v_user;
    if v_referrer is not null then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(''chain:'' || v_referrer::text, 0));
      select s.id into v_parent from public.savings_slots s
       where s.member_id = v_referrer and s.status <> ''cancelled'' order by s.chain_index desc limit 1;
    end if;
  end if;';
  if position(a in v) = 0 then raise exception 'create_savings_slots has changed (parent)'; end if;
  v := replace(v, a, b);

  a := '    v_parent := v_slot_id;
  end loop;';
  b := a || '

  -- Friends whose first contribution has no live parent (they started first, or our activation was reversed) join our latest one.
  update public.savings_slots c set parent_slot_id = v_slot_id
    from public.profiles f
   where f.referred_by = v_user and c.member_id = f.id and c.status <> ''cancelled''
     and c.chain_index = (select min(m.chain_index) from public.savings_slots m where m.member_id = f.id and m.status <> ''cancelled'')
     and not exists (select 1 from public.savings_slots p where p.id = c.parent_slot_id and p.status <> ''cancelled'');';
  if position(a in v) = 0 then raise exception 'create_savings_slots has changed (loop)'; end if;
  execute replace(v, a, b);

  v := pg_get_functiondef('public.claim_referral_code(text)'::regprocedure);
  a := '  update public.profiles set referred_by = v_referrer';
  b := '  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(''claim_referral'', 0));
  if exists (with recursive up(id) as (
               select referred_by from public.profiles where id = v_referrer
               union select p.referred_by from public.profiles p join up on p.id = up.id)
             select 1 from up where id = v_user) then return false; end if;
' || a;
  if position(a in v) = 0 then raise exception 'claim_referral_code has changed'; end if;
  execute replace(v, a, b);

  v := pg_get_functiondef('public.get_my_chain()'::regprocedure);
  a := 'where c.parent_slot_id = s.id), ''[]''::jsonb)';
  b := 'where c.parent_slot_id = s.id and c.status <> ''cancelled''), ''[]''::jsonb)';
  if position(a in v) = 0 then raise exception 'get_my_chain has changed (children)'; end if;
  v := replace(v, a, b);
  a := 'from public.savings_slots s where s.member_id = v_user), ''[]''::jsonb)';
  b := 'from public.savings_slots s where s.member_id = v_user and s.status <> ''cancelled''), ''[]''::jsonb)';
  if position(a in v) = 0 then raise exception 'get_my_chain has changed (list)'; end if;
  execute replace(v, a, b);
end $mig$;
