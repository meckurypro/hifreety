// app/page.tsx
'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { House, TrendingUp, History, PiggyBank, Wallet, Bell, Menu, X, Plus, ArrowRight, ArrowDownLeft, ArrowUpRight, CheckCircle2, ShieldCheck, Package, LifeBuoy, Settings, LogOut, ChevronRight, AlertCircle, Copy, Clock, Landmark, Network, FileText, Camera, ShoppingBasket, Info as InfoIcon, Shirt } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import Loader from './loader';
import { normalizePhone } from '@/lib/phone';
import { toAvatarJpeg } from '@/lib/image';
import { TERMS, buildSteps, PAYOUT_NOTICE, planRows } from '@/lib/terms';
import { DEFAULT_RULES, normalizeRules, type PublicRules } from '@/lib/rules';
import MerchShop, { type ShopItem } from '@/components/MerchShop';
import { usePinGate } from '@/components/PinGate';
import AppLock from '@/components/AppLock';
import { clearSecurityState } from '@/lib/security';
import AboutDocument from '@/components/AboutDocument';
import { forecastNextDeduction } from '@/lib/forecast';
import { useTransferWatch } from '@/lib/useTransferWatch';
import ShortfallBanner from '@/components/ShortfallBanner';
import TransferWatch from '@/components/TransferWatch';
import ConfirmSummary from '@/components/ConfirmSummary';
import ActivityList from '@/components/ActivityList';
import SlotDetail from '@/components/SlotDetail';
import { PayoutPicker, PayoutAccountsView } from '@/components/PayoutAccounts';
import type { PayoutAcct } from '@/components/AddAccountForm';
import { useCountUp } from '@/lib/useCountUp';
import ChainView, { StandingBadge, StandingBanner, BonusLine, type SlotInfo } from '@/components/ChainView';
import type { Chain } from '@/lib/standing';
import TermsDocument from '@/components/TermsDocument';
import FoodiePage from '@/components/foodie/FoodiePage';
import { ALL_ON, PAUSED_MESSAGE, normalizeFlags, type FeatureFlags } from '@/lib/features';
import { normalizeLegal, EMPTY_LEGAL, type LegalInfo } from '@/lib/legal';

type Profile = { id: string; full_name: string; phone: string | null; avatar_path: string | null; role: 'member' | 'admin' | 'super_admin'; created_at?: string; referral_code?: string | null };
type Details = { gender: string | null; date_of_birth: string | null; address: string | null };
type Kyc = { bvn_last4: string; status: 'submitted' | 'verified' | 'rejected'; review_note: string | null };
type Pkg = { id: string; name: string; description: string; weekly_amount_kobo: number; duration_weeks: number; fixed_maturity_amount_kobo: number; maturity_terms: string; default_clearance_multiplier: number; maturity_fee_kobo: number; registration_fee_kobo: number; bonus_kobo: number; incentive_title: string | null; incentive_details: string | null };
type SlotRow = { id: string; package_id: string; name: string; weekly_amount_kobo: number; duration_weeks: number; fixed_maturity_amount_kobo: number; default_clearance_multiplier: number; maturity_fee_kobo: number; incentive_title: string | null; payout_kobo: number | null; bonus_awarded: boolean | null; chain_index: number; weeks_paid: number; status: 'active' | 'defaulted' | 'matured' | 'cleared' | 'cancelled'; next_due_at: string | null; created_at: string };
type LedgerRow = { id: string; reference: string; kind: string; direction: 'credit' | 'debit'; amount_kobo: number; description: string; created_at: string };
type WdRow = { id: string; slot_id: string; amount_kobo: number; status: 'pending' | 'approved' | 'processing' | 'paid' | 'rejected' | 'cancelled'; review_note: string | null; created_at: string };
type Dva = { status: 'pending' | 'active' | 'failed' | 'disabled'; account_name: string | null; account_number: string | null; bank_name: string | null };
type FoodieMini = { id: string; package_name: string; monthly_amount_kobo: number; months: number; months_paid: number; cycles_due: number; status: string; next_due_at: string | null };
type NoteRow = { id: string; kind: string; title: string; body: string; data: { view?: string; admin?: string } | null; read_at: string | null; created_at: string };
type Kin = { full_name: string; relationship: string; phone: string; address: string };
type AcctState = { activation_status: 'inactive' | 'awaiting_advance' | 'active'; activation_deadline: string | null; suspended_at: string | null; suspension_note: string | null };
type MerchBought = { item_name: string; created_at: string };
type View = 'home' | 'savings' | 'wallet' | 'activity' | 'notifications' | 'packages' | 'profile' | 'support' | 'slot' | 'payouts' | 'chain' | 'terms' | 'foodie' | 'about' | 'shop';
type Confirm = { title: string; body: string; label: string; tone?: 'ok' | 'danger'; notice?: string; amount?: number; next?: string; run: () => Promise<unknown> };

