'use client';
// Admin -> Announcements. One audience picker feeds two channels: in-app notifications and email.
// All sending is done by the database (notifications) or the server (email). The browser never sees the SMTP password.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AlertCircle, Bell, CheckCircle2, Mail, Search, Send, Settings, X, History as HistoryIcon, Users } from 'lucide-react';

type Person = { id: string; full_name: string; phone: string | null; email: string | null; role: string };
type Counts = Record<string, number>;
type Est = { total: number; with_email: number };
type Row = { id: string; kind: 'notification' | 'email'; title: string; body: string; recipient_count: number; sent_count: number; failed_count: number; status: 'sending' | 'done'; created_at: string };
type Cfg = { configured: boolean; enabled: boolean; host: string; port: number; secure: boolean; username: string; has_password: boolean; from_name: string; from_email: string; reply_to: string };
type Sub = 'notify' | 'email' | 'history' | 'setup';

const SEGMENTS: [string, string][] = [
  ['active_investment', 'Has an active contribution'], ['no_investment', 'No contribution yet'], ['in_default', 'In default'],
  ['due', 'Contribution at maturity (to clear)'], ['cleared', 'Cleared, ready to withdraw'], ['wallet_funded', 'Wallet has money'],
  ['wallet_empty', 'Wallet is empty'], ['profile_incomplete', 'Profile incomplete'], ['bvn_pending', 'BVN awaiting review'],
  ['new_7d', 'Joined in the last 7 days'], ['wallet_inactive_60d', 'Wallet inactive 60+ days'],
];
const SCREENS: [string, string][] = [['', 'Just show the message'], ['home', 'Open Home'], ['savings', 'Open My contributions'], ['wallet', 'Open Wallet'], ['activity', 'Open Activity'], ['packages', 'Open Plans & rules'], ['chain', 'Open Chain & referrals'], ['terms', 'Open Terms & conditions']];
const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const EMPTY_CFG: Cfg = { configured: false, enabled: false, host: '', port: 587, secure: false, username: '', has_password: false, from_name: 'Hifreety', from_email: '', reply_to: '' };

