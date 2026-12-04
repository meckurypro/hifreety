-- supabase/sql/26_bvn_auto_verification.sql
-- Apply after 25 (live migration name: 26_bvn_auto_verification). Idempotent.
-- BVN review is now automatic: after a member submits a BVN, the server (/api/kyc/verify) resolves it with
-- Paystack and, when the BVN holder's name matches the profile name, marks it verified. Only BVNs that cannot be
-- confirmed automatically (name mismatch, check unavailable) reach an admin.

-- 1. Admins are no longer told about every submission; they are told when a BVN needs a human (see 2).
create or replace function public.trg_notify_kyc()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  if new.status = 'submitted' then
    perform public.notify(new.member_id, 'bvn_received', 'BVN received',
      'We are checking your BVN. You can already start an investment.', jsonb_build_object('view', 'profile'),
      'kyc-received:' || new.member_id || ':' || extract(epoch from new.submitted_at)::bigint);
  elsif new.status = 'verified' then
    perform public.notify(new.member_id, 'bvn_verified', 'BVN verified', 'Your BVN has been verified.',
      jsonb_build_object('view', 'profile'), 'kyc-verified:' || new.member_id || ':' || extract(epoch from coalesce(new.reviewed_at, now()))::bigint);
  elsif new.status = 'rejected' then
    perform public.notify(new.member_id, 'bvn_rejected', 'BVN rejected',
      coalesce(nullif(new.review_note, ''), 'Your BVN could not be verified.') || ' Please enter it again.',
      jsonb_build_object('view', 'profile'), 'kyc-rejected:' || new.member_id || ':' || extract(epoch from coalesce(new.reviewed_at, now()))::bigint);
  end if;
  return new;
end; $$;

-- 2. Server-only: record the automatic check. Approves only a still-'submitted' BVN; otherwise asks an admin.
create or replace function public.svc_kyc_auto_result(p_member uuid, p_approved boolean, p_note text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_status text; v_submitted timestamptz; v_name text;
begin
  select status, submitted_at into v_status, v_submitted from public.member_kyc where member_id = p_member for update;
  if not found then return 'none'; end if;
  if v_status <> 'submitted' then return v_status; end if;   -- already decided (by an admin or an earlier check)
  if p_approved then
    update public.member_kyc set status = 'verified', review_note = left(coalesce(p_note, 'Verified automatically with Paystack'), 300),
           reviewed_at = now(), reviewed_by = null where member_id = p_member;
    insert into public.admin_audit_log(admin_id, action, target_type, target_id, details)
    values (null, 'bvn_auto_verified', 'member', p_member, jsonb_build_object('note', p_note));
    return 'verified';
  end if;
  select coalesce(nullif(trim(full_name), ''), 'A member') into v_name from public.profiles where id = p_member;
  perform public.notify_admins('admin_bvn', 'BVN to review', v_name || ': ' || coalesce(p_note, 'automatic check could not confirm this BVN') || '.',
    jsonb_build_object('admin', 'members'), 'kyc-admin:' || p_member || ':' || extract(epoch from v_submitted)::bigint);
  return 'submitted';
end; $$;
revoke all on function public.svc_kyc_auto_result(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.svc_kyc_auto_result(uuid, boolean, text) to service_role;