const naira = (kobo: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(kobo / 100);
const lagos = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', ...o });
const shortDate = (iso: string) => lagos(iso, { day: 'numeric', month: 'short', year: 'numeric' });
const NET_MSG = 'Your connection is unstable. Your money and savings are safe. Reconnecting…';
const KIND: Record<string, string> = { top_up: 'Wallet funding', foodie_registration_fee: 'Foodie registration fee', foodie_contribution: 'Foodie monthly contribution', slot_registration_fee: TERMS.activation, slot_opening_contribution: `First ${TERMS.thrift}`, weekly_contribution: TERMS.thrift, default_clearance: 'Default cleared (double paid)', maturity_fee: TERMS.clearance, withdrawal_reservation: 'Withdrawal reserved', withdrawal_reversal: 'Withdrawal reversed', admin_adjustment: 'Adjustment', reversal: 'Reversal', inactivity_expiry: 'Balance cleared (inactive wallet)', merch_purchase: 'Hifreety T-shirt or cap' };

const TABS = [['home', 'Home', House], ['savings', 'Contribute', TrendingUp], ['wallet', 'Wallet', Wallet], ['activity', 'Activity', History]] as const;
const MORE = [['foodie', 'Foodie', ShoppingBasket], ['chain', 'Chain & referrals', Network], ['packages', 'Plans & rules', Package], ['payouts', 'Payout accounts', Landmark], ['shop', 'Hifreety shop', Shirt], ['about', 'About us', InfoIcon], ['terms', 'Terms & conditions', FileText], ['support', 'Help & support', LifeBuoy]] as const;
const TITLES: Record<View, string> = { home: 'Home', savings: 'My contributions', wallet: 'Wallet', activity: 'Activity', notifications: 'Notifications', packages: 'Plans & rules', profile: 'Profile', support: 'Help & support', slot: 'Contribution', payouts: 'Payout accounts', foodie: 'Foodie', chain: 'Chain & referrals', terms: 'Terms & conditions', about: 'About us', shop: 'Hifreety shop' };

export default function App() {
  const supabase = useMemo(() => createClient(), []);
  const [view, setView] = useState<View>('home');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState('');
  const [balance, setBalance] = useState(0);
  const [slots, setSlots] = useState<SlotRow[]>([]);
  const [pkgs, setPkgs] = useState<Pkg[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [foodieMine, setFoodieMine] = useState<FoodieMini[]>([]);
  const [wds, setWds] = useState<WdRow[]>([]);
  const [dva, setDva] = useState<Dva | null>(null);
  const [kyc, setKyc] = useState<Kyc | null>(null);
  const [avatarUrl, setAvatarUrl] = useState(''); const [avatarDl, setAvatarDl] = useState(false);
  const [fbonus, setFbonus] = useState<{ ready_kobo: number } | null>(null);
  const [pinSt, setPinSt] = useState<{ has_pin: boolean; locked_until?: string | null } | null>(null);
  const [rules, setRules] = useState<PublicRules>(DEFAULT_RULES); // operating numbers set by admins in the database
  const [kin, setKin] = useState<Kin | null>(null);
  const [acct, setAcct] = useState<AcctState | null>(null);
  const [merchItems, setMerchItems] = useState<ShopItem[]>([]); const [merchBought, setMerchBought] = useState<MerchBought | null>(null);
  const [details, setDetails] = useState<Details | null>(null); const [dGender, setDGender] = useState(''); const [dAddress, setDAddress] = useState(''); const [dDay, setDDay] = useState(''); const [dMonth, setDMonth] = useState(''); const [dYear, setDYear] = useState('');
  const [kName, setKName] = useState(''); const [kRel, setKRel] = useState(''); const [kPhone, setKPhone] = useState(''); const [kAddr, setKAddr] = useState('');
  const [flags, setFlags] = useState<FeatureFlags>(ALL_ON); // admin feature switches; the database enforces them, this only explains them
  const [bvn, setBvn] = useState('');
  const photoInput = useRef<HTMLInputElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [modal, setModal] = useState<'' | 'fund' | 'create' | 'confirm' | 'withdraw' | 'gate' | 'photo'>('');
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [pick, setPick] = useState('');
  const [slotName, setSlotName] = useState('');
  const [wdSlot, setWdSlot] = useState<SlotRow | null>(null);
  const [payouts, setPayouts] = useState<PayoutAcct[]>([]); const [banks, setBanks] = useState<[string, string][]>([]); const [wdAcct, setWdAcct] = useState('');
  const [pName, setPName] = useState(''); const [pPhone, setPPhone] = useState('');
  const [toast, setToast] = useState(''); const [toastErr, setToastErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [slotId, setSlotId] = useState('');
  const [notes, setNotes] = useState<NoteRow[]>([]); const [ring, setRing] = useState(false);
  const [chain, setChain] = useState<Chain | null>(null); const [refAvatars, setRefAvatars] = useState<Record<string, string>>({}); const [photo, setPhoto] = useState<{ url: string; name: string } | null>(null);
  const [legal, setLegal] = useState<LegalInfo>(EMPTY_LEGAL);
  const shownBal = useCountUp(balance);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = (m: string, err = false) => { setToast(m); setToastErr(err); if (toastTimer.current) clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 4500); };
  const go = (v: View) => { setView(v); setDrawer(false); window.scrollTo(0, 0); };

  // A weak or dropped connection must never log anyone out or leave them stuck. We read the saved session from the
  // device (no network needed), only go to sign-in when there truly is no session, keep whatever is already on screen
  // when a refresh fails, and retry by ourselves until the connection is back.
  const loadedRef = useRef(false);
  const load = useCallback(async () => {
    try {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) { window.location.assign('/login'); return; }
    const [p, w, s, k, l, wd, d, kc, po, nt, ch, lg, rl, fd, ff, nk, st, mi, mp, md] = await Promise.all([
      supabase.from('profiles').select('id,full_name,phone,avatar_path,role,created_at,referral_code').eq('id', user.id).single(),
      supabase.from('wallets').select('balance_kobo').eq('member_id', user.id).single(),
      supabase.from('savings_slots').select('id,package_id,name,weekly_amount_kobo,duration_weeks,fixed_maturity_amount_kobo,default_clearance_multiplier,maturity_fee_kobo,incentive_title,payout_kobo,bonus_awarded,chain_index,weeks_paid,status,next_due_at,created_at').eq('member_id', user.id).order('created_at'),
      supabase.from('savings_packages').select('id,name,description,weekly_amount_kobo,duration_weeks,fixed_maturity_amount_kobo,maturity_terms,default_clearance_multiplier,maturity_fee_kobo,registration_fee_kobo,bonus_kobo,incentive_title,incentive_details').eq('is_published', true).order('display_order').order('weekly_amount_kobo'),
      supabase.from('wallet_ledger').select('id,reference,kind,direction,amount_kobo,description,created_at').eq('member_id', user.id).order('created_at', { ascending: false }).limit(100),
      supabase.from('withdrawal_requests').select('id,slot_id,amount_kobo,status,review_note,created_at').eq('member_id', user.id).order('created_at', { ascending: false }),
      supabase.from('paystack_customers').select('status,account_name,account_number,bank_name').eq('member_id', user.id).maybeSingle(),
      supabase.from('member_kyc').select('bvn_last4,status,review_note').eq('member_id', user.id).maybeSingle(),
      supabase.from('payout_accounts').select('id,bank_code,bank_name,account_number,account_name,name_matches_profile,is_default,created_at,ownership_check').eq('member_id', user.id).order('is_default', { ascending: false }).order('created_at'),
      supabase.from('notifications').select('id,kind,title,body,data,read_at,created_at').eq('member_id', user.id).order('created_at', { ascending: false }).limit(50),
      supabase.rpc('get_my_chain'),
      supabase.rpc('get_legal_info'),
      supabase.rpc('get_public_rules'),
      supabase.from('foodie_enrollments').select('id,package_name,monthly_amount_kobo,months,months_paid,cycles_due,status,next_due_at').eq('member_id', user.id).in('status', ['active', 'completed']).order('created_at'),
      supabase.rpc('get_feature_flags'),
      supabase.from('next_of_kin').select('full_name,relationship,phone,address').eq('member_id', user.id).maybeSingle(),
      supabase.from('member_account_state').select('activation_status,activation_deadline,suspended_at,suspension_note').eq('member_id', user.id).maybeSingle(),
      supabase.from('merch_items').select('id,name,kind,price_kobo,image_url,description').eq('is_published', true).order('display_order'),
      supabase.from('merch_purchases').select('item_name,created_at').eq('member_id', user.id).maybeSingle(),
      supabase.from('member_details').select('gender,date_of_birth,address').eq('member_id', user.id).maybeSingle(),
    ]);
    const failed = [p, w, s, k, l, wd, d, kc, po, nt].find(r => r.error);
    if (failed) { if (!loadedRef.current) setLoadErr(NET_MSG); return; }
    setLoadErr(''); setEmail(user.email ?? '');
    setProfile(p.data as Profile); setBalance(w.data!.balance_kobo); setSlots((s.data ?? []) as SlotRow[]);
    setPkgs((k.data ?? []) as Pkg[]); setLedger((l.data ?? []) as LedgerRow[]); setWds((wd.data ?? []) as WdRow[]); setDva((d.data ?? null) as Dva | null); setKyc((kc.data ?? null) as Kyc | null);
    setPayouts((po.data ?? []) as PayoutAcct[]); setNotes((nt.data ?? []) as NoteRow[]);
    setFoodieMine((fd.data ?? []) as FoodieMini[]); // not in the failure check above: a Foodie problem must never break the rest of the app
    setChain(ch.error ? null : (ch.data as Chain)); // the chain is extra information: if it fails, the rest of the app still loads
    if (!rl.error) setRules(normalizeRules(rl.data)); // extra information (needs SQL 29): if it is missing, defaults are shown and the database still decides
    if (!nk.error) { const v = (nk.data ?? null) as Kin | null; setKin(prev => JSON.stringify(prev) === JSON.stringify(v) ? prev : v); }
    if (!md.error) { const v = (md.data ?? null) as Details | null; setDetails(prev => JSON.stringify(prev) === JSON.stringify(v) ? prev : v); }
    if (!st.error) setAcct((st.data ?? null) as AcctState | null);
    if (!mi.error) setMerchItems((mi.data ?? []) as ShopItem[]);
    if (!mp.error) setMerchBought((mp.data ?? null) as MerchBought | null);
    if (!ff.error) setFlags(normalizeFlags(ff.data)); // extra information: if it fails, everything is treated as on and the database still decides
    if (!lg.error) setLegal(normalizeLegal(lg.data)); // extra information: if it fails, the rest of the app still loads
    const fb = await supabase.rpc('get_my_foodie_referral_bonus'); if (!fb.error) setFbonus(fb.data as { ready_kobo: number });
    const ps = await supabase.rpc('get_pin_status'); if (!ps.error) setPinSt(ps.data as { has_pin: boolean });
    loadedRef.current = true; setLoaded(true);
    } catch { if (!loadedRef.current) setLoadErr(NET_MSG); } // network dropped mid-request
  }, [supabase]);

  const { ensurePin, openCreate: openPinCreate, openChange: openPinChange, openForgot: openPinForgot, node: pinNode } = usePinGate(supabase, profile?.id, load);

  useEffect(() => {
    if (!loadErr) return;
    let n = 0; let t: ReturnType<typeof setTimeout>;
    const tick = () => { load(); n += 1; t = setTimeout(tick, Math.min(3000 * 2 ** n, 30000)); };
    t = setTimeout(tick, 3000);
    const back = () => load();
    window.addEventListener('online', back);
    return () => { clearTimeout(t); window.removeEventListener('online', back); };
  }, [loadErr, load]);

  useEffect(() => {
    load();
    const refresh = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', refresh);
    const t = setInterval(refresh, 30000);
    return () => { document.removeEventListener('visibilitychange', refresh); clearInterval(t); };
  }, [load]);

  // My own photo. The bucket is private, so we ask for a signed link; if that fails (or the image will not
  // load from it) we download the file directly and show it from memory, so the member always sees their photo.
  useEffect(() => {
    const path = profile?.avatar_path;
    if (!path) { setAvatarUrl(''); return; }
    let live = true; let blobUrl = '';
    const fromDownload = async () => {
      const dl = await supabase.storage.from('avatars').download(path);
      if (!live || dl.error || !dl.data) return;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      blobUrl = URL.createObjectURL(dl.data); setAvatarUrl(blobUrl);
    };
    const sign = async () => {
      if (avatarDl) { await fromDownload(); return; }
      const { data, error } = await supabase.storage.from('avatars').createSignedUrl(path, 3600);
      if (!live) return;
      if (data?.signedUrl && !error) setAvatarUrl(data.signedUrl); else await fromDownload();
    };
    sign(); const t = setInterval(sign, 50 * 60_000);
    return () => { live = false; clearInterval(t); if (blobUrl) URL.revokeObjectURL(blobUrl); };
  }, [supabase, profile?.avatar_path, avatarDl]);
  const onAvatarError = () => { if (!avatarDl) setAvatarDl(true); };

  // Photos of the people in my chain (private bucket; the database allows a referrer to read their referrals' photos).
  const refKey = useMemo(() => Array.from(new Set([...(chain?.referrals ?? []).map(r => r.avatar_path), ...(chain?.investments ?? []).flatMap(i => i.children.map(c => c.owner_avatar_path))].filter((x): x is string => !!x))).sort().join('|'), [chain]);
  useEffect(() => {
    if (!refKey) { setRefAvatars({}); return; }
    const paths = refKey.split('|'); let live = true;
    const sign = () => supabase.storage.from('avatars').createSignedUrls(paths, 3600).then(({ data }) => { if (!live || !data) return; const m: Record<string, string> = {}; data.forEach(d => { if (d.path && d.signedUrl) m[d.path] = d.signedUrl; }); setRefAvatars(m); });
    sign(); const t = setInterval(sign, 50 * 60_000);
    return () => { live = false; clearInterval(t); };
  }, [supabase, refKey]);

  // Live notifications: the database writes them; Realtime pushes them here as they happen.
  useEffect(() => {
    const uid = profile?.id; if (!uid) return;
    const ch = supabase.channel(`notes-${uid}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `member_id=eq.${uid}` }, payload => {
      const n = payload.new as NoteRow;
      setNotes(prev => prev.some(x => x.id === n.id) ? prev : [n, ...prev].slice(0, 50));
      say(n.title); setRing(true); setTimeout(() => setRing(false), 1400); load();
    }).subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, profile?.id]);

  const needBanks = view === 'payouts' || modal === 'withdraw';
  useEffect(() => {
    if (!needBanks || banks.length) return;
    fetch('/api/payout/banks').then(r => r.json()).then(j => { if (Array.isArray(j.banks)) setBanks(j.banks); }).catch(() => { /* retried next time the screen opens */ });
  }, [needBanks, banks.length]);

  // Run a server-side operation once, with double-tap protection and friendly errors.
  async function act(fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string | (() => string)) {
    if (busy) return false; setBusy(true);
    try {
      const { error } = await fn();
      if (error) { say(error.message || 'Something went wrong. Please try again.', true); return false; }
      say(typeof ok === 'function' ? ok() : ok); await load(); return true;
    } catch { say('Network problem. Please try again.', true); return false; }
    finally { setBusy(false); }
  }
  const needFunds = (kobo: number) => { if (balance < kobo) { say(`Your wallet needs ${naira(kobo)}. Please fund it first.`, true); setModal('fund'); return true; } return false; };

  const slotInfo = useMemo(() => Object.fromEntries(slots.map(x => [x.id, { bonus: x.fixed_maturity_amount_kobo - x.weekly_amount_kobo * x.duration_weeks, payout: x.payout_kobo, awarded: x.bonus_awarded }])) as Record<string, SlotInfo>, [slots]);
  const invOf = (id: string) => chain?.investments.find(i => i.id === id) ?? null;
  const wdOf = (id: string) => wds.find(w => w.slot_id === id && w.status !== 'rejected' && w.status !== 'cancelled');
  const label = (s: SlotRow) => { const w = wdOf(s.id); if (w) return w.status === 'paid' ? 'Paid' : 'Requested'; return ({ active: 'Active', defaulted: 'Defaulted', matured: 'Matured', cleared: 'Cleared', cancelled: 'Cancelled' } as const)[s.status]; };
  const next = useMemo(() => slots.filter(s => s.status === 'active' && s.next_due_at).map(s => s.next_due_at!).sort()[0], [slots]);
  const dueTotal = useMemo(() => next ? slots.filter(s => s.status === 'active' && s.next_due_at && s.next_due_at <= new Date(new Date(next).getTime() + 3600000).toISOString()).reduce((a, s) => a + s.weekly_amount_kobo, 0) : 0, [slots, next]);
  const saved = slots.reduce((a, s) => a + s.weeks_paid * s.weekly_amount_kobo, 0);
  const forecast = useMemo(() => forecastNextDeduction(acct?.activation_status === 'awaiting_advance' ? [] : slots, balance), [slots, balance, acct]); // nothing is collected while an account is still activating
  const watch = useTransferWatch(balance, load, n => say(`${naira(n)} received. Your wallet has been credited.`));
  const openSlot = (id: string) => { setSlotId(id); go('slot'); };
  const tabOn = (k: View) => view === k || (view === 'slot' && k === 'savings');
  const fundNow = () => { go('wallet'); };

  const profileComplete = !!profile?.full_name?.trim() && !!profile?.phone && (details?.address?.trim().length ?? 0) >= 5 && !!kyc && kyc.status !== 'rejected';
  const isSuspended = !!acct?.suspended_at;
  const activation = acct?.activation_status ?? 'inactive';
  const hasBank = payouts.length > 0;
  const accountReady = profileComplete && hasBank && !!kin;
  const firstSlot = slots.filter(x => x.status !== 'cancelled').sort((a, b) => a.chain_index - b.chain_index)[0] ?? null;
  const advanceWeeks = firstSlot ? Math.max(0, Math.min(rules.activation_advance_weeks, firstSlot.duration_weeks - firstSlot.weeks_paid)) : 0;
  const advanceAmt = firstSlot ? advanceWeeks * firstSlot.weekly_amount_kobo : 0;
  const deadlineText = acct?.activation_deadline ? lagos(acct.activation_deadline, { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  const missingForActivation = [!profile?.full_name?.trim() && 'your full name', !profile?.phone && 'your phone number', (details?.address?.trim().length ?? 0) < 5 && 'your address', (!kyc || kyc.status === 'rejected') && 'your BVN', !hasBank && 'a payout bank account', !kin && 'your next of kin'].filter(Boolean) as string[];
  function openCreate() {
    if (isSuspended) { say('Your account is suspended. Please contact support.', true); return; }
    if (activation === 'awaiting_advance') { askAdvance(); return; }
    if (!flags.new_investments) { say(PAUSED_MESSAGE.new_investments, true); return; }
    if (!profileComplete || (activation === 'inactive' && !accountReady)) { setModal('gate'); return; }
    setPick(masterPkgId ?? pkgs[0]?.id ?? ''); setSlotName(''); setModal('create');
  }
  function askAdvance() {
    if (!firstSlot || advanceWeeks <= 0) return;
    if (needFunds(advanceAmt)) return;
    setConfirm({ title: 'Finish activating your account', body: `Pay ${advanceWeeks} weeks of ${TERMS.thrift} together (${naira(advanceAmt)}) from your wallet.${deadlineText ? ` Do it before ${deadlineText}, or your activation is reversed and nothing is refunded.` : ''}`, label: `Pay ${naira(advanceAmt)}`, amount: advanceAmt,
      next: 'Your account becomes active and you can open more contributions. Each new contribution is activated before you save in it.', run: () => act(() => supabase.rpc('pay_activation_advance'), 'Your account is activated.') });
    setModal('confirm');
  }
  function askMerch(m: ShopItem, size: string | null) {
    if (needFunds(m.price_kobo)) return;
    setConfirm({ title: `Buy the ${m.name}${size ? ` (${size})` : ''}?`, body: `${naira(m.price_kobo)} will be taken from your wallet. You can buy only one Hifreety item in the app. Wear it when you collect your incentive in person. To buy another one later, visit the Hifreety office.`, label: `Pay ${naira(m.price_kobo)}`, amount: m.price_kobo,
      next: 'Your purchase is recorded on your account.', run: () => act(() => supabase.rpc('buy_merch', { p_item_id: m.id, p_size: size }), `${m.name} bought.`) });
    setModal('confirm');
  }
  async function saveKin() {
    if (!profile) return;
    const n = kName.trim(), r = kRel.trim(), a = kAddr.trim(); const phone = kPhone.trim() ? normalizePhone(kPhone) : null;
    if (n.length < 2 || r.length < 2 || a.length < 3) return say('Fill in your next of kin’s name, relationship and address.', true);
    if (!phone) return say('Enter a valid phone number for your next of kin, for example 08012345678.', true);
    await act(() => supabase.from('next_of_kin').upsert({ member_id: profile.id, full_name: n, relationship: r, phone, address: a }, { onConflict: 'member_id' }), 'Next of kin saved.');
  }
  function createSlot() {
    if (!profileComplete || (activation === 'inactive' && !accountReady)) { setModal('gate'); return; }
    const p = shownPkgs.find(x => x.id === pick); const fee = p ? p.registration_fee_kobo + p.weekly_amount_kobo : 0;
    if (!p || needFunds(fee)) return;
    const name = slotName.trim() || null;
    setConfirm({ title: `Start ${p.name}?`, body: `${TERMS.activation} ${naira(p.registration_fee_kobo)} and your first ${TERMS.thrift} ${naira(p.weekly_amount_kobo)} are paid from your wallet now. The plan's terms are locked once you start.`, label: fee > 0 ? `Pay ${naira(fee)} and start` : 'Start contributing', amount: fee,
      next: `${activation === 'inactive' ? `To finish activating, pay the next ${rules.activation_advance_weeks} weeks of ${TERMS.thrift} together within ${rules.activation_window_hours} hours, or the activation is reversed and nothing is refunded. ` : ''}Your ${TERMS.thrift} of ${naira(p.weekly_amount_kobo)} is then taken from your wallet every Saturday for ${p.duration_weeks} weeks.`,
      run: () => act(() => supabase.rpc('create_savings_slot', { p_package_id: p.id, p_slot_name: name }), `Contribution started. ${TERMS.activation} and first ${TERMS.thrift} paid from your wallet.`).then(ok => { if (ok) go('savings'); return ok; }) });
    setModal('confirm');
  }
  const defaulted = slots.filter(s => s.status === 'defaulted');
  const defaultFee = (s: SlotRow) => Math.round(s.weekly_amount_kobo * s.default_clearance_multiplier);
  const allDefaultsFee = defaulted.reduce((a, s) => a + defaultFee(s), 0);
  function askDefault(s: SlotRow) {
    const fee = defaultFee(s);
    if (needFunds(fee)) return;
    setConfirm({ title: 'Clear default', body: `You missed ${naira(s.weekly_amount_kobo)}. A default is cleared by paying double: ${naira(fee)} will be taken from your wallet and your contribution becomes active again.`, label: `Pay ${naira(fee)}`, amount: fee, next: s.weeks_paid + 1 >= s.duration_weeks ? `This payment counts as your final week, so your contribution becomes ${TERMS.maturity.toLowerCase()}. You can then pay the ${TERMS.clearance} and request your withdrawal.` : `This payment counts as one week paid. Your contribution becomes active again and ${TERMS.thrift} continues from the next Saturday.`, run: () => act(() => supabase.rpc('clear_savings_default', { p_slot_id: s.id }), 'Default cleared. Your contribution is active again.') });
    setModal('confirm');
  }
  function askAllDefaults() {
    if (!defaulted.length || needFunds(allDefaultsFee)) return;
    setConfirm({ title: `Clear all defaults (${defaulted.length})`, body: `Each default is cleared by paying double the missed ${TERMS.thrift}. ${defaulted.map(s => `${s.name}: ${naira(defaultFee(s))}`).join(' · ')}. Total ${naira(allDefaultsFee)} will be taken from your wallet.`, label: `Pay ${naira(allDefaultsFee)}`, amount: allDefaultsFee, next: `Each cleared default counts as one week paid. Those contributions become active again and ${TERMS.thrift} continues from the next Saturday.`, run: () => act(() => supabase.rpc('clear_all_savings_defaults'), `All ${defaulted.length} default${defaulted.length > 1 ? 's' : ''} cleared. Your contributions are active again.`) });
    setModal('confirm');
  }
  function askMaturity(s: SlotRow) {
    if (needFunds(s.maturity_fee_kobo)) return;
    const inv = invOf(s.id); const contrib = s.weekly_amount_kobo * s.duration_weeks; const bonus = s.fixed_maturity_amount_kobo - contrib;
    const known = !!inv && bonus > 0; const secured = !!inv?.has_good_child;
    const fee = s.maturity_fee_kobo > 0 ? `The ${TERMS.clearance} of ${naira(s.maturity_fee_kobo)} will be taken from your wallet.` : `There is no ${TERMS.clearance}.`;
    const body = !known ? `${fee} Then you can request your payout.${bonus > 0 ? ` The ${TERMS.bonus.toLowerCase()} is paid only if a child contribution is in good standing when you clear.` : ''}`
      : secured ? `${fee} A child contribution is in good standing, so you will receive the full ${TERMS.total} of ${naira(s.fixed_maturity_amount_kobo)}, including the ${naira(bonus)} ${TERMS.bonus.toLowerCase()}.`
      : `${fee} Heads up: none of your child contributions is in good standing yet, so clearing now pays only your total thrift of ${naira(contrib)} and you lose the ${naira(bonus)} ${TERMS.bonus.toLowerCase()}. You can wait and clear later, once a child contribution is in good standing.`;
    const fbExtra = (fbonus?.ready_kobo ?? 0) > 0 ? ` Your Foodie referral bonus of ${naira(fbonus!.ready_kobo)} will also be added to this payout.` : '';
    let result = 'Contribution cleared. You can now request withdrawal.';
    setConfirm({ title: 'Clear contribution', body: body + fbExtra, label: !known || secured ? (s.maturity_fee_kobo > 0 ? `Pay ${naira(s.maturity_fee_kobo)}` : 'Clear contribution') : `Clear without bonus${s.maturity_fee_kobo > 0 ? ` · ${naira(s.maturity_fee_kobo)}` : ''}`, notice: PAYOUT_NOTICE, amount: s.maturity_fee_kobo,
      next: !known ? 'Your contribution is marked cleared and you can request your payout.' : secured ? `Your contribution is marked cleared and you can request your ${TERMS.total} of ${naira(s.fixed_maturity_amount_kobo)}.` : `Your contribution is marked cleared and you can request ${naira(contrib)}.`,
      run: () => act(async () => {
        const r = await supabase.rpc('clear_savings_maturity', { p_slot_id: s.id });
        const d = r.data as { bonus_awarded?: boolean; payout_kobo?: number; foodie_referral_bonus_kobo?: number } | null;
        if (!r.error && d && typeof d.payout_kobo === 'number') result = d.bonus_awarded ? `Contribution cleared. Your full payout of ${naira(d.payout_kobo)} is ready to withdraw.` : `Contribution cleared without the ${TERMS.bonus.toLowerCase()}. ${naira(d.payout_kobo)} is ready to withdraw.`;
        if (!r.error && d?.foodie_referral_bonus_kobo) result += ` This includes your Foodie referral bonus of ${naira(d.foodie_referral_bonus_kobo)}.`;
        return r;
      }, () => result) });
    setModal('confirm');
  }
  function askCancel(w: WdRow) {
    setConfirm({ title: 'Cancel request', body: `Your ${naira(w.amount_kobo)} withdrawal request will be cancelled. You can submit a new one afterwards.`, label: 'Cancel request', run: () => act(() => supabase.rpc('cancel_withdrawal_request', { p_withdrawal_id: w.id }), 'Withdrawal request cancelled.') });
    setModal('confirm');
  }
  function openWithdraw(s: SlotRow) { if (!flags.withdrawals) { say(PAUSED_MESSAGE.withdrawals, true); return; } setWdSlot(s); setWdAcct(payouts.find(a => a.is_default)?.id ?? payouts[0]?.id ?? ''); setModal('withdraw'); }
  function submitWithdraw() {
    if (!wdSlot || !wdAcct) return;
    const a = payouts.find(x => x.id === wdAcct); const sl = wdSlot; const acct = wdAcct;
    setConfirm({ title: 'Request this withdrawal?', body: `${naira(sl.payout_kobo ?? sl.fixed_maturity_amount_kobo)} from ${sl.name} will be paid to ${a ? `${a.bank_name} ${a.account_number} (${a.account_name})` : 'your selected account'}. It does not go into your wallet.`, label: 'Yes, request withdrawal', notice: PAYOUT_NOTICE,
      next: 'An admin reviews your request, then the money is sent to that account. You can cancel it while it is still pending.',
      run: async () => { if (!(await ensurePin())) return; await act(() => supabase.rpc('request_savings_withdrawal', { p_slot_id: sl.id, p_payout_account_id: acct }), 'Withdrawal requested. We will notify you as it moves.'); } });
    setModal('confirm');
  }
  const onAcctSaved = (a: PayoutAcct) => { setPayouts(list => [...list.map(x => a.is_default ? { ...x, is_default: false } : x), a]); setWdAcct(a.id); say('Payout account saved.'); load(); };
  const makeDefault = async (a: PayoutAcct) => { if (!(await ensurePin())) return; await act(() => supabase.rpc('set_default_payout_account', { p_id: a.id }), 'Default payout account updated.'); };
  function askRemoveAcct(a: PayoutAcct) {
    setConfirm({ title: 'Remove payout account', body: `${a.bank_name} ending ${a.account_number.slice(-4)} will be removed. Withdrawals you already requested are not affected.`, label: 'Remove account', run: async () => { if (!(await ensurePin())) return; await act(() => supabase.rpc('delete_payout_account', { p_id: a.id }), 'Payout account removed.'); } });
    setModal('confirm');
  }
  async function setupFunding() {
    if (busy) return; setBusy(true);
    try {
      const r = await fetch('/api/paystack/dva', { method: 'POST' }); const j = await r.json().catch(() => ({}));
      if (!r.ok) say(j.error || 'Could not set up funding. Please try again.', true); else say('Funding account requested. Details appear here shortly.');
      await load();
    } catch { say('Network problem. Please try again.', true); } finally { setBusy(false); }
  }
  // Fill the forms from what is saved. Only when the saved data itself changes, so typing is never overwritten by a refresh.
  useEffect(() => { const [y, m, d] = (details?.date_of_birth ?? '').split('-'); setDGender(details?.gender ?? ''); setDAddress(details?.address ?? ''); setDYear(y ?? ''); setDMonth(m ? String(Number(m)) : ''); setDDay(d ? String(Number(d)) : ''); }, [details]);
  useEffect(() => { setKName(kin?.full_name ?? ''); setKRel(kin?.relationship ?? ''); setKPhone(kin?.phone ?? ''); setKAddr(kin?.address ?? ''); }, [kin]);
  async function saveDetails() {
    if (!profile) return;
    const addr = dAddress.trim(); if (addr.length < 5) return say('Enter your address (house number, street, area and city).', true);
    const any = dDay || dMonth || dYear; let dob: string | null = null;
    if (any) {
      const y = Number(dYear), m = Number(dMonth), d = Number(dDay); const t = new Date(Date.UTC(y, m - 1, d));
      if (!y || !m || !d || t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d || t.getTime() > Date.now()) return say('Choose a valid date of birth, or clear all three boxes.', true);
      dob = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
    await act(() => supabase.from('member_details').upsert({ member_id: profile.id, address: addr, gender: dGender || null, date_of_birth: dob }, { onConflict: 'member_id' }), 'Details saved.');
  }
  function openProfile() { setPName(profile?.full_name ?? ''); setPPhone(profile?.phone ?? ''); setKName(kin?.full_name ?? ''); setKRel(kin?.relationship ?? ''); setKPhone(kin?.phone ?? ''); setKAddr(kin?.address ?? ''); go('profile'); }
  async function doSaveProfile(phone: string | null) {
    if (!profile) return false;
    return act(async () => {
      const r = await supabase.from('profiles').update({ full_name: pName.trim(), phone }).eq('id', profile.id);
      if (r.error?.code === '23505') return { error: { message: 'We could not save that phone number. Please check it and try again.' } };
      return r;
    }, 'Profile saved.');
  }
  function saveProfile() {
    if (!profile) return;
    if (pName.trim().length < 2) return say('Enter your full name.', true);
    const phone = pPhone.trim() ? normalizePhone(pPhone) : null;
    if (pPhone.trim() && !phone) return say('Enter a valid phone number, for example 08012345678.', true);
    const nameChanged = !!profile.full_name?.trim() && pName.trim() !== profile.full_name.trim();
    const phoneChanged = !!profile.phone && phone !== profile.phone;
    if (!nameChanged && !phoneChanged) { void doSaveProfile(phone); return; }
    const parts = [nameChanged && `Name: ${profile.full_name!.trim()} → ${pName.trim()}`, phoneChanged && `Phone: ${profile.phone} → ${phone ?? 'none'}`].filter(Boolean).join(' · ');
    const tail = `${phoneChanged ? ' You will sign in with the new number from now on.' : ''}${nameChanged ? ' Your name should match your bank accounts. Payouts to an account in a different name are reviewed by an admin.' : ''}`;
    setConfirm({ title: 'Change your details?', body: `${parts}.${tail}`, label: 'Yes, save changes', run: async () => { if (!(await ensurePin())) return; await doSaveProfile(phone); } });
    setModal('confirm');
  }
  async function doSubmitBvn() {
    const ok = await act(() => supabase.rpc('submit_bvn', { p_bvn: bvn }), 'BVN submitted.');
    if (ok) {
      setBvn('');
      // Automatic review: the server checks the BVN with Paystack and approves it when the name matches.
      const j = await fetch('/api/kyc/verify', { method: 'POST' }).then(r => r.json()).catch(() => null);
      if (j?.status === 'verified') say('BVN verified.');
      load();
    }
    return ok;
  }
  function submitBvn() {
    if (!/^[0-9]{11}$/.test(bvn)) return say('A BVN is exactly 11 digits.', true);
    setConfirm({ title: 'Submit this BVN?', body: `You entered ${bvn}. Check every digit against your bank records. We check it with Paystack, and an admin reviews it if we cannot match it to your name. You cannot change it afterwards unless it is rejected.`, label: 'Yes, submit BVN', run: doSubmitBvn });
    setModal('confirm');
  }
  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f || !profile) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return say('Choose a JPG, PNG or WebP photo.', true);
    if (f.size > 15 * 1024 * 1024) return say('That photo is too large. Choose one under 15 MB.', true);
    const old = profile.avatar_path;
    await act(async () => {
      let blob: Blob;
      try { blob = await toAvatarJpeg(f); } catch { return { error: { message: 'We could not read that image. Try another photo.' } }; }
      const path = `${profile.id}/${Date.now()}.jpg`;
      const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (up.error) return { error: { message: 'Upload failed. Please try again.' } };
      const r = await supabase.from('profiles').update({ avatar_path: path }).eq('id', profile.id);
      if (r.error) { await supabase.storage.from('avatars').remove([path]); return { error: { message: 'Could not save your photo. Please try again.' } }; }
      if (old) await supabase.storage.from('avatars').remove([old]);
      return { error: null };
    }, 'Profile photo updated.');
  }
  function askRemovePhoto() {
    if (!profile?.avatar_path) return;
    setConfirm({ title: 'Remove your profile photo?', body: 'Your photo will be deleted. People in your chain will see your initials instead. You can add a new photo any time.', label: 'Remove photo', tone: 'danger', run: removePhoto });
    setModal('confirm');
  }
  async function removePhoto() {
    if (!profile?.avatar_path) return false;
    const old = profile.avatar_path;
    return act(async () => {
      const r = await supabase.from('profiles').update({ avatar_path: null }).eq('id', profile.id);
      if (!r.error) await supabase.storage.from('avatars').remove([old]);
      return r;
    }, 'Profile photo removed.');
  }
  async function signOut() { clearSecurityState(profile?.id); await supabase.auth.signOut(); window.location.assign('/login'); }
  const viewMyPhoto = () => { if (!avatarUrl) return; setPhoto({ url: avatarUrl, name: 'Your profile photo' }); setModal('photo'); };
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => say('Copied.'), () => say('Could not copy.'));

  const unread = notes.filter(n => !n.read_at).length;
  const markRead = async (ids?: string[]) => {
    const { error } = await supabase.rpc('mark_notifications_read', { p_ids: ids ?? null });
    if (error) { say('Could not update notifications.', true); return; }
    const now = new Date().toISOString();
    setNotes(prev => prev.map(n => (!n.read_at && (!ids || ids.includes(n.id))) ? { ...n, read_at: now } : n));
  };
  const openNote = (n: NoteRow) => {
    if (!n.read_at) markRead([n.id]);
    if (n.data?.admin) { window.location.assign('/admin'); return; }
    const v = n.data?.view;
    if (v === 'profile') openProfile(); else if (v && ['home', 'savings', 'wallet', 'activity', 'packages', 'chain', 'terms', 'foodie'].includes(v)) go(v as View);
  };
  const ago = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); if (m < 1) return 'Just now'; if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); return h < 24 ? `${h} h ago` : shortDate(iso); };

  const step = (s: SlotRow) => {
    const st = label(s);
    if (st === 'Defaulted') return { text: `Clear default · ${naira(Math.round(s.weekly_amount_kobo * s.default_clearance_multiplier))}`, tone: 'warn', run: () => askDefault(s), hint: `You missed ${naira(s.weekly_amount_kobo)}. Clearing the default costs double (${naira(Math.round(s.weekly_amount_kobo * s.default_clearance_multiplier))}). Your contribution is paused until then.` };
    if (st === 'Matured') return { text: s.maturity_fee_kobo > 0 ? `Clear contribution · ${TERMS.clearance} ${naira(s.maturity_fee_kobo)}` : 'Clear contribution', tone: 'ok', run: () => askMaturity(s), hint: `Your contribution has reached maturity. Pay the ${TERMS.clearance} to unlock your withdrawal.${invOf(s.id) && s.fixed_maturity_amount_kobo > s.weekly_amount_kobo * s.duration_weeks ? (invOf(s.id)!.has_good_child ? ` Your ${TERMS.bonus.toLowerCase()} is secured.` : ` Your ${TERMS.bonus.toLowerCase()} is not secured yet: it needs a child contribution in good standing.`) : ''}` };
    if (st === 'Cleared') return { text: `Withdraw ${naira(s.payout_kobo ?? s.fixed_maturity_amount_kobo)}`, tone: 'ok', run: () => openWithdraw(s), hint: 'Contribution cleared. Request your withdrawal. Money is expected in your bank within 7 working days.' };
    if (st === 'Requested') return { text: '', tone: '', run: () => {}, hint: 'Withdrawal requested. Waiting for admin approval.' };
    if (st === 'Paid') return { text: '', tone: '', run: () => {}, hint: 'Withdrawal paid.' };
    return { text: '', tone: '', run: () => {}, hint: s.next_due_at && st === 'Active' ? `Next deduction: ${lagos(s.next_due_at, { weekday: 'long', day: 'numeric', month: 'short' })}, 12:00 am.` : '' };
  };
  const SlotCard = ({ s }: { s: SlotRow }) => { const st = step(s); const inv = invOf(s.id); const hasBonus = s.fixed_maturity_amount_kobo > s.weekly_amount_kobo * s.duration_weeks; return <div className={`slot s-${s.status}`} key={s.id}>
    <div className="slot-head"><div className="slot-symbol"><PiggyBank size={22} /></div><div className="grow"><b>{s.name}</b><small>{naira(s.weekly_amount_kobo)} {TERMS.thrift.toLowerCase()} · {s.duration_weeks} weeks</small></div><span className={`status ${label(s).toLowerCase()}`}>{label(s) === 'Matured' ? TERMS.maturity : label(s)}</span></div>
    <div className="meta"><span>Progress</span><b>{s.weeks_paid} of {s.duration_weeks} weeks</b></div>
    <div className="progress"><i style={{ width: `${Math.min(100, s.weeks_paid / s.duration_weeks * 100)}%` }} /></div>
    <div className="meta"><span>Contributed {naira(s.weeks_paid * s.weekly_amount_kobo)}</span><span>{TERMS.total} {naira(s.payout_kobo ?? s.fixed_maturity_amount_kobo)}</span></div>
    {inv && <div className="meta"><span>Standing</span><StandingBadge s={inv.standing} /></div>}
    {inv && <BonusLine inv={inv} bonus={hasBonus} />}
    {s.status === 'cleared' && s.bonus_awarded === false && hasBonus && <p className="bonus no"><span><b>Cleared without the {TERMS.bonus.toLowerCase()}.</b> No child contribution was in good standing, so only your total thrift is paid.</span></p>}
    {s.incentive_title && <div className="meta"><span>{TERMS.incentives}</span><b>{s.incentive_title}</b></div>}
    {st.hint && <p className="hint">{st.hint}</p>}
    {st.text && <button className={`btn ${st.tone}`} disabled={busy} onClick={st.run}>{st.text} <ArrowRight size={18} /></button>}
    <button className="link detail-link" onClick={() => openSlot(s.id)} aria-label={`View details for ${s.name}`}>View details <ChevronRight size={16} aria-hidden="true" /></button>
  </div>; };
  const TxRow = ({ t }: { t: LedgerRow }) => { const cr = t.direction === 'credit'; return <div className="row" key={t.id}><div className={`ico ${cr ? 'in' : ''}`}>{cr ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}</div><div className="grow"><b>{KIND[t.kind] ?? t.kind}</b><small>{shortDate(t.created_at)}{t.kind === 'top_up' ? ` · Ref ${t.reference.replace(/^paystack:/, '')}` : ''}</small></div><strong className={cr ? 'pos' : 'neg'}>{cr ? '+' : '−'}{naira(t.amount_kobo)}</strong></div>; };
  const MerchCard = () => <div className="card"><div className="row"><div className="ico"><Shirt size={20} /></div><div className="grow"><b>Hifreety T-shirt or cap</b><small>{merchBought ? `You bought the ${merchBought.item_name}. Wear it when you collect your incentive in person.` : 'Needed to receive incentives. You buy it once.'}</small></div></div><button className="btn ok wide" onClick={() => go('shop')}>{merchBought ? 'View shop' : 'Open shop'} <ArrowRight size={18} /></button></div>;
  const ClearAll = () => defaulted.length > 0 ? <button className="btn warn wide" disabled={busy} onClick={askAllDefaults}>Clear all defaults · {naira(allDefaultsFee)} ({defaulted.length}) <ArrowRight size={18} /></button> : null;
  const attention = slots.filter(s => ['Defaulted', 'Matured', 'Cleared'].includes(label(s)));
  const Info = ({ rows }: { rows: [string, string][] }) => <div className="card">{rows.map(([a, b]) => <div className="info" key={a}><b>{a}</b><p>{b}</p></div>)}</div>;
  const isAdmin = profile?.role === 'admin' || profile?.role === 'super_admin';
  const hour = Number(lagos(new Date().toISOString(), { hour: 'numeric', hour12: false }));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const initials = (profile?.full_name || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
  // Your own chained contributions repeat the plan of your first one (the database enforces it). A referral's first one can be any plan.
  const masterPkgId = slots.filter(x => x.status !== 'cancelled').sort((a, b) => a.chain_index - b.chain_index)[0]?.package_id ?? null;
  const shownPkgs = masterPkgId ? pkgs.filter(p => p.id === masterPkgId) : pkgs;
  const chosen = shownPkgs.find(p => p.id === pick);
  const FundingBox = () => dva?.status === 'active' && dva.account_number ? <div className="dva"><small>Transfer any amount to</small><span className="num">{dva.account_number}</span><b>{dva.account_name}</b><small>{dva.bank_name}</small><button className="btn ghost" onClick={() => copy(dva.account_number!)}><Copy size={18} /> Copy account number</button><TransferWatch waiting={watch.waiting} timedOut={watch.timedOut} onStart={watch.start} onStop={watch.stop} suggested={forecast && forecast.shortfall > 0 ? naira(forecast.shortfall) : undefined} /></div>
    : dva?.status === 'pending' ? <p className="fine">Your funding account is being created. This usually takes a few moments.</p>
    : <><p className="fine">{dva?.status === 'failed' ? 'We could not create your funding account last time. You can try again.' : 'Get your personal bank account number to fund your wallet.'}</p><button className="btn ok wide" disabled={busy} onClick={setupFunding}>Get my funding account <ArrowRight size={18} /></button></>;

  if (!loaded && !loadErr) return <Loader label="Loading your account" />;
  if (!loaded) return <div className="auth"><div className="card auth-card">{loadErr ? <><div className="banner"><AlertCircle size={20} />{loadErr}</div><button className="btn ok wide" onClick={load}>Try now</button></> : <p className="empty">Loading your account…</p>}</div></div>;

  return <div className="shell">
    <aside className={`side ${drawer ? 'open' : ''}`}>
      <div className="brand"><img src="/logo-mark.png" alt="Hifreety" className="logo" /><div className="brand-text"><b>Hifreety</b><small>EMPOWERMENT</small></div><button className="x" aria-label="Close menu" onClick={() => setDrawer(false)}><X size={24} /></button></div>
      <nav>
        <div className="group desk">MAIN</div>
        {TABS.map(([k, l, I]) => <button key={k} className={`nav ${tabOn(k) ? 'on' : ''} desk`} onClick={() => go(k)}><I size={22} />{l}</button>)}
        <div className="group">MORE</div>
        {MORE.map(([k, l, I]) => <button key={k} className={`nav ${view === k ? 'on' : ''}`} onClick={() => go(k)}><I size={22} /><span className="grow">{l}</span><ChevronRight size={18} className="chev" /></button>)}
      </nav>
      <div className="side-foot">
        <button className="side-user" onClick={openProfile} aria-label="Open your profile"><span className="avatar sm">{avatarUrl ? <img src={avatarUrl} alt="" onError={onAvatarError} /> : initials}</span><span className="grow"><b>{profile?.full_name || 'Your profile'}</b><small>{email}</small></span></button>
        {isAdmin && <a className="nav" href="/admin"><Settings size={22} />Admin console</a>}<button className="nav" onClick={signOut}><LogOut size={22} />Sign out</button></div>
    </aside>
    {drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
    <main className="main">
      <header className="top"><img src="/logo-mark.png" alt="" className="top-logo" /><h1>{TITLES[view]}</h1>
        <button className={`icon bell${ring ? ' ring' : ''}`} aria-label="Notifications" onClick={() => go('notifications')}><Bell size={26} />{unread > 0 && <em key={unread} className="badge pin pop">{unread}</em>}</button><button className="avatar" aria-label="Profile" onClick={openProfile}>{avatarUrl ? <img src={avatarUrl} alt="" onError={onAvatarError} /> : initials}</button></header>
      <div className="content">
        {loadErr && <div className="banner" role="alert"><AlertCircle size={20} />{loadErr}<button className="btn light" onClick={load}>Retry</button></div>}
        <div key={view} className="view">
        {view === 'home' && <>
          <p className="hello">{greet}, {(profile?.full_name || '').split(/\s+/)[0] || 'there'}</p>
          <div className="balance"><span>Wallet balance</span><b>{naira(shownBal)}</b><div className="bal-row"><button className="btn light" onClick={() => setModal('fund')}><Plus size={18} /> Fund wallet</button></div></div>
          <ShortfallBanner f={forecast} balance={balance} naira={naira} weekday={iso => lagos(iso, { weekday: 'long' })} onFund={fundNow} />
          {slots.length > 0 && chain && <StandingBanner chain={chain} onOpen={() => go('chain')} />}
          {pinSt && !pinSt.has_pin && <div className="card prompt"><div className="grow"><b>Create your PIN</b><small>Keeps your account safe. You need it to withdraw.</small></div><button className="btn ok" onClick={() => { openPinCreate(); }}>Create <ArrowRight size={18} /></button></div>}
          {isSuspended && <div className="banner" role="alert"><AlertCircle size={20} />Your account is suspended{acct?.suspension_note ? ` (${acct.suspension_note})` : ''}. You can still fund your wallet and clear defaults. Contact support to have it reviewed.</div>}
          {!isSuspended && activation === 'inactive' && !accountReady && <div className="card prompt"><div className="grow"><b>Activate your account</b><small>You can fund your wallet now. To activate, add {missingForActivation.join(', ')}, then open your first contribution.</small></div><button className="btn ok" onClick={() => setModal('gate')}>See steps <ArrowRight size={18} /></button></div>}
          {!isSuspended && activation === 'inactive' && accountReady && <div className="card prompt"><div className="grow"><b>Open your first contribution</b><small>This activates your account. You then pay your next {rules.activation_advance_weeks} weeks of {TERMS.thrift} together within {rules.activation_window_hours} hours.</small></div><button className="btn ok" onClick={openCreate}>Start <ArrowRight size={18} /></button></div>}
          {!isSuspended && activation === 'awaiting_advance' && <div className="card prompt"><div className="grow"><b>Finish activating your account</b><small>Pay {advanceWeeks} weeks of {TERMS.thrift} ({naira(advanceAmt)}) together{deadlineText ? ` before ${deadlineText}` : ''}. If you miss it, your activation is reversed and nothing is refunded.</small></div><button className="btn ok" disabled={busy} onClick={askAdvance}>Pay now <ArrowRight size={18} /></button></div>}
          <div className="stats"><div className="card"><span>Total contributed</span><b>{naira(saved)}</b></div><div className="card"><span>Next deduction</span><b>{next ? lagos(next, { weekday: 'long' }) : 'None'}</b><small>{next ? `${naira(dueTotal)} · 12:00 am` : 'No active slots'}</small></div></div>
          {(() => { const f = foodieMine.find(x => x.status === 'active') ?? foodieMine[0]; return <button className="card fd-home" onClick={() => go('foodie')}>
            <span className="fd-badge"><ShoppingBasket size={24} aria-hidden="true" /></span>
            <span className="grow"><b>Foodie</b><small>{f ? (f.status === 'active' ? `${f.package_name}: ${f.months_paid} of ${f.months} months paid${f.cycles_due > f.months_paid ? ` · ${f.cycles_due - f.months_paid} owing` : ''}` : `${f.package_name}: every month paid`) : 'Save monthly and get a foodstuff package'}</small></span>
            <ChevronRight size={20} aria-hidden="true" /></button>; })()}
          {attention.length > 0 && <section><h2>Needs your attention</h2>{defaulted.length > 1 && ClearAll()}{attention.map(s => SlotCard({ s }))}</section>}
          <section><div className="sec"><h2>Recent activity</h2><button className="link" onClick={() => go('activity')}>See all</button></div><div className="card">{ledger.length ? ledger.slice(0, 3).map(t => TxRow({ t })) : <p className="empty">No activity yet. Fund your wallet to get started.</p>}</div></section>
        </>}
        {view === 'savings' && <><button className="btn ok wide" onClick={openCreate}><Plus size={20} /> New contribution</button><StandingBanner chain={chain} onOpen={() => go('chain')} />{slots.length > 0 && <div className="legend" aria-label="Colour key"><span><i className="c-active" />Active</span><span><i className="c-matured" />Maturity</span><span><i className="c-cleared" />Cleared</span><span><i className="c-defaulted" />Default</span></div>}{ClearAll()}{MerchCard()}{slots.length ? slots.map(s => SlotCard({ s })) : <p className="empty">You have no contributions yet.</p>}{wds.length > 0 && <section><h2>Withdrawal requests</h2><div className="card">{wds.map(w => <div className="row" key={w.id}><div className="grow"><b>{naira(w.amount_kobo)}</b><small>{shortDate(w.created_at)}{w.review_note ? ` · ${w.review_note}` : ''}</small></div><span className={`status ${w.status}`}>{w.status}</span>{w.status === 'pending' && <button className="link" disabled={busy} onClick={() => askCancel(w)}>Cancel</button>}</div>)}</div></section>}</>}
        {view === 'wallet' && <><div className="balance"><span>Available balance</span><b>{naira(shownBal)}</b></div>
          <ShortfallBanner f={forecast} balance={balance} naira={naira} weekday={iso => lagos(iso, { weekday: 'long' })} onFund={() => document.getElementById('funding')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
                    <div className="card" id="funding"><div className="info"><b>Bank transfer funding</b></div>{FundingBox()}<div className="notice"><ShieldCheck size={24} /><div><p>Your wallet is credited only after Paystack confirms the payment. It is a contribution ledger, not a bank account, and it only receives money from your bank. Your payouts are paid straight to your bank account, never into this wallet. Every payment is logged with a reference you can see under Activity. If your bank debited you but your wallet was not credited, contact support with your transfer details and we will trace it.</p></div></div></div></>}
        {view === 'activity' && <ActivityList rows={ledger} Item={TxRow} kindLabel={k => KIND[k] ?? k} when={iso => lagos(iso, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })} limit={100} />}
        {view === 'notifications' && (notes.length ? <>{unread > 0 && <button className="link end" onClick={() => markRead()}>Mark all as read</button>}<div className="card">{notes.map(n => <button className={`note ${n.read_at ? '' : 'new'}`} key={n.id} onClick={() => openNote(n)}><div className="grow"><b>{n.title}</b><p>{n.body}</p></div><small>{ago(n.created_at)}</small></button>)}</div></> : <p className="empty">You’re all caught up.</p>)}
        {view === 'packages' && <>{pkgs.length ? pkgs.map(p => <div className="card pkg" key={p.id}><b>{p.name}</b>{p.description && <p>{p.description}</p>}{planRows(p, naira).map(([a, c]) => <div className="meta" key={a}><span>{a}</span><b>{c}</b></div>)}{p.incentive_details && <small>{p.incentive_details}</small>}<small>Default clearance: {p.default_clearance_multiplier}× {TERMS.thrift.toLowerCase()}</small>{p.maturity_terms && <small>{p.maturity_terms}</small>}</div>) : <p className="empty">No plans are available right now.</p>}<div className="card"><div className="info"><b>How it works</b></div>{buildSteps(rules).map(([a, c], i) => <div className="info" key={a}><b>{i + 1}. {a}</b><p>{c}</p></div>)}</div>{Info({ rows: [['When we deduct', `Your ${TERMS.thrift} is debited every Saturday at 12:00 am (Lagos time) from your wallet.`], ['What is taken automatically', `Only your ${TERMS.thrift}. Everything else (${TERMS.activation}, clearing a default, ${TERMS.clearance}) is paid by you, in the app.`], ['If your wallet is short', `We take each ${TERMS.thrift} in full, oldest contribution first, never in part. The first contribution your wallet cannot cover in full, and any newer ones, are marked as defaulted. You clear a default by paying double the missed ${TERMS.thrift}, one at a time or all at once.`], ['When your money arrives', PAYOUT_NOTICE], ['Activating your account', `Complete your profile, add a payout bank account and your next of kin, then open your first contribution. Pay the next ${rules.activation_advance_weeks} weeks of ${TERMS.thrift} together within ${rules.activation_window_hours} hours, or your activation is reversed with no refund.`], ['Suspension', `If you stay in default for ${rules.suspension_weeks} weeks in a row, your account is suspended.`], ['Incentives', 'Incentives are non-cash appreciation from Hifreety. Buy a Hifreety T-shirt or cap once in the app, and wear it when you collect in person.'], ['Ending your account', `If you end your account while you have active savings, processing takes ${rules.termination_min_days} to ${rules.termination_max_days} working days.`]] })}<button className="link" onClick={() => go('terms')}>Read the full Terms &amp; conditions</button></>}
        {view === 'profile' && <>
          <div className="card photo">
            <button className={`avatar big${avatarUrl ? ' viewable' : ''}`} aria-label={avatarUrl ? 'View your photo' : 'Add a photo'} disabled={busy} onClick={() => (avatarUrl ? viewMyPhoto() : photoInput.current?.click())}>{avatarUrl ? <img src={avatarUrl} alt="Your profile photo" onError={onAvatarError} /> : initials}</button>
            <div className="grow"><b>{profile?.full_name || 'Your profile'}</b><small>{profile?.avatar_path ? (avatarUrl ? 'Tap your photo to view it full size' : 'Loading your photo…') : 'Add a photo so people in your chain can recognise you'}</small>
              <div className="photo-actions"><button className="link" disabled={busy} onClick={() => photoInput.current?.click()}><Camera size={16} aria-hidden="true" /> {profile?.avatar_path ? 'Change' : 'Add photo'}</button>{profile?.avatar_path && <button className="link neg" disabled={busy} onClick={askRemovePhoto}>Remove</button>}</div></div>
            <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onPhoto} /></div>
          <div className="card"><div className="info"><b>Email</b><p>{email}</p></div><label htmlFor="pn">Full name</label><input id="pn" className="field" value={pName} maxLength={120} onChange={e => setPName(e.target.value)} /><label htmlFor="pp">Phone number</label><input id="pp" className="field" inputMode="tel" autoComplete="tel" value={pPhone} onChange={e => setPPhone(e.target.value)} /><button className="btn ok wide" disabled={busy} onClick={saveProfile}>Save profile</button></div>
          <div className="card"><div className="row"><div className="grow"><small>Account ID</small><b>{profile?.referral_code ?? '-'}</b></div></div>{profile?.created_at && <div className="row"><div className="grow"><small>Member since</small><b>{lagos(profile.created_at, { day: 'numeric', month: 'long', year: 'numeric' })}</b></div></div>}</div>
          <div className="card"><div className="info"><b>Address and personal details</b><p>Your address is needed to complete your profile. Gender and date of birth are optional.</p></div><label htmlFor="da">Address</label><input id="da" className="field" autoComplete="street-address" maxLength={300} placeholder="House number, street, area and city" value={dAddress} onChange={e => setDAddress(e.target.value)} /><label htmlFor="dg">Gender (optional)</label><select id="dg" className="field" value={dGender} onChange={e => setDGender(e.target.value)}><option value="">Not set</option><option value="male">Male</option><option value="female">Female</option><option value="other">Prefer not to say</option></select>
            <label>Date of birth (optional)</label><div className="dob"><select aria-label="Day" className="field" value={dDay} onChange={e => setDDay(e.target.value)}><option value="">Day</option>{Array.from({ length: 31 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}</select><select aria-label="Month" className="field" value={dMonth} onChange={e => setDMonth(e.target.value)}><option value="">Month</option>{['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select><select aria-label="Year" className="field" value={dYear} onChange={e => setDYear(e.target.value)}><option value="">Year</option>{Array.from({ length: 101 }, (_, i) => new Date().getFullYear() - i).map(n => <option key={n} value={n}>{n}</option>)}</select></div>
            <button className="btn ok wide" disabled={busy} onClick={saveDetails}>Save address and details</button></div>
          <div className="card"><div className="row"><div className="grow"><b>Bank Verification Number (BVN)</b>{kyc && <small>Ending {kyc.bvn_last4}</small>}</div>{kyc && <span className={`status ${kyc.status}`}>{kyc.status}</span>}</div>
            {kyc && kyc.status !== 'rejected' ? <p className="fine">{kyc.status === 'verified' ? 'Your BVN has been verified.' : 'Your BVN has been received and is awaiting review.'}</p> : <>
              {kyc?.status === 'rejected' && <p className="neg">{kyc.review_note || 'Your BVN could not be verified.'} Please enter it again.</p>}
              <label htmlFor="bv">Enter your 11-digit BVN</label><input id="bv" className="field" inputMode="numeric" autoComplete="off" maxLength={11} value={bvn} onChange={e => setBvn(e.target.value.replace(/\D/g, ''))} />
              <small className="fine">Your BVN will never be exposed. Dial *565*0# on your registered phone to see your BVN.</small>
              <button className="btn ok wide" disabled={busy || bvn.length !== 11} onClick={submitBvn}>Submit BVN</button></>}</div>
          <div className="card"><div className="info"><b>Transaction PIN</b><p>{pinSt?.has_pin ? 'Your 6-digit PIN confirms withdrawals and bank account changes, and unlocks the app.' : 'Create a 6-digit PIN. It confirms withdrawals and bank account changes, and unlocks the app.'}</p></div>{pinSt?.has_pin ? <><button className="btn ok wide" onClick={() => { openPinChange(); }}>Change PIN</button><button className="link" onClick={() => { openPinForgot(); }}>Forgot PIN? Reset with your password</button></> : <button className="btn ok wide" onClick={() => { openPinCreate(); }}>Create PIN</button>}</div>
          <div className="card"><div className="info"><b>Next of kin</b><p>The person who receives the money in your account if you die. Needed to activate your account.</p></div><label htmlFor="kn">Full name</label><input id="kn" className="field" value={kName} maxLength={120} onChange={e => setKName(e.target.value)} /><label htmlFor="kr">Relationship to you</label><input id="kr" className="field" value={kRel} maxLength={60} placeholder="For example Spouse, Mother, Brother" onChange={e => setKRel(e.target.value)} /><label htmlFor="kp">Phone number</label><input id="kp" className="field" inputMode="tel" autoComplete="off" value={kPhone} onChange={e => setKPhone(e.target.value)} /><label htmlFor="ka">Address</label><input id="ka" className="field" maxLength={200} value={kAddr} onChange={e => setKAddr(e.target.value)} /><small className="fine">Make sure they agree to you giving us their details.</small><button className="btn ok wide" disabled={busy} onClick={saveKin}>{kin ? 'Update next of kin' : 'Save next of kin'}</button></div>
          <button className="link-row" onClick={() => go('payouts')}><Landmark size={20} aria-hidden="true" /><span><b>Payout accounts</b><small>Where your withdrawals are paid</small></span><ChevronRight size={18} aria-hidden="true" /></button></>}
        {view === 'payouts' && <PayoutAccountsView accounts={payouts} banks={banks} busy={busy} onAdded={onAcctSaved} onDefault={makeDefault} onRemove={askRemoveAcct} say={say} onProfile={openProfile} beforeSave={ensurePin} />}
        {view === 'foodie' && profile && <FoodiePage supabase={supabase} userId={profile.id} joinPaused={!flags.foodie} balance={balance} profileComplete={profileComplete} missing={[!profile.full_name?.trim() && 'your full name', !profile.phone && 'your phone number', (!kyc || kyc.status === 'rejected') && 'your BVN'].filter(Boolean) as string[]} onFund={fundNow} onProfile={openProfile} say={say} onChanged={load} />}
        {view === 'chain' && <ChainView chain={chain} avatars={refAvatars} info={slotInfo} naira={naira} onPhoto={(url, name) => { setPhoto({ url, name }); setModal('photo'); }} onOpenSlot={openSlot} onNew={openCreate} say={say} onRetry={load} />}
        {view === 'slot' && (() => {
          const cur = slots.find(x => x.id === slotId);
          if (!cur) return <><button className="link back" onClick={() => go('savings')}>← My contributions</button><p className="empty">We couldn’t find that contribution.</p></>;
          const st = step(cur);
          return <SlotDetail supabase={supabase} slotId={cur.id} memberId={profile!.id} status={label(cur)} cta={st.text ? { text: st.text, tone: st.tone, run: st.run } : null} hint={st.hint} naira={naira} version={`${cur.weeks_paid}:${cur.status}:${wds.length}`} chainInv={invOf(cur.id)} onBack={() => go('savings')} />;
        })()}
        {view === 'terms' && <TermsDocument plans={pkgs} naira={naira} info={legal} rules={rules} />}
        {view === 'about' && <AboutDocument info={legal} />}
        {pinNode}{profile && <AppLock supabase={supabase} userId={profile.id} hasPin={!!pinSt?.has_pin} onSignOut={signOut} />}
        {view === 'shop' && <MerchShop items={merchItems} bought={merchBought} naira={naira} busy={busy} onBuy={askMerch} />}
        {view === 'support' && <>{Info({ rows: [['Contact support', [legal.supportPhone, legal.supportEmail, legal.address].filter(Boolean).join(' · ') || 'Contact details have not been added yet.'], ['Ending your account', `To end your account, contact support. If you have active savings, processing takes ${rules.termination_min_days} to ${rules.termination_max_days} working days.`], ['Common questions', 'Funding, defaults, maturity dates and withdrawals are explained under Plans & rules, and in full under Terms & conditions.']] })}<button className="link-row" onClick={() => go('packages')}><Package size={20} aria-hidden="true" /><span><b>Plans & rules</b><small>How plans, defaults and clearing work</small></span><ChevronRight size={18} aria-hidden="true" /></button><button className="link-row" onClick={() => go('terms')}><FileText size={20} aria-hidden="true" /><span><b>Terms & conditions</b><small>The full rules</small></span><ChevronRight size={18} aria-hidden="true" /></button></>}
        </div>
      </div>
    </main>
    <nav className="bottom">{TABS.map(([k, l, I]) => <button key={k} className={tabOn(k) ? 'on' : ''} aria-current={tabOn(k) ? 'page' : undefined} onClick={() => go(k)}><span className="pill"><I size={24} /></span><span>{l}</span></button>)}<button onClick={() => setDrawer(true)}><span className="pill"><Menu size={24} /></span><span>More</span></button></nav>
    {toast && <div className={`toast${toastErr ? ' err' : ''}`} role={toastErr ? 'alert' : 'status'}>{toastErr ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}{toast}</div>}
    {modal && <div className="backdrop" onClick={() => !busy && setModal('')}><div className="modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}><button className="x show" aria-label="Close" onClick={() => setModal('')}><X size={24} /></button>
      {modal === 'fund' && <><h2>Fund your wallet</h2><p>Transfer any amount from your bank app. Your wallet updates after payment is verified.</p>{FundingBox()}</>}
      {modal === 'create' && <><h2>{activation === 'inactive' ? 'Activate your account' : 'New contribution'}</h2><p>{activation === 'inactive' ? `Opening your first contribution activates your account. Then pay the next ${rules.activation_advance_weeks} weeks of ${TERMS.thrift} together within ${rules.activation_window_hours} hours, or the activation is reversed with no refund. ` : ''}{masterPkgId ? 'Your next contributions use the same plan as your first one, so they carry the same amount. Its terms are locked once you start.' : 'Choose a plan. Its terms are locked once you start.'}</p>{shownPkgs.length ? shownPkgs.map(p => <button key={p.id} className={`choice ${pick === p.id ? 'on' : ''}`} onClick={() => setPick(p.id)}><b>{p.name}</b><span>{naira(p.weekly_amount_kobo)} × {p.duration_weeks} weeks</span><span>{TERMS.total} {naira(p.fixed_maturity_amount_kobo)}</span></button>) : <p className="empty">{masterPkgId ? 'Your plan is not open for new contributions right now.' : 'No plans are available right now.'}</p>}
        {chosen && <>{planRows(chosen, naira).map(([a, c]) => <div className="meta" key={a}><span>{a}</span><b>{c}</b></div>)}{chosen.maturity_terms && <small className="fine">{chosen.maturity_terms}</small>}<label htmlFor="sn">Contribution name (optional)</label><input id="sn" className="field" maxLength={60} value={slotName} placeholder={chosen.name} onChange={e => setSlotName(e.target.value)} /><small className="fine">Paid from your wallet now: {TERMS.activation} {naira(chosen.registration_fee_kobo)} + first {TERMS.thrift} {naira(chosen.weekly_amount_kobo)} = <b>{naira(chosen.registration_fee_kobo + chosen.weekly_amount_kobo)}</b>. Wallet: {naira(balance)}.</small><small className="fine">By tapping Start contributing you accept these plan terms and our <button type="button" className="link inline" onClick={() => { setModal(''); go('terms'); }}>Terms &amp; conditions</button>.</small><button className="btn ok wide" disabled={busy} onClick={createSlot}>Start contributing <ArrowRight size={18} /></button></>}</>}
      {modal === 'confirm' && confirm && <><h2>{confirm.title}</h2><p>{confirm.body}</p>{confirm.amount != null && confirm.amount > 0 && <ConfirmSummary amount={confirm.amount} balance={balance} next={confirm.next} naira={naira} />}{(confirm.amount == null || confirm.amount === 0) && confirm.next && <p className="next"><b>What happens next</b><br />{confirm.next}</p>}{confirm.notice && <div className="notice"><Clock size={24} /><div><p>{confirm.notice}</p></div></div>}<button className={`btn wide ${confirm.tone === 'danger' ? 'warn' : 'ok'}`} disabled={busy} onClick={async () => { const ok = await confirm.run(); if (ok !== false) setModal(''); }}>{confirm.label} <ArrowRight size={18} /></button><button className="btn ghost wide" disabled={busy} onClick={() => setModal('')}>Cancel</button></>}
      {modal === 'withdraw' && wdSlot && <><h2>Request withdrawal</h2><p>{naira(wdSlot.payout_kobo ?? wdSlot.fixed_maturity_amount_kobo)} from {wdSlot.name} will be paid straight to your bank account. It does not go into your wallet.</p><div className="notice"><Clock size={24} /><div><p>{PAYOUT_NOTICE}</p></div></div>
        <label>Pay into</label><PayoutPicker accounts={payouts} selected={wdAcct} onSelect={setWdAcct} banks={banks} onAdded={onAcctSaved} say={say} beforeSave={ensurePin} /><button type="button" className="link inline" onClick={() => { setModal(''); go('payouts'); }}>Manage payout accounts</button>
        <button className="btn ok wide" disabled={busy || !wdAcct} onClick={submitWithdraw}>Submit request <ArrowRight size={18} /></button></>}
      {modal === 'photo' && photo && <><h2>{photo.name}</h2><img className="photo-full" src={photo.url} alt={`Profile photo of ${photo.name}`} /></>}
      {modal === 'gate' && <><h2>Activate your account</h2><p>You can fund your wallet any time. Before your first contribution, finish these. Then you open your first contribution and pay your next {rules.activation_advance_weeks} weeks of {TERMS.thrift} together within {rules.activation_window_hours} hours.</p>
        <div className="gate-list">{([['Full name', !!profile?.full_name?.trim()], ['Phone number', !!profile?.phone], ['Address', (details?.address?.trim().length ?? 0) >= 5], ['BVN', !!kyc && kyc.status !== 'rejected'], ['Payout bank account', hasBank], ['Next of kin', !!kin]] as [string, boolean][]).map(([l, ok]) => <div className="gate-row" key={l}>{ok ? <CheckCircle2 size={20} className="pos" /> : <AlertCircle size={20} className="neg" />}<span>{l}</span></div>)}</div>
        <button className="btn ok wide" onClick={() => { setModal(''); if (profileComplete && !hasBank && !!kin) go('payouts'); else openProfile(); }}>{profileComplete && !hasBank && !!kin ? 'Add payout bank account' : 'Continue'} <ArrowRight size={18} /></button></>}
    </div></div>}
  </div>;
}
