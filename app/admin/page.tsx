// app/admin/page.tsx
'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, AlertCircle, Plus, X } from 'lucide-react';
import { useBackLayer } from '@/lib/backStack';
import Announcer from '@/components/admin/Announcer';
import AdminFoodie, { FoodieLimits } from '@/components/foodie/AdminFoodie';
import AdminFoodiePayments from '@/components/foodie/AdminFoodiePayments';
import AdminAccountRules from '@/components/admin/AdminAccountRules';
import AdminWebsite from '@/components/admin/AdminWebsite';
import AdminFeatures from '@/components/admin/AdminFeatures';
import ConfirmDialog, { type ConfirmSpec } from '@/components/ConfirmDialog';
import { createClient } from '@/lib/supabase/client';
import Loader from '../loader';
import { bankName } from '@/lib/banks';
import { TERMS, planRows } from '@/lib/terms';
import { EMPTY_LEGAL, normalizeLegal, type LegalInfo } from '@/lib/legal';

type PayLog = { id: string; created_at: string; source: string; event_type: string | null; provider_reference: string | null; customer_code: string | null; member_id: string | null; amount_kobo: number | null; channel: string | null; signature_valid: boolean | null; outcome: string; detail: string | null };

type Pkg = { id: string; name: string; description: string; weekly_amount_kobo: number; duration_weeks: number; fixed_maturity_amount_kobo: number; maturity_terms: string; default_clearance_multiplier: number; maturity_fee_kobo: number; registration_fee_kobo: number; bonus_kobo: number; incentive_title: string | null; incentive_details: string | null; is_published: boolean };
type Wd = { id: string; member_id: string; slot_id: string; amount_kobo: number; bank_code: string; account_number: string; account_name: string | null; status: 'pending' | 'approved' | 'processing' | 'paid' | 'rejected' | 'cancelled'; provider_reference: string | null; review_note: string | null; created_at: string; bank_name: string | null; payout_failure_reason: string | null; account_name_matches: boolean | null; payout_attempts: number };
type Audit = { id: string; action: string; target_type: string | null; created_at: string };
type Form = { id?: string; name: string; description: string; weekly: string; weeks: string; bonus: string; reg: string; fee: string; mult: string; incentive: string; incentiveDetails: string; terms: string };
type Member = { id: string; full_name: string; phone: string | null; role: string };
type Kyc = { member_id: string; bvn_last4: string; status: 'submitted' | 'verified' | 'rejected'; review_note: string | null };
type KAct = { m: Member; to: 'verified' | 'rejected' };
type Act = { wd: Wd; to: 'approved' | 'processing' | 'paid' | 'rejected' };

