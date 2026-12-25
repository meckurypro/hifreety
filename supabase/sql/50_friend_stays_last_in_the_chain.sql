-- Owner decision, 25 December 2026: an invited friend always sits at the end of the inviter's chain.
-- Slot 3 -> friend becomes slot 3 -> slot 4 -> friend when the inviter opens slot 4. This also covers friends who had no
-- live parent (SQL 49). A friend stays put only where they have already earned a bonus, so one friend cannot pay twice.
do $mig$
declare v text; a text; b text;
begin
  v := pg_get_functiondef('public.create_savings_slots(uuid,text,integer)'::regprocedure);
  a := '-- Friends whose first contribution has no live parent (they started first, or our activation was reversed) join our latest one.';
  b := '-- Invited friends move to the end of our chain, except where they have already earned a bonus.';
  if position(a in v) = 0 then raise exception 'create_savings_slots has changed (comment)'; end if;
  v := replace(v, a, b);
  a := 'and not exists (select 1 from public.savings_slots p where p.id = c.parent_slot_id and p.status <> ''cancelled'');';
  b := 'and not exists (select 1 from public.savings_slots p where p.id = c.parent_slot_id and p.status = ''cleared'' and p.bonus_awarded);';
  if position(a in v) = 0 then raise exception 'create_savings_slots has changed (friends)'; end if;
  execute replace(v, a, b);
end $mig$;
