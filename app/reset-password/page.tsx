'use client';
import { useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

// Reached from the password-reset email link (a temporary recovery session is already active).
export default function ResetPassword() {
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [show, setShow] = useState(false); const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(''); const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (busy) return; setErr('');
    if (pw.length < 8) return setErr('Your new password must be at least 8 characters.');
    if (pw !== pw2) return setErr('The two passwords do not match. Please type them again.');
    setBusy(true);
    try {
      const sb = createClient();
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) {
        if (error.code === 'same_password') return setErr('Please choose a password you have not used before.');
        if (error.code === 'weak_password') return setErr('That password is too easy to guess. Please choose a stronger one.');
        return setErr('We could not change your password. The link may have expired. Please request a new reset link.');
      }
      await sb.auth.signOut({ scope: 'others' }); // log out any other devices
      setDone(true);
    } catch { setErr('Network problem. Please check your connection and try again.'); }
    finally { setBusy(false); }
  }

  if (done) return <div className="auth"><div className="card auth-card verify" role="status">
    <div className="verify-icon"><CheckCircle2 size={44} /></div>
    <h1 className="verify-title">Password changed</h1>
    <p className="verify-lead">Your password has been updated. You are signed in.</p>
    <button className="btn ok wide" onClick={() => window.location.assign('/')}>Continue to my account <ArrowRight size={18} /></button>
  </div></div>;

  return <div className="auth"><form className="card auth-card" onSubmit={submit} noValidate>
    <a href="/" className="auth-logo-link" aria-label="Hifreety Empowerment, go to the home page"><img src="/logo.png" alt="" className="auth-logo" /></a>
    <h2>Choose a new password</h2>
    <label htmlFor="np">New password</label>
    <div className="pw"><input id="np" className="field" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /><button type="button" className="pw-eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(v => !v)}>{show ? <EyeOff size={22} /> : <Eye size={22} />}</button></div>
    <small className="fine">At least 8 characters.</small>
    <label htmlFor="np2">Type it again</label>
    <input id="np2" className="field" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} />
    {err && <p className="auth-err" role="alert"><AlertCircle size={20} /> {err}</p>}
    <button className="btn ok wide" disabled={busy || !pw || !pw2}>{busy ? 'Please wait…' : 'Save new password'} <ArrowRight size={18} /></button>
    <a className="link auth-switch" href="/login">Back to sign in</a>
  </form></div>;
}