export default function Announcer({ supabase, isSuper, say, adminEmail }: { supabase: SupabaseClient; isSuper: boolean; say: (m: string) => void; adminEmail: string }) {
  const [sub, setSub] = useState<Sub>('notify');
  const [counts, setCounts] = useState<Counts>({});
  const [all, setAll] = useState(false); const [segs, setSegs] = useState<string[]>([]); const [picked, setPicked] = useState<Person[]>([]);
  const [q, setQ] = useState(''); const [found, setFound] = useState<Person[]>([]); const [searching, setSearching] = useState(false);
  const [est, setEst] = useState<Est | null>(null);
  const [title, setTitle] = useState(''); const [msg, setMsg] = useState(''); const [view, setView] = useState('');
  const [subject, setSubject] = useState(''); const [ebody, setEbody] = useState('');
  const [confirm, setConfirm] = useState(false); const [busy, setBusy] = useState(false); const [progress, setProgress] = useState('');
  const [err, setErr] = useState('');
  const [hist, setHist] = useState<Row[]>([]); const [fails, setFails] = useState<{ id: string; rows: { email: string; error: string }[] } | null>(null);
  const [cfg, setCfg] = useState<Cfg>(EMPTY_CFG); const [pw, setPw] = useState(''); const [testTo, setTestTo] = useState(adminEmail);

  const audience = useMemo(() => ({ all, segments: segs, member_ids: picked.map(p => p.id) }), [all, segs, picked]);
  const hasAudience = all || segs.length > 0 || picked.length > 0;
  const channel: 'notify' | 'email' = sub === 'email' ? 'email' : 'notify';

  const loadCounts = useCallback(async () => { const r = await supabase.rpc('admin_segment_counts'); if (!r.error) setCounts((r.data ?? {}) as Counts); }, [supabase]);
  const loadHist = useCallback(async () => { const r = await supabase.from('announcements').select('id,kind,title,body,recipient_count,sent_count,failed_count,status,created_at').order('created_at', { ascending: false }).limit(30); if (!r.error) setHist((r.data ?? []) as Row[]); }, [supabase]);
  const loadCfg = useCallback(async () => { const r = await supabase.rpc('admin_get_email_settings'); if (!r.error && r.data) setCfg(r.data as Cfg); }, [supabase]);
  useEffect(() => { loadCounts(); loadHist(); loadCfg(); }, [loadCounts, loadHist, loadCfg]);

  // Live estimate of who will receive it.
  useEffect(() => {
    if (!hasAudience) { setEst(null); return; }
    let live = true; const t = setTimeout(async () => {
      const r = await supabase.rpc('admin_audience_count', { p_audience: audience });
      if (live) setEst(r.error ? null : (r.data as Est));
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [supabase, audience, hasAudience]);

  // Member search (debounced).
  useEffect(() => {
    const term = q.trim(); if (term.length < 2) { setFound([]); return; }
    let live = true; setSearching(true);
    const t = setTimeout(async () => {
      const r = await supabase.rpc('admin_search_members', { p_q: term, p_limit: 8 });
      if (live) { setFound(r.error ? [] : (r.data as Person[])); setSearching(false); }
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [supabase, q]);

  const toggleSeg = (s: string) => setSegs(a => a.includes(s) ? a.filter(x => x !== s) : [...a, s]);
  const pick = (p: Person) => { setPicked(a => a.some(x => x.id === p.id) ? a : [...a, p]); setQ(''); setFound([]); };
  const reach = channel === 'email' ? est?.with_email ?? 0 : est?.total ?? 0;
  const skipped = channel === 'email' && est ? est.total - est.with_email : 0;

  const notifyError = (m: string) => { setErr(m); say(m); };
  async function sendNotification() {
    setErr(''); if (busy) return; setBusy(true);
    try {
      const r = await supabase.rpc('admin_send_announcement', { p_title: title, p_body: msg, p_audience: audience, p_view: view || null });
      if (r.error) { notifyError(r.error.message); return; }
      const n = (r.data as { recipients: number }).recipients;
      say(`Notification sent to ${n} ${n === 1 ? 'member' : 'members'}.`);
      setTitle(''); setMsg(''); setView(''); setConfirm(false); loadHist(); loadCounts();
    } catch { notifyError('Network problem. Please try again.'); } finally { setBusy(false); }
  }

  // Sends batches until the campaign is finished. Safe to call again for a campaign that stopped midway.
  async function drive(id: string, total: number) {
    let guard = 0;
    for (;;) {
      if (++guard > 2000) break;
      const res = await fetch('/api/admin/email/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ announcement_id: id }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Sending stopped. You can resume it from History.');
      setProgress(`Sent ${j.sent} of ${total}${j.failed ? ` · ${j.failed} failed` : ''}`);
      if (!j.remaining) return j as { sent: number; failed: number };
    }
  }
  async function sendEmail() {
    setErr(''); if (busy) return; setBusy(true); setProgress('Preparing…');
    try {
      const c = await supabase.rpc('admin_create_email_campaign', { p_subject: subject, p_body: ebody, p_audience: audience });
      if (c.error) { notifyError(c.error.message); return; }
      const { id, recipients } = c.data as { id: string; recipients: number };
      setConfirm(false); loadHist();
      try {
        const done = await drive(id, recipients);
        say(done && done.failed ? `Email finished: ${done.sent} sent, ${done.failed} failed. See History.` : `Email sent to ${recipients} ${recipients === 1 ? 'member' : 'members'}.`);
        setSubject(''); setEbody('');
      } catch (e) { notifyError(e instanceof Error ? e.message : 'Sending stopped.'); }
      loadHist();
    } catch { notifyError('Network problem. Please try again.'); } finally { setBusy(false); setProgress(''); }
  }
  async function resume(r: Row) {
    if (busy) return; setBusy(true); setProgress('Resuming…');
    try { await drive(r.id, r.recipient_count); say('Finished sending.'); } catch (e) { say(e instanceof Error ? e.message : 'Sending stopped.'); }
    finally { setBusy(false); setProgress(''); loadHist(); }
  }
  async function retry(r: Row) {
    const n = await supabase.rpc('admin_retry_failed_emails', { p_id: r.id });
    if (n.error) { say(n.error.message); return; }
    setFails(null); await resume({ ...r, status: 'sending' });
  }
  async function showFails(r: Row) {
    const x = await supabase.rpc('admin_email_failures', { p_id: r.id });
    if (x.error) { say(x.error.message); return; }
    setFails({ id: r.id, rows: (x.data ?? []) as { email: string; error: string }[] });
  }

  async function saveCfg() {
    if (busy) return; setBusy(true); setErr('');
    try {
      const r = await supabase.rpc('admin_set_email_settings', { p_enabled: cfg.enabled, p_host: cfg.host, p_port: cfg.port, p_secure: cfg.secure, p_username: cfg.username, p_password: pw || null, p_from_name: cfg.from_name, p_from_email: cfg.from_email, p_reply_to: cfg.reply_to });
      if (r.error) { notifyError(r.error.message); return; }
      setPw(''); say('Email settings saved.'); loadCfg();
    } catch { notifyError('Network problem. Please try again.'); } finally { setBusy(false); }
  }
  async function sendTest() {
    if (busy) return; setBusy(true); setErr('');
    try {
      const res = await fetch('/api/admin/email/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: testTo }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) notifyError(j.error || 'The test email could not be sent.'); else say(`Test email sent to ${j.to}. Check that inbox.`);
    } catch { notifyError('Network problem. Please try again.'); } finally { setBusy(false); }
  }

  const Audience = () => <div className="card">
    <div className="info"><b><Users size={16} aria-hidden="true" /> Who should get it?</b><p>Pick everyone, pick groups, or search for people by name, phone or email. You can combine all three.</p></div>
    <div className="aud-chips" role="group" aria-label="Audience groups">
      <button className={all ? 'on' : ''} aria-pressed={all} onClick={() => setAll(a => !a)}>Everyone{counts.all != null && <i>{counts.all}</i>}</button>
      {SEGMENTS.map(([k, l]) => <button key={k} className={segs.includes(k) ? 'on' : ''} aria-pressed={segs.includes(k)} onClick={() => toggleSeg(k)}>{l}{counts[k] != null && <i>{counts[k]}</i>}</button>)}
    </div>
    <label htmlFor="ms" className="aud-label">Add people by name</label>
    <div className="aud-search"><Search size={18} aria-hidden="true" /><input id="ms" className="field" placeholder="Search name, phone or email" value={q} onChange={e => setQ(e.target.value)} autoComplete="off" /></div>
    {searching && <small className="fine">Searching…</small>}
    {found.length > 0 && <div className="aud-found">{found.map(p => <button key={p.id} onClick={() => pick(p)} disabled={picked.some(x => x.id === p.id)}><b>{p.full_name || 'Unnamed'}</b><small>{[p.phone, p.email].filter(Boolean).join(' · ')}{p.role !== 'member' ? ` · ${p.role}` : ''}</small></button>)}</div>}
    {q.trim().length >= 2 && !searching && !found.length && <small className="fine">No one found.</small>}
    {picked.length > 0 && <div className="aud-picked">{picked.map(p => <span key={p.id}>{p.full_name || p.email || 'Unnamed'}<button aria-label={`Remove ${p.full_name || 'person'}`} onClick={() => setPicked(a => a.filter(x => x.id !== p.id))}><X size={14} /></button></span>)}<button className="link" onClick={() => setPicked([])}>Clear</button></div>}
    <div className={`aud-est${hasAudience ? '' : ' none'}`}>{!hasAudience ? 'Nobody selected yet.' : est ? <><b>{channel === 'email' ? est.with_email : est.total}</b> {(channel === 'email' ? est.with_email : est.total) === 1 ? 'member' : 'members'} will receive this{skipped > 0 ? ` (${skipped} skipped: no confirmed email)` : ''}.</> : 'Counting…'}</div>
  </div>;

  const Confirm = ({ onSend, label }: { onSend: () => void; label: string }) => <div className="card aud-confirm" role="alertdialog" aria-label="Confirm sending">
    <b>Send to {reach} {reach === 1 ? 'member' : 'members'}?</b><p>This cannot be undone. {channel === 'email' ? 'Emails go out immediately from your mail server.' : 'Members see it in their notifications straight away.'}</p>
    <div className="ad-actions"><button className="btn ghost" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button><button className="btn ok" disabled={busy} onClick={onSend}>{busy ? (progress || 'Sending…') : label} <Send size={18} /></button></div>
  </div>;

  const ready = hasAudience && reach > 0;
  const emailOff = !cfg.configured || !cfg.enabled;

  return <>
    <div className="chips" role="tablist" aria-label="Announcement type">
      {([['notify', 'Notification', Bell], ['email', 'Email', Mail], ['history', 'History', HistoryIcon], ['setup', 'Email settings', Settings]] as const).map(([k, l, I]) =>
        <button key={k} role="tab" aria-selected={sub === k} className={sub === k ? 'on' : ''} onClick={() => { setSub(k); setConfirm(false); setErr(''); }}><I size={16} aria-hidden="true" style={{ verticalAlign: -3, marginRight: 6 }} />{l}</button>)}
    </div>
    {err && <div className="banner" role="alert"><AlertCircle size={20} />{err}</div>}

    {sub === 'notify' && <>
      {Audience()}
      <div className="card">
        <div className="info"><b>Message</b><p>Appears in each member’s notifications and rings the bell if they are online.</p></div>
        <label htmlFor="nt">Title</label><input id="nt" className="field" maxLength={160} value={title} onChange={e => setTitle(e.target.value)} placeholder="For example: New plan available" />
        <label htmlFor="nm">Message <small>{msg.length}/600</small></label><textarea id="nm" className="field ad-area" maxLength={600} value={msg} onChange={e => setMsg(e.target.value)} />
        <label htmlFor="nv">When they tap it</label><select id="nv" className="field" value={view} onChange={e => setView(e.target.value)}>{SCREENS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {title.trim() && msg.trim() && <div className="aud-preview"><small>Preview</small><div className="note new"><div className="grow"><b>{title}</b><p>{msg}</p></div><small>Just now</small></div></div>}
        {!confirm && <button className="btn ok wide" disabled={!ready || !title.trim() || !msg.trim() || busy} onClick={() => setConfirm(true)}>Review and send <Send size={18} /></button>}
      </div>
      {confirm && Confirm({ onSend: sendNotification, label: 'Send notification' })}
    </>}

    {sub === 'email' && <>
      {emailOff && <div className="notice"><AlertCircle size={24} /><div><b>Email is not set up yet</b><p>{isSuper ? 'Open “Email settings”, enter your SMTP details, send a test and turn email on.' : 'A super admin needs to enter the SMTP details under “Email settings” first.'}</p></div></div>}
      {Audience()}
      <div className="card">
        <div className="info"><b>Email</b><p>Plain text. Write <code>{'{{name}}'}</code> to insert each member’s first name. Links starting with https:// become clickable. Sent from {cfg.from_email ? `${cfg.from_name} <${cfg.from_email}>` : 'your configured address'}.</p></div>
        <label htmlFor="es">Subject</label><input id="es" className="field" maxLength={200} value={subject} onChange={e => setSubject(e.target.value)} />
        <label htmlFor="eb">Message</label><textarea id="eb" className="field ad-area tall" maxLength={20000} value={ebody} onChange={e => setEbody(e.target.value)} placeholder={'Hello {{name}},\n\n…'} />
        {!confirm && <button className="btn ok wide" disabled={emailOff || !ready || !subject.trim() || !ebody.trim() || busy} onClick={() => setConfirm(true)}>Review and send <Send size={18} /></button>}
      </div>
      {confirm && Confirm({ onSend: sendEmail, label: 'Send email' })}
    </>}

    {sub === 'history' && (hist.length ? hist.map(r => <div className="card pkg" key={r.id}>
      <div className="row"><div className="ico">{r.kind === 'email' ? <Mail size={20} /> : <Bell size={20} />}</div><div className="grow"><b>{r.title}</b><small>{r.kind === 'email' ? 'Email' : 'Notification'} · {when(r.created_at)}</small></div><span className={`status ${r.status === 'done' ? (r.failed_count ? 'pending' : 'paid') : 'processing'}`}>{r.status === 'done' ? (r.failed_count ? 'Some failed' : 'Sent') : 'Sending'}</span></div>
      <p>{r.body.length > 160 ? `${r.body.slice(0, 160)}…` : r.body}</p>
      <div className="meta"><span>Reached</span><b>{r.sent_count} of {r.recipient_count}{r.failed_count ? ` · ${r.failed_count} failed` : ''}</b></div>
      {r.kind === 'email' && (r.failed_count > 0 || r.status === 'sending') && <div className="ad-actions">
        {r.status === 'sending' && <button className="btn ok" disabled={busy} onClick={() => resume(r)}>{busy ? progress || 'Sending…' : 'Resume sending'}</button>}
        {r.failed_count > 0 && <button className="btn ghost" disabled={busy} onClick={() => showFails(r)}>See failures</button>}
        {r.failed_count > 0 && <button className="btn ghost" disabled={busy} onClick={() => retry(r)}>Retry failed</button>}
      </div>}
      {fails?.id === r.id && <div className="kvs">{fails.rows.length ? fails.rows.map((f, i) => <div className="kv" key={i}><span>{f.email}</span><b>{f.error}</b></div>) : <small>No failures recorded.</small>}</div>}
    </div>) : <p className="empty">Nothing sent yet.</p>)}

    {sub === 'setup' && <>
      {!isSuper && <div className="notice"><AlertCircle size={24} /><div><b>View only</b><p>Only a super admin can change the email settings. You can still send emails once they are turned on.</p></div></div>}
      <div className="card">
        <div className="info"><b>Mail server (SMTP)</b><p>Your email provider gives you these details. The password is stored encrypted and is never shown again.</p></div>
        <label htmlFor="sh">SMTP server</label><input id="sh" className="field" disabled={!isSuper} value={cfg.host} onChange={e => setCfg({ ...cfg, host: e.target.value })} placeholder="smtp.yourprovider.com" autoComplete="off" />
        <label htmlFor="sp">Port</label><input id="sp" className="field" inputMode="numeric" disabled={!isSuper} value={cfg.port} onChange={e => setCfg({ ...cfg, port: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
        <label className="agree"><input type="checkbox" disabled={!isSuper} checked={cfg.secure} onChange={e => setCfg({ ...cfg, secure: e.target.checked })} /><span>Use secure connection from the start (tick for port 465, leave unticked for 587)</span></label>
        <label htmlFor="su">Username</label><input id="su" className="field" disabled={!isSuper} value={cfg.username} onChange={e => setCfg({ ...cfg, username: e.target.value })} autoComplete="off" />
        <label htmlFor="spw">Password</label><input id="spw" className="field" type="password" disabled={!isSuper} value={pw} onChange={e => setPw(e.target.value)} placeholder={cfg.has_password ? 'Saved. Leave blank to keep it' : 'Enter the SMTP password'} autoComplete="new-password" />
        <label htmlFor="sfn">From name</label><input id="sfn" className="field" disabled={!isSuper} value={cfg.from_name} onChange={e => setCfg({ ...cfg, from_name: e.target.value })} />
        <label htmlFor="sfe">From email address</label><input id="sfe" className="field" type="email" disabled={!isSuper} value={cfg.from_email} onChange={e => setCfg({ ...cfg, from_email: e.target.value })} placeholder="hello@hifreety.com" />
        <label htmlFor="srt">Reply-to address (optional)</label><input id="srt" className="field" type="email" disabled={!isSuper} value={cfg.reply_to} onChange={e => setCfg({ ...cfg, reply_to: e.target.value })} />
        <label className="agree"><input type="checkbox" disabled={!isSuper} checked={cfg.enabled} onChange={e => setCfg({ ...cfg, enabled: e.target.checked })} /><span>Email is turned on</span></label>
        <small className="fine">Use an address on your own domain with SPF and DKIM set up at your email provider, or messages may land in spam.</small>
        {isSuper && <button className="btn ok wide" disabled={busy} onClick={saveCfg}>Save email settings</button>}
      </div>
      <div className="card">
        <div className="info"><b>Send a test</b><p>Save first, then send yourself a test email to prove it works.</p></div>
        <label htmlFor="tt">Send test to</label><input id="tt" className="field" type="email" value={testTo} onChange={e => setTestTo(e.target.value)} />
        <button className="btn ghost wide" disabled={busy || !cfg.configured} onClick={sendTest}>Send test email <Mail size={18} /></button>
      </div>
    </>}
    <small className="fine" aria-live="polite">{progress}</small>
    {sub !== 'setup' && sub !== 'history' && ready && !confirm && <small className="fine"><CheckCircle2 size={14} aria-hidden="true" style={{ verticalAlign: -2 }} /> Ready to send.</small>}
  </>;
}
