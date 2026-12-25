// components/AppLock.tsx
// Locks the app after time away (other app, locked screen) or with no activity, and unlocks with the PIN.
// Not a full sign-in: the session stays, so a weak connection never costs anyone their login. The PIN is checked on
// the server; with no connection it is checked against a device-side copy. Five wrong PINs, or 30 days since the
// last full sign-in, sends the member to the full sign-in.
'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Lock } from 'lucide-react';
import { useBackLayer } from '@/lib/backStack';
import PinInput from './PinInput';
import { BACKGROUND_LOCK_MS, IDLE_LOCK_MS, FULL_LOGIN_MAX_MS, OFFLINE_TRIES, markSeen, lastSeen, lastFullLogin, markFullLogin, consumeFreshLogin, isFlaggedLocked, setFlaggedLocked, offlineTries, setOfflineTries, hasVerifier, checkVerifier, saveVerifier } from '@/lib/security';

export default function AppLock({ supabase, userId, hasPin, onSignOut }: { supabase: SupabaseClient; userId: string; hasPin: boolean; onSignOut: () => void }) {
  const [locked, setLocked] = useState(false); const [pin, setPin] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const lockedRef = useRef(false);
  const signOutRef = useRef(onSignOut); signOutRef.current = onSignOut; // the parent re-creates it every render; the timers must not restart each time
  const lock = useCallback(() => { if (lockedRef.current) return; lockedRef.current = true; setFlaggedLocked(userId, true); setPin(''); setErr(''); setLocked(true); }, [userId]);
  const unlock = useCallback(() => { lockedRef.current = false; setFlaggedLocked(userId, false); setOfflineTries(userId, 0); markSeen(); setPin(''); setErr(''); setLocked(false); }, [userId]);

  useEffect(() => {
    if (!hasPin) { lockedRef.current = false; setLocked(false); setFlaggedLocked(userId, false); return; }
    if (consumeFreshLogin()) setFlaggedLocked(userId, false); // just came back from Google: already proved who they are
    if (!lastFullLogin()) markFullLogin();
    if (Date.now() - lastFullLogin() > FULL_LOGIN_MAX_MS) { signOutRef.current(); return; }
    const gap = () => Date.now() - lastSeen();
    if (isFlaggedLocked(userId) || (lastSeen() && gap() >= BACKGROUND_LOCK_MS)) lock(); else markSeen();

    let throttle = 0;
    const touch = () => { if (lockedRef.current) return; const n = Date.now(); if (n - throttle > 3000) { throttle = n; markSeen(); } };
    const onVis = () => {
      if (document.visibilityState === 'hidden') { if (!lockedRef.current) markSeen(); return; }
      if (!lockedRef.current && gap() >= BACKGROUND_LOCK_MS) lock(); else touch();
    };
    const tick = setInterval(() => { if (document.visibilityState === 'visible' && !lockedRef.current && gap() >= IDLE_LOCK_MS) lock(); }, 15_000);
    const evs: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    evs.forEach(e => window.addEventListener(e, touch, { passive: true }));
    document.addEventListener('visibilitychange', onVis); window.addEventListener('pagehide', onVis);
    return () => { clearInterval(tick); evs.forEach(e => window.removeEventListener(e, touch)); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onVis); };
  }, [hasPin, userId, lock]);

  async function tryUnlock(value: string) {
    setBusy(true); setErr('');
    try {
      let reached = true; let data: { ok?: boolean; reason?: string; remaining?: number } | null = null;
      try { const r = await supabase.rpc('verify_pin', { p_pin: value, p_grant: false }); if (r.error) reached = false; else data = r.data; } catch { reached = false; }
      if (reached && data) {
        if (data.ok) { saveVerifier(userId, value); return unlock(); }
        if (data.reason === 'locked' || (data.remaining ?? 1) <= 0) return signOutRef.current();
        setErr(`That PIN is not correct. ${data.remaining} ${data.remaining === 1 ? 'try' : 'tries'} left.`);
      } else if (hasVerifier(userId)) {
        if (await checkVerifier(userId, value)) return unlock();
        const n = offlineTries(userId) + 1; setOfflineTries(userId, n);
        if (n >= OFFLINE_TRIES) return signOutRef.current();
        setErr(`That PIN is not correct. ${OFFLINE_TRIES - n} ${OFFLINE_TRIES - n === 1 ? 'try' : 'tries'} left.`);
      } else setErr('No connection. Please connect to the internet once to unlock.');
    } finally { setBusy(false); setPin(''); setRound(r => r + 1); }
  }

  useBackLayer(locked, () => { /* Back does not get past the lock */ });
  if (!locked) return null;
  return <div className="applock" role="dialog" aria-modal="true" aria-label="App locked">
    <div className="applock-card">
      <div className="applock-ico"><Lock size={28} /></div>
      <h2>Enter your PIN</h2>
      <p className="fine">The app locked to keep your account safe.</p>
      <PinInput key={round} value={pin} onChange={setPin} onComplete={tryUnlock} disabled={busy} label="PIN" />
      <p className="pin-err" role="alert">{err}</p>
      <button className="link" type="button" onClick={onSignOut}>Forgot PIN? Sign in again</button>
    </div>
  </div>;
}
