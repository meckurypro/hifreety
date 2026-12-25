-- Owner decision, 25 December 2026: once a contribution is cleared, nothing new goes under it.
-- The member's next contribution starts a fresh chain with no parent (it never goes under a referrer either: only a member's
-- very first contribution does). A friend who starts while the inviter's last contribution is cleared waits, and is linked
-- when the inviter opens the next one.
do $mig$
declare v text; a text; b text;
begin
  v := pg_get_functiondef('public.create_savings_slots(uuid,text,integer)'::regprocedure);
  a := '  v_next_local := date_trunc(''week''';
  b := '  -- A cleared contribution is finished: nothing new goes under it, so the next one starts a fresh chain with no parent.
  if exists (select 1 from public.savings_slots where id = v_parent and status = ''cleared'') then v_parent := null; end if;

' || a;
  if (length(v) - length(replace(v, a, ''))) <> length(a) then raise exception 'create_savings_slots has changed'; end if;
  execute replace(v, a, b);
end $mig$;
