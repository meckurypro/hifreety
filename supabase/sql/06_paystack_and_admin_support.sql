-- Hifreety Savings | 06 | Paystack/admin support notes and helper routines
-- The application server must verify Paystack's x-paystack-signature using HMAC SHA512
-- over the exact raw request body before calling record_verified_paystack_topup().
-- Never accept a browser redirect as proof of payment. Never put the Paystack secret key here.

create or replace function public.admin_record_audit(
  p_action text, p_target_type text default null, p_target_id uuid default null, p_details jsonb default '{}'::jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  insert into public.admin_audit_log(admin_id,action,target_type,target_id,details)
  values(auth.uid(),p_action,p_target_type,p_target_id,coalesce(p_details,'{}'::jsonb)) returning id into v_id;
  return v_id;
end; $$;
revoke all on function public.admin_record_audit(text,text,uuid,jsonb) from public,anon;
grant execute on function public.admin_record_audit(text,text,uuid,jsonb) to authenticated;

-- Admins may review withdrawal requests via the RLS update policy. Only a trusted server
-- process should mark a request paid after verifying a transfer receipt/reference.
-- Recommended state transitions: pending -> approved/rejected; approved -> processing;
-- processing -> paid. A rejected request may not be marked paid.


-- Admin-reviewed payout state transition. For manual transfers, provide the bank/provider
-- transaction reference before setting status=paid. For Paystack Transfers, call only after
-- verifying the provider's successful transfer response/webhook server-side.
create or replace function public.admin_set_withdrawal_status(
  p_withdrawal_id uuid, p_new_status text, p_review_note text default null, p_provider_reference text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare v_old_status text; v_member uuid;
begin
  if not public.is_admin() then raise exception 'Admin access required'; end if;
  select status,member_id into v_old_status,v_member from public.withdrawal_requests
    where id=p_withdrawal_id for update;
  if not found then raise exception 'Withdrawal request not found'; end if;
  if not ((v_old_status='pending' and p_new_status in ('approved','rejected'))
       or (v_old_status='approved' and p_new_status in ('processing','rejected'))
       or (v_old_status='processing' and p_new_status in ('paid','rejected'))) then
    raise exception 'Invalid withdrawal status transition: % -> %',v_old_status,p_new_status;
  end if;
  if p_new_status='paid' and nullif(trim(coalesce(p_provider_reference,'')),'') is null then
    raise exception 'A verified bank/provider transaction reference is required before marking paid';
  end if;
  update public.withdrawal_requests set status=p_new_status,reviewed_by=auth.uid(),
    review_note=coalesce(p_review_note,review_note),
    provider_reference=coalesce(nullif(trim(p_provider_reference),''),provider_reference),
    paid_at=case when p_new_status='paid' then now() else paid_at end
  where id=p_withdrawal_id;
  insert into public.admin_audit_log(admin_id,action,target_type,target_id,details)
  values(auth.uid(),'withdrawal_status_changed','withdrawal_request',p_withdrawal_id,
    jsonb_build_object('member_id',v_member,'from',v_old_status,'to',p_new_status,'provider_reference',p_provider_reference,'note',p_review_note));
end; $$;
revoke all on function public.admin_set_withdrawal_status(uuid,text,text,text) from public,anon;
grant execute on function public.admin_set_withdrawal_status(uuid,text,text,text) to authenticated;