const naira = (kobo: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(kobo / 100);
const toKobo = (v: string) => { const n = Number(v.replace(/,/g, '')); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN; };
const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const empty: Form = { name: '', description: '', weekly: '', weeks: '', bonus: '0', reg: '0', fee: '0', mult: '2', incentive: '', incentiveDetails: '', terms: '' };
const NEXT: Record<Wd['status'], Act['to'][]> = { pending: ['approved', 'rejected'], approved: ['rejected'], processing: ['paid'], paid: [], rejected: [], cancelled: [] };
const VERB: Record<Act['to'], string> = { approved: 'Approve', processing: 'Mark processing', paid: 'Mark paid', rejected: 'Reject' };

export default function Admin() {
  const supabase = useMemo(() => createClient(), []);
  const [tab, setTab] = useState<'packages' | 'website' | 'foodie' | 'foodiepay' | 'withdrawals' | 'members' | 'announce' | 'payments' | 'features' | 'settings' | 'audit'>('packages');
  const [plog, setPlog] = useState<PayLog[]>([]); const [credited, setCredited] = useState<Record<string, boolean>>({}); const [onlyIssues, setOnlyIssues] = useState(false); const [vref, setVref] = useState(''); const [payMsg, setPayMsg] = useState('');
  const [pkgs, setPkgs] = useState<Pkg[]>([]); const [wds, setWds] = useState<Wd[]>([]); const [audit, setAudit] = useState<Audit[]>([]);
  const [members, setMembers] = useState<Member[]>([]); const [kycs, setKycs] = useState<Record<string, Kyc>>({});
  const [isSuper, setIsSuper] = useState(false); const [adminEmail, setAdminEmail] = useState(''); const [q, setQ] = useState('');
  const [kact, setKact] = useState<KAct | null>(null); const [shown, setShown] = useState<{ name: string; bvn: string } | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false); const [err, setErr] = useState(''); const [pendingFoodie, setPendingFoodie] = useState(0);
  const [form, setForm] = useState<Form | null>(null); const [act, setAct] = useState<Act | null>(null);
  const [note, setNote] = useState(''); const [ref, setRef] = useState('');
  const [maxBvn, setMaxBvn] = useState('3'); const [share, setShare] = useState<Record<string, number>>({});
  const [legal, setLegal] = useState<LegalInfo>(EMPTY_LEGAL);
  const [busy, setBusy] = useState(false); const [toast, setToast] = useState('');
  const [ask, setAsk] = useState<ConfirmSpec | null>(null); // the shared "are you sure?" step
  useBackLayer(!!form, () => { if (!busy) setForm(null); }); useBackLayer(!!kact, () => { if (!busy) setKact(null); }); useBackLayer(!!shown, () => setShown(null)); useBackLayer(!!act, () => { if (!busy) setAct(null); });
  const say = (m: string) => { setToast(m); setTimeout(() => setToast(''), 4500); };

  const refreshFoodie = useCallback(async () => {
    const { count } = await supabase.from('foodie_payment_claims').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    setPendingFoodie(count ?? 0);
  }, [supabase]);
  useEffect(() => { refreshFoodie(); }, [refreshFoodie]);

  const load = useCallback(async () => {
    const [p, w, a, mb, kc, me] = await Promise.all([
      supabase.from('savings_packages').select('id,name,description,weekly_amount_kobo,duration_weeks,fixed_maturity_amount_kobo,maturity_terms,default_clearance_multiplier,maturity_fee_kobo,registration_fee_kobo,bonus_kobo,incentive_title,incentive_details,is_published').order('display_order').order('created_at', { ascending: false }),
      supabase.from('withdrawal_requests').select('id,member_id,slot_id,amount_kobo,bank_code,account_number,account_name,status,provider_reference,review_note,created_at,bank_name,payout_failure_reason,account_name_matches,payout_attempts').order('created_at', { ascending: false }).limit(200),
      supabase.from('admin_audit_log').select('id,action,target_type,created_at').order('created_at', { ascending: false }).limit(50),
      supabase.from('profiles').select('id,full_name,phone,role').order('created_at', { ascending: false }).limit(500),
      supabase.from('member_kyc').select('member_id,bvn_last4,status,review_note').limit(500),
      supabase.auth.getUser().then(async ({ data: { user } }) => { setAdminEmail(user?.email ?? ''); return user ? supabase.from('profiles').select('role').eq('id', user.id).single() : { data: null, error: null }; }),
    ]);
    if (p.error || w.error || a.error || mb.error || kc.error) { setErr('Could not load admin data. Check your connection and try again.'); return; }
    const wl = (w.data ?? []) as Wd[];
    const pl = await supabase.from('payment_log').select('id,created_at,source,event_type,provider_reference,customer_code,member_id,amount_kobo,channel,signature_valid,outcome,detail').order('created_at', { ascending: false }).limit(200);
    const plist = (pl.data ?? []) as PayLog[];
    const prefs = [...new Set(plist.map(x => x.provider_reference).filter((x): x is string => !!x))];
    if (prefs.length) { const { data: cs } = await supabase.rpc('admin_payment_credit_status', { p_references: prefs }); setCredited(Object.fromEntries(((cs ?? []) as { provider_reference: string; credited: boolean }[]).map(c => [c.provider_reference, c.credited]))); }
    setPlog(plist);
    const [lim, sh, lg] = await Promise.all([supabase.from('system_settings').select('value').eq('key', 'max_accounts_per_bvn').maybeSingle(), supabase.rpc('admin_bvn_share_counts'), supabase.rpc('get_legal_info')]);
    if (!lg.error) setLegal(normalizeLegal(lg.data));
    if (!lim.error && lim.data) setMaxBvn(String(lim.data.value));
    setShare(Object.fromEntries(((sh.data ?? []) as { member_id: string; shared_count: number }[]).map(x => [x.member_id, x.shared_count])));
    const ids = [...new Set([...wl.map(x => x.member_id), ...plist.map(x => x.member_id).filter((x): x is string => !!x)])];
    if (ids.length) {
      const { data: pr } = await supabase.from('profiles').select('id,full_name,phone').in('id', ids);
      setNames(Object.fromEntries((pr ?? []).map(x => [x.id, `${x.full_name || 'Unnamed'}${x.phone ? ' · ' + x.phone : ''}`])));
    }
    setErr(''); setPkgs((p.data ?? []) as Pkg[]); setWds(wl); setAudit((a.data ?? []) as Audit[]); setMembers((mb.data ?? []) as Member[]);
    setKycs(Object.fromEntries(((kc.data ?? []) as Kyc[]).map(k => [k.member_id, k]))); setIsSuper((me.data as { role?: string } | null)?.role === 'super_admin'); setLoaded(true);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    if (busy) return false; setBusy(true);
    try { const { error } = await fn(); if (error) { say(error.message); return false; } say(ok); await load(); return true; }
    catch { say('Network problem. Please try again.'); return false; } finally { setBusy(false); }
  }

  function edit(p: Pkg) { setForm({ id: p.id, name: p.name, description: p.description, weekly: String(p.weekly_amount_kobo / 100), weeks: String(p.duration_weeks), bonus: String(p.bonus_kobo / 100), reg: String(p.registration_fee_kobo / 100), fee: String(p.maturity_fee_kobo / 100), mult: String(p.default_clearance_multiplier), incentive: p.incentive_title ?? '', incentiveDetails: p.incentive_details ?? '', terms: p.maturity_terms }); }
  async function savePkg() {
    if (!form) return;
    const weekly = toKobo(form.weekly), bonus = toKobo(form.bonus), reg = toKobo(form.reg), fee = toKobo(form.fee), weeks = Number(form.weeks), mult = Number(form.mult);
    if (!form.name.trim()) return say('Enter a plan name.');
    if (!(weekly > 0)) return say('Weekly thrift must be more than zero.');
    if (!Number.isInteger(weeks) || weeks < 1) return say('Weeks must be a whole number, 1 or more.');
    if (Number.isNaN(bonus) || Number.isNaN(reg) || Number.isNaN(fee)) return say('Check the cash bonus, activation fee and clearance fee.');
    if (!(mult > 0)) return say('Default multiplier must be more than zero.');
    const row = { name: form.name.trim(), description: form.description.trim(), weekly_amount_kobo: weekly, duration_weeks: weeks, bonus_kobo: bonus, registration_fee_kobo: reg, maturity_fee_kobo: fee, incentive_title: form.incentive.trim() || null, incentive_details: form.incentive.trim() ? form.incentiveDetails.trim() || null : null, default_clearance_multiplier: mult, maturity_terms: form.terms.trim() };
    const save = async () => {
      const ok = await run(() => form.id ? supabase.from('savings_packages').update(row).eq('id', form.id) : supabase.from('savings_packages').insert(row), form.id ? 'Plan saved. Existing contributions keep their original terms.' : 'Plan created as a draft. Publish it when ready.');
      if (ok) setForm(null);
      return ok;
    };
    const live = !!form.id && pkgs.find(x => x.id === form.id)?.is_published;
    if (live) { setAsk({ title: 'Save changes to a live plan?', body: `${row.name} is live. New contributions will use these terms straight away. Existing contributions keep the terms they started with.`, label: 'Save changes', run: save }); return; }
    await save();
  }
  const togglePkg = (p: Pkg) => setAsk(p.is_published
    ? { title: `Unpublish ${p.name}?`, body: 'Members will no longer see this plan or be able to start it. Contributions already running are not affected.', label: 'Unpublish', tone: 'danger', run: () => run(() => supabase.rpc('admin_set_package_published', { p_package_id: p.id, p_published: false }), 'Plan hidden from members.') }
    : { title: `Publish ${p.name}?`, body: 'Members will see this plan straight away and can start it with their wallet money.', label: 'Publish', run: () => run(() => supabase.rpc('admin_set_package_published', { p_package_id: p.id, p_published: true }), 'Plan is live for members.') });

  async function payout(w: Wd, action: 'send' | 'verify') {
    if (busy) return; setBusy(true);
    try {
      const r = await fetch('/api/admin/payout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ withdrawal_id: w.id, action }) });
      const j = await r.json().catch(() => ({}));
      say(j.error || j.warning || j.note || (j.status === 'paid' ? 'Payout confirmed as paid.' : action === 'send' ? 'Payout sent to Paystack. It updates when Paystack confirms.' : 'Status checked.'));
      await load();
    } catch { say('Network problem. Please try again.'); } finally { setBusy(false); }
  }
  const askSend = (w: Wd) => setAsk({ title: w.payout_attempts > 0 ? 'Retry this payout?' : 'Send this payout?', tone: 'danger', label: 'Send money',
    body: `${naira(w.amount_kobo)} will be transferred to ${w.bank_name ?? bankName(w.bank_code)} ${w.account_number} (${w.account_name}) through Paystack. This moves real money and cannot be recalled from here.${w.account_name_matches === false ? ' The account name does not match the member’s profile name.' : ''}`,
    run: () => payout(w, 'send') });
  async function saveLegal() {
    const e = legal.supportEmail.trim();
    if (e && !/^\S+@\S+\.\S+$/.test(e)) return say('Enter a valid support email address.');
    await run(() => supabase.rpc('admin_set_legal_info', { p_info: legal }), 'Business details saved. They now show in the Terms & Conditions and Help screen.');
  }
  const setL = (k: keyof LegalInfo) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setLegal(l => ({ ...l, [k]: e.target.value }));
  async function saveBvnLimit() {
    const v = Number(maxBvn);
    if (!Number.isInteger(v) || v < 1 || v > 20) return say('Enter a whole number from 1 to 20.');
    await run(() => supabase.rpc('admin_set_max_accounts_per_bvn', { p_max: v }), `Saved. One BVN can be used on up to ${v} account${v > 1 ? 's' : ''}.`);
  }

  function openAct(a: Act) { setAct(a); setNote(''); setRef(''); }
  async function submitAct() {
    if (!act) return;
    if (act.to === 'rejected' && !note.trim()) return say('Give a reason for rejecting.');
    if (act.to === 'paid' && !ref.trim()) return say('Enter the bank transaction reference.');
    const ok = await run(() => supabase.rpc('admin_set_withdrawal_status', { p_withdrawal_id: act.wd.id, p_new_status: act.to, p_review_note: note.trim() || null, p_provider_reference: ref.trim() || null }), 'Withdrawal updated.');
    if (ok) setAct(null);
  }

  async function submitK() {
    if (!kact) return;
    if (kact.to === 'rejected' && !note.trim()) return say('Give a reason for rejecting.');
    const ok = await run(() => supabase.rpc('admin_set_bvn_status', { p_member_id: kact.m.id, p_status: kact.to, p_note: note.trim() || null }), kact.to === 'verified' ? 'BVN marked verified.' : 'BVN rejected.');
    if (ok) setKact(null);
  }
  const askReveal = (m: Member) => setAsk({ title: 'View the full BVN?', body: `${m.full_name || 'This member'}’s full BVN will be shown on screen. This view is recorded in the audit log under your name.`, label: 'Show BVN', run: () => reveal(m) });
  async function reveal(m: Member) {
    if (busy) return; setBusy(true);
    try { const { data, error } = await supabase.rpc('admin_reveal_bvn', { p_member_id: m.id }); if (error) say(error.message); else { setShown({ name: m.full_name || 'Member', bvn: String(data) }); await load(); } }
    catch { say('Network problem. Please try again.'); } finally { setBusy(false); }
  }
  async function payCall(body: object, done: (j: any) => string) {
    if (busy) return; setBusy(true); setPayMsg('');
    try { const r = await fetch('/api/admin/payments/reconcile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok && !j.outcome) setPayMsg(j.error || 'Something went wrong.'); else setPayMsg(done(j)); await load(); }
    catch { setPayMsg('Network problem. Please try again.'); } finally { setBusy(false); }
  }
  const verifyRef = () => { if (!vref.trim()) return setPayMsg('Enter a Paystack reference.'); const r = vref.trim(); setAsk({ title: 'Verify and credit?', body: `We will check ${r} with Paystack and credit the member’s wallet once if it is a valid payment that was missed. Nothing happens if it was already credited.`, label: 'Verify and credit', run: () => payCall({ reference: r }, j => j.outcome === 'credited' ? `Credited ${naira(j.amountKobo)} to the member's wallet.` : j.outcome === 'duplicate' ? 'Already credited earlier. Nothing changed.' : j.outcome === 'unmatched' ? 'Payment is valid but no member is linked to it. Reconcile manually.' : j.outcome === 'verify_failed' ? 'Paystack could not confirm this payment right now. Try again.' : `Not credited: ${j.detail || 'this is not a wallet funding payment.'}`) }); };
  const syncPay = () => setAsk({ title: 'Scan the last 3 days?', body: 'Every valid transfer found that was never credited will be credited to its member’s wallet now.', label: 'Scan and credit', run: () => payCall({ sync: true, days: 3 }, j => `Checked ${j.checked} transfers from the last 3 days: ${j.alreadyCredited} already credited, ${j.newlyCredited} newly credited, ${j.unmatched} unmatched, ${j.failed} failed.`) });
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm(f => f && { ...f, [k]: e.target.value });
  const pendingKyc = Object.values(kycs).filter(k => k.status === 'submitted').length;
  const shownMembers = members.filter(m => { const t = q.trim().toLowerCase(); return !t || (m.full_name || '').toLowerCase().includes(t) || (m.phone || '').includes(t.replace(/^0/, '+234')) || (m.phone || '').includes(t); });
  const open = wds.filter(w => ['pending', 'approved', 'processing'].includes(w.status)).length;

  if (!loaded && !err) return <Loader label="Loading admin console" />;
  if (!loaded) return <div className="auth"><div className="card auth-card">{err ? <><div className="banner"><AlertCircle size={20} />{err}</div><button className="btn ok wide" onClick={load}>Try again</button></> : <p className="empty">Loading…</p>}</div></div>;

  return <div className="ad">
    <div className="ad-head"><a className="icon" href="/" aria-label="Back to app"><ArrowLeft size={24} /></a><h1>Admin console</h1></div>
    {err && <div className="banner" role="alert"><AlertCircle size={20} />{err}<button className="btn light" onClick={load}>Retry</button></div>}
    <div className="ad-tabs" role="tablist">
      <button role="tab" aria-selected={tab === 'packages'} className={tab === 'packages' ? 'on' : ''} onClick={() => setTab('packages')}>Packages</button>
      <button role="tab" aria-selected={tab === 'website'} className={tab === 'website' ? 'on' : ''} onClick={() => setTab('website')}>Website</button>
      <button role="tab" aria-selected={tab === 'foodie'} className={tab === 'foodie' ? 'on' : ''} onClick={() => setTab('foodie')}>Foodie</button>
      <button role="tab" aria-selected={tab === 'foodiepay'} className={tab === 'foodiepay' ? 'on' : ''} onClick={() => setTab('foodiepay')}>Foodie payments{pendingFoodie > 0 && <em className="badge">{pendingFoodie}</em>}</button>
      <button role="tab" aria-selected={tab === 'withdrawals'} className={tab === 'withdrawals' ? 'on' : ''} onClick={() => setTab('withdrawals')}>Withdrawals{open > 0 && <em className="badge">{open}</em>}</button>
      <button role="tab" aria-selected={tab === 'members'} className={tab === 'members' ? 'on' : ''} onClick={() => setTab('members')}>Members{pendingKyc > 0 && <em className="badge">{pendingKyc}</em>}</button>
      <button role="tab" aria-selected={tab === 'announce'} className={tab === 'announce' ? 'on' : ''} onClick={() => setTab('announce')}>Announcements</button>
      <button role="tab" aria-selected={tab === 'payments'} className={tab === 'payments' ? 'on' : ''} onClick={() => setTab('payments')}>Payments{plog.some(x => ['error', 'unmatched', 'verify_failed'].includes(x.outcome)) && <em className="badge">!</em>}</button>
      <button role="tab" aria-selected={tab === 'features'} className={tab === 'features' ? 'on' : ''} onClick={() => setTab('features')}>Features</button>
      <button role="tab" aria-selected={tab === 'settings'} className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>Settings</button>
      <button role="tab" aria-selected={tab === 'audit'} className={tab === 'audit' ? 'on' : ''} onClick={() => setTab('audit')}>Audit log</button>
    </div>

    {tab === 'website' && <AdminWebsite supabase={supabase} say={say} />}
    {tab === 'foodie' && <AdminFoodie supabase={supabase} say={say} />}
    {tab === 'foodiepay' && <AdminFoodiePayments supabase={supabase} say={say} onChanged={refreshFoodie} />}
    {tab === 'features' && <AdminFeatures supabase={supabase} say={say} />}

    {tab === 'packages' && <>
      <button className="btn ok wide" onClick={() => setForm({ ...empty })}><Plus size={20} /> New plan</button>
      {pkgs.length === 0 && <p className="empty">No plans yet. Members cannot start a contribution until one is published.</p>}
      {pkgs.map(p => <div className="card pkg" key={p.id}>
        <div className="row"><div className="grow"><b>{p.name}</b><small>{naira(p.weekly_amount_kobo)} a week for {p.duration_weeks} weeks</small></div><span className={`status ${p.is_published ? 'published' : 'draft'}`}>{p.is_published ? 'Live' : 'Draft'}</span></div>
        {planRows(p, naira).map(([a, c]) => <div className="meta" key={a}><span>{a}</span><b>{c}</b></div>)}
        <small>Default clearance {p.default_clearance_multiplier}×</small>
        {!p.maturity_terms && <small className="neg">Terms missing. Add them before publishing.</small>}
        <div className="ad-actions"><button className="btn ghost" onClick={() => edit(p)}>Edit</button><button className={`btn ${p.is_published ? 'warn' : 'ok'}`} disabled={busy} onClick={() => togglePkg(p)}>{p.is_published ? 'Unpublish' : 'Publish'}</button></div>
      </div>)}
    </>}

    {tab === 'withdrawals' && (wds.length ? wds.map(w => <div className="card pkg" key={w.id}>
      <div className="row"><div className="grow"><b>{naira(w.amount_kobo)}</b><small>{names[w.member_id] ?? 'Member'} · {when(w.created_at)}</small></div><span className={`status ${w.status}`}>{w.status}</span></div>
      <p>{w.bank_name ?? bankName(w.bank_code)} · <b>{w.account_number}</b><br />{w.account_name}</p>
      {w.account_name_matches === false && <small className="neg">The account name differs from the member’s profile name. Check it before paying.</small>}
      {w.payout_failure_reason && <small className="neg">Last payout attempt failed: {w.payout_failure_reason}</small>}
      {w.provider_reference && <small>Reference: {w.provider_reference}</small>}
      {w.review_note && <small>Note: {w.review_note}</small>}
      {(NEXT[w.status].length > 0 || w.status === 'approved' || w.status === 'processing') && <div className="ad-actions">{w.status === 'approved' && <button className="btn ok" disabled={busy} onClick={() => askSend(w)}>{w.payout_attempts > 0 ? 'Retry payout via Paystack' : 'Send payout via Paystack'}</button>}{w.status === 'processing' && <button className="btn ghost" disabled={busy} onClick={() => payout(w, 'verify')}>Check status</button>}{NEXT[w.status].map(to => <button key={to} className={`btn ${to === 'rejected' ? 'warn' : 'ok'}`} disabled={busy} onClick={() => openAct({ wd: w, to })}>{VERB[to]}</button>)}</div>}
    </div>) : <p className="empty">No withdrawal requests yet.</p>)}

    {tab === 'members' && <>
      <input className="field" placeholder="Search name or phone" aria-label="Search members" value={q} onChange={e => setQ(e.target.value)} />
      {shownMembers.length ? shownMembers.map(m => { const k = kycs[m.id]; return <div className="card pkg" key={m.id}>
        <div className="row"><div className="grow"><b>{m.full_name || 'Unnamed'}</b><small>{m.phone ?? 'No phone'}{m.role !== 'member' ? ` · ${m.role.replace('_', ' ')}` : ''}</small></div><span className={`status ${k ? k.status : 'none'}`}>{k ? `BVN ${k.status}` : 'No BVN'}</span></div>
        {k && <small>BVN ending {k.bvn_last4}{k.review_note ? ` · ${k.review_note}` : ''}</small>}
        {k && (share[m.id] ?? 1) > 1 && <small className={(share[m.id] ?? 1) >= Number(maxBvn || 0) ? 'neg' : ''}>This BVN is used on {share[m.id]} accounts (limit {maxBvn}).</small>}
        {k && <div className="ad-actions">
          {isSuper && <button className="btn ghost" disabled={busy} onClick={() => askReveal(m)}>View BVN</button>}
          {k.status === 'submitted' && <button className="btn ghost" disabled={busy} onClick={() => run(async () => { const j = await fetch('/api/kyc/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ member_id: m.id }) }).then(r => r.json()).catch(() => null); return j?.status === 'verified' ? { error: null } : { error: { message: 'The automatic check could not confirm this BVN. Review it yourself.' } }; }, 'BVN verified automatically.')}>Check automatically</button>}
          {k.status === 'submitted' && <button className="btn ok" disabled={busy} onClick={() => { setKact({ m, to: 'verified' }); setNote(''); }}>Verify</button>}
          {k.status !== 'rejected' && <button className="btn warn" disabled={busy} onClick={() => { setKact({ m, to: 'rejected' }); setNote(''); }}>Reject</button>}
        </div>}
      </div>; }) : <p className="empty">No members found.</p>}
    </>}

    {tab === 'announce' && <Announcer supabase={supabase} isSuper={isSuper} adminEmail={adminEmail} say={say} />}
    {tab === 'payments' && <>
      <div className="card">
        <div className="info"><b>Investigate a payment</b><p>Enter the Paystack reference from the member's receipt or your Paystack dashboard. We verify it with Paystack and credit the wallet once if it was missed.</p></div>
        <input className="field" placeholder="Paystack reference" aria-label="Paystack reference" value={vref} maxLength={100} onChange={e => setVref(e.target.value)} />
        <div className="ad-actions"><button className="btn ok" disabled={busy} onClick={verifyRef}>Verify and credit</button><button className="btn ghost" disabled={busy} onClick={syncPay}>Scan last 3 days</button></div>
        {payMsg && <p className="fine" role="status">{payMsg}</p>}
      </div>
      <label className="fine"><input type="checkbox" checked={onlyIssues} onChange={e => setOnlyIssues(e.target.checked)} /> Show only problems (errors, unmatched, failed checks)</label>
      {(onlyIssues ? plog.filter(x => ['error', 'unmatched', 'verify_failed', 'bad_signature'].includes(x.outcome)) : plog).length ? <div className="card">{(onlyIssues ? plog.filter(x => ['error', 'unmatched', 'verify_failed', 'bad_signature'].includes(x.outcome)) : plog).map(x => <div className="row" key={x.id}>
        <div className="grow"><b>{x.event_type ?? x.source}{x.amount_kobo ? ` · ${naira(x.amount_kobo)}` : ''}</b>
          <small>{when(x.created_at)}{x.member_id ? ` · ${names[x.member_id] ?? 'Member'}` : ''}</small>
          {x.provider_reference && <small>Ref {x.provider_reference}{credited[x.provider_reference] !== undefined ? (credited[x.provider_reference] ? ' · wallet credited' : ' · NOT credited') : ''}</small>}
          {x.detail && <small>{x.detail}</small>}</div>
        <span className={`status ${x.outcome === 'credited' ? 'paid' : x.outcome === 'duplicate' || x.outcome === 'received' || x.outcome === 'ignored' ? 'cancelled' : 'rejected'}`}>{x.outcome.replace('_', ' ')}</span></div>)}</div> : <p className="empty">No payment activity recorded yet.</p>}
    </>}

    {tab === 'settings' && <><AdminAccountRules supabase={supabase} say={say} /><FoodieLimits supabase={supabase} say={say} /><div className="card"><div className="info"><b>Business details</b></div><p>These appear in the Terms &amp; Conditions and on the Help screen, for members and for people who open the Terms before signing up. Anything you leave empty is simply left out. Your lawyer should confirm the regulatory status sentence.</p>
      <label htmlFor="lg1">Registered business name</label><input id="lg1" className="field" maxLength={200} value={legal.entity} onChange={setL('entity')} />
      <label htmlFor="lg2">CAC registration number</label><input id="lg2" className="field" maxLength={200} value={legal.rcNumber} onChange={setL('rcNumber')} />
      <label htmlFor="lg3">Office address</label><textarea id="lg3" className="field ad-area" maxLength={600} value={legal.address} onChange={setL('address')} />
      <label htmlFor="lg4">Support email</label><input id="lg4" className="field" type="email" maxLength={200} value={legal.supportEmail} onChange={setL('supportEmail')} />
      <label htmlFor="lg5">Support phone / WhatsApp</label><input id="lg5" className="field" inputMode="tel" maxLength={200} value={legal.supportPhone} onChange={setL('supportPhone')} />
      <label htmlFor="lg7">Support hours (for example Monday to Sunday, 9am to 6pm)</label><input id="lg7" className="field" maxLength={200} value={legal.supportHours} onChange={setL('supportHours')} />
      <label htmlFor="lg6">Regulatory status (one plain sentence)</label><textarea id="lg6" className="field ad-area" maxLength={600} value={legal.regulatoryStatus} onChange={setL('regulatoryStatus')} />
      <button className="btn ok wide" disabled={busy} onClick={saveLegal}>Save business details <ArrowRight size={18} /></button></div>
    <div className="card" style={{ marginTop: 14 }}><div className="info"><b>BVN reuse limit</b></div><p>The same BVN can be used on up to this many accounts. A member who goes over the limit is refused when they submit their BVN. Lowering it does not affect accounts that already exist.</p><label htmlFor="mb">Maximum accounts per BVN</label><input id="mb" className="field" inputMode="numeric" maxLength={2} value={maxBvn} onChange={e => setMaxBvn(e.target.value.replace(/\D/g, ''))} /><button className="btn ok wide" disabled={busy} onClick={saveBvnLimit}>Save limit <ArrowRight size={18} /></button></div></>}

    {tab === 'audit' && (audit.length ? <div className="card">{audit.map(a => <div className="row" key={a.id}><div className="grow"><b>{a.action.replace(/_/g, ' ')}</b><small>{a.target_type ?? 'system'} · {when(a.created_at)}</small></div></div>)}</div> : <p className="empty">No admin activity recorded yet.</p>)}

    {toast && <div className="toast" role="status"><CheckCircle2 size={20} />{toast}</div>}

    {form && <div className="backdrop" onClick={() => !busy && setForm(null)}><div className="modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
      <button className="x show" aria-label="Close" onClick={() => setForm(null)}><X size={24} /></button>
      <h2>{form.id ? 'Edit plan' : 'New plan'}</h2>
      {form.id && <p>Changes apply to new contributions only. Existing contributions keep the terms they started with.</p>}
      <label htmlFor="pk1">Name</label><input id="pk1" className="field" maxLength={80} value={form.name} onChange={set('name')} />
      <label htmlFor="pk2">Description (optional)</label><input id="pk2" className="field" maxLength={1000} value={form.description} onChange={set('description')} />
      <label htmlFor="pk3">Weekly thrift (₦)</label><input id="pk3" className="field" inputMode="decimal" value={form.weekly} onChange={set('weekly')} />
      <label htmlFor="pk4">Number of weeks</label><input id="pk4" className="field" inputMode="numeric" value={form.weeks} onChange={set('weeks')} />
      <label htmlFor="pk5">Cash bonus (₦)</label><input id="pk5" className="field" inputMode="decimal" value={form.bonus} onChange={set('bonus')} />
      {(() => { const w = toKobo(form.weekly), n = Number(form.weeks), b = toKobo(form.bonus); return <small className="fine">{TERMS.total}: <b>{w > 0 && Number.isInteger(n) && n > 0 && !Number.isNaN(b) ? naira(w * n + b) : '—'}</b> (weekly thrift × weeks + cash bonus). Calculated automatically.</small>; })()}
      <label htmlFor="pk6">Activation fee (₦)</label><input id="pk6" className="field" inputMode="decimal" value={form.reg} onChange={set('reg')} />
      <label htmlFor="pk7">Clearance fee (₦)</label><input id="pk7" className="field" inputMode="decimal" value={form.fee} onChange={set('fee')} />
      <label htmlFor="pk8">Default clearance multiplier (× weekly thrift)</label><input id="pk8" className="field" inputMode="decimal" value={form.mult} onChange={set('mult')} />
      <label htmlFor="pk9">Incentives (optional, e.g. Non-cash appreciation)</label><input id="pk9" className="field" maxLength={80} value={form.incentive} onChange={set('incentive')} />
      {form.incentive.trim() && <><label htmlFor="pk10">Incentives details (optional)</label><input id="pk10" className="field" maxLength={1000} value={form.incentiveDetails} onChange={set('incentiveDetails')} /></>}
      <label htmlFor="pk11">Terms shown to members</label><textarea id="pk11" className="field ad-area" maxLength={4000} value={form.terms} onChange={set('terms')} />
      <button className="btn ok wide" disabled={busy} onClick={savePkg}>Save package <ArrowRight size={18} /></button>
    </div></div>}

    {kact && <div className="backdrop" onClick={() => !busy && setKact(null)}><div className="modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
      <button className="x show" aria-label="Close" onClick={() => setKact(null)}><X size={24} /></button>
      <h2>{kact.to === 'verified' ? 'Verify BVN' : 'Reject BVN'}</h2><p>{kact.m.full_name || 'Member'} · ending {kycs[kact.m.id]?.bvn_last4}</p>
      <label htmlFor="kn">{kact.to === 'rejected' ? 'Reason (shown to the member)' : 'Note (optional)'}</label><input id="kn" className="field" maxLength={300} value={note} onChange={e => setNote(e.target.value)} />
      <button className={`btn wide ${kact.to === 'rejected' ? 'warn' : 'ok'}`} disabled={busy} onClick={submitK}>{kact.to === 'verified' ? 'Mark verified' : 'Reject BVN'} <ArrowRight size={18} /></button>
    </div></div>}

    {shown && <div className="backdrop" onClick={() => setShown(null)}><div className="modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
      <button className="x show" aria-label="Close" onClick={() => setShown(null)}><X size={24} /></button>
      <h2>BVN</h2><p>{shown.name}. This view was recorded in the audit log.</p><p className="dva"><span className="num">{shown.bvn}</span></p>
      <button className="btn ok wide" onClick={() => setShown(null)}>Close</button>
    </div></div>}

    {act && <div className="backdrop" onClick={() => !busy && setAct(null)}><div className="modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
      <button className="x show" aria-label="Close" onClick={() => setAct(null)}><X size={24} /></button>
      <h2>{VERB[act.to]}</h2>
      <p>{naira(act.wd.amount_kobo)} to {bankName(act.wd.bank_code)} {act.wd.account_number} ({act.wd.account_name}).</p>
      {act.to === 'paid' && <><label htmlFor="rf">Bank transaction reference</label><input id="rf" className="field" maxLength={120} value={ref} onChange={e => setRef(e.target.value)} /></>}
      <label htmlFor="nt">{act.to === 'rejected' ? 'Reason (shown to the member)' : 'Note (optional)'}</label><input id="nt" className="field" maxLength={300} value={note} onChange={e => setNote(e.target.value)} />
      <button className={`btn wide ${act.to === 'rejected' ? 'warn' : 'ok'}`} disabled={busy} onClick={submitAct}>{VERB[act.to]} <ArrowRight size={18} /></button>
    </div></div>}
    <ConfirmDialog spec={ask} onClose={() => setAsk(null)} />
  </div>;
}
