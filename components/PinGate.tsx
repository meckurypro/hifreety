// components/PinGate.tsx
// The transaction PIN: create it, change it, reset it (password or Google), and ask for it before money actions.
// usePinGate() returns ensurePin() (resolves true only after a correct PIN) and the dialog to render once.
'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ArrowLeft } from 'lucide-react';
import { useBackLayer } from '@/lib/backStack';
import GoogleButton from './GoogleButton';
import { startGoogle } from '@/lib/google';
import PinInput from './PinInput';
import { isWeakPin, saveVerifier } from '@/lib/security';

type Mode = 'enter' | 'create' | 'change' | 'forgot' | 'google';
type Step = 'cur' | 'pw' | 'new' | 'confirm';
const STEPS: Record<Mode, Step[]> = { enter: ['cur'], create: ['new', 'confirm'], change: ['cur', 'new', 'confirm'], forgot: ['pw', 'new', 'confirm'], google: ['new', 'confirm'] }; // google: just came back from confirming with Google
const TITLE: Record<Mode, string> = { enter: 'Enter your PIN', create: 'Create your PIN', change: 'Change your PIN', forgot: 'Reset your PIN', google: 'Reset your PIN' };
const WHAT: Record<Step, string> = { cur: 'Enter your current PIN', pw: 'Enter your account password', new: 'Choose a new 4-digit PIN', confirm: 'Enter the new PIN again' };

function explain(v: { reason?: string; remaining?: number; locked_until?: string }) {
  if (v.reason === 'locked') return `Too many wrong tries. Try again after ${v.locked_until ? new Date(v.locked_until).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit' }) : 'a while'}.`;
  if (v.reason === 'no_pin') return 'Create your PIN first.';
  const n = v.remaining ?? 0; return `That PIN is not correct.${n ? ` ${n} ${n === 1 ? 'try' : 'tries'} left.` : ''}`;
}

function Dialog({ supabase, userId, mode, onDone, onClose }: { supabase: SupabaseClient; userId?: string; mode: Mode; onDone: () => void; onClose: () => void }) {
  const steps = STEPS[mode];
  const [i, setI] = useState(0); const [v, setV] = useState({ cur: '', pw: '', new: '', confirm: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  // How this member can prove it is them when the PIN is forgotten.
  const [ways, setWays] = useState<{ google: boolean; password: boolean; email?: string } | null>(null);
  useEffect(() => { if (mode !== 'forgot') return; supabase.auth.getSession().then(({ data }) => {
    const u = data.session?.user; const p = (u?.app_metadata?.providers ?? []) as string[];
    setWays({ google: p.includes('google'), password: p.includes('email') || !p.includes('google'), email: u?.email });
  }); }, [mode, supabase]);
  async function withGoogle() {
    setBusy(true); setErr('');
    try { const { error } = await startGoogle(supabase, { next: 'pin', email: ways?.email }); if (error) { setErr('We could not open Google. Please try again.'); setBusy(false); } }
    catch { setErr('Network problem. Please try again.'); setBusy(false); }
  }
  const step = steps[i];
  const set = (k: Step, val: string) => setV(p => ({ ...p, [k]: val }));
  const restart = (msg: string, to = 0) => { setV({ cur: '', pw: '', new: '', confirm: '' }); setI(to); setErr(msg); };

  async function submit(vals: typeof v) {
    setBusy(true); setErr('');
    try {
      if (mode === 'enter') {
        const { data, error } = await supabase.rpc('verify_pin', { p_pin: vals.cur, p_grant: true });
        if (error) return restart('We could not check your PIN. Please try again.');
        if (!data?.ok) return restart(explain(data ?? {}));
        if (userId) saveVerifier(userId, vals.cur);
      } else if (mode === 'forgot' || mode === 'google') {
        const r = await fetch('/api/pin/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(mode === 'google' ? { google: true, pin: vals.new } : { password: vals.pw, pin: vals.new }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return restart(j.error || 'We could not reset your PIN. Please try again.');
        if (userId) saveVerifier(userId, vals.new);
      } else {
        const { data, error } = await supabase.rpc('set_pin', mode === 'change' ? { p_new: vals.new, p_current: vals.cur } : { p_new: vals.new });
        if (error) return restart(error.message || 'We could not save your PIN.');
        if (!data?.ok) return restart(explain(data ?? {}));
        if (userId) saveVerifier(userId, vals.new);
      }
      onDone();
    } catch { restart('Network problem. Please try again.'); } finally { setBusy(false); }
  }

  function next(val: string) {
    set(step, val); setErr('');
    if (step === 'new' && isWeakPin(val)) { setV(p => ({ ...p, new: '' })); return setErr('Choose 4 digits that are not all the same or in a simple run like 1234.'); }
    if (step === 'confirm' && val !== v.new) return restart('The two PINs do not match. Please start again.', steps.indexOf('new'));
    if (i < steps.length - 1) return setI(i + 1);
    submit({ ...v, [step]: val });
  }

  return <div className="pin-modal" role="dialog" aria-modal="true" aria-label={TITLE[mode]}>
    <div className="pin-card">
      <button className="pin-x" aria-label="Go back" disabled={busy} onClick={onClose}><ArrowLeft size={22} /></button>
      <b className="pin-title">{mode === 'enter' ? 'Authorise' : 'Your PIN'}</b>
      <h2>{TITLE[mode]}</h2>
      <p className="fine">{mode === 'enter' ? 'To continue, enter your 4-digit PIN' : mode === 'create' && step === 'new' ? 'Choose 4 digits. You will use them to confirm withdrawals and bank account changes, and to unlock the app.' : step === 'pw' ? 'First, confirm it is you.' : WHAT[step]}</p>
      {step === 'pw'
        ? <div className="pin-form">{ways?.google && <GoogleButton label="Confirm with Google" onClick={withGoogle} disabled={busy} />}
            {ways?.google && ways.password && <div className="auth-or"><span>or</span></div>}
            {ways?.password && <form onSubmit={e => { e.preventDefault(); if (v.pw) { setI(i + 1); setErr(''); } }}><label htmlFor="pin-pw">Your account password</label><input id="pin-pw" className="field" type="password" autoComplete="current-password" autoFocus={!ways.google} value={v.pw} onChange={e => set('pw', e.target.value)} /><button className="btn ok wide" type="submit" disabled={!v.pw || busy}>Continue</button></form>}</div>
        : <PinInput key={`${mode}-${step}-${i}`} value={v[step]} onChange={val => { setErr(''); set(step, val); }} onComplete={next} disabled={busy} label={WHAT[step]} />}
      <p className="pin-err" role="alert">{err}</p>
    </div>
  </div>;
}

export function usePinGate(supabase: SupabaseClient, userId: string | undefined, onChanged: () => void) {
  const [mode, setMode] = useState<Mode | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const close = useCallback((ok: boolean) => { setMode(null); resolver.current?.(ok); resolver.current = null; }, []);
  const open = useCallback((m: Mode) => new Promise<boolean>(res => { resolver.current?.(false); resolver.current = res; setMode(m); }), []);
  const ensurePin = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_pin_status');
    if (error) return false;
    return open(data?.has_pin ? 'enter' : 'create');
  }, [supabase, open]);
  useBackLayer(!!mode, () => close(false));
  const node = mode ? <Dialog supabase={supabase} userId={userId} mode={mode} onDone={() => { onChanged(); close(true); }} onClose={() => close(false)} /> : null;
  return { ensurePin, openCreate: () => open('create'), openChange: () => open('change'), openForgot: () => open('forgot'), openGoogleReset: () => open('google'), node };
}
