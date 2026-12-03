'use client';
import { useState } from 'react';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

export default function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [name, setName] = useState(''); const [phone, setPhone] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (busy) return;
    setErr(''); setMsg('');
    if (mode === 'up') {
      if (name.trim().length < 2) return setErr('Enter your full name.');
      if (!/^\+?[0-9]{7,15}$/.test(phone.replace(/[\s\-()]/g, ''))) return setErr('Enter a valid phone number, e.g. 08012345678.');
      if (password.length < 8) return setErr('Use a password of at least 8 characters.');
    }
    setBusy(true);
    const supabase = createClient();
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) return setErr('Incorrect email or password.');
        window.location.assign('/');
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(), password,
          options: { data: { full_name: name.trim(), phone: phone.replace(/[\s\-()]/g, '') } },
        });
        if (error) return setErr(error.message.includes('registered') ? 'This email already has an account. Sign in instead.' : 'Could not create your account. Please try again.');
        if (data.session) window.location.assign('/');
        else setMsg('Account created. Check your email to confirm it, then sign in.');
      }
    } finally { setBusy(false); }
  }

  return <div className="auth">
    <form className="card auth-card" onSubmit={submit} noValidate>
      <img src="/logo.png" alt="Hifreety Savings" className="auth-logo" />
      <h2>{mode === 'in' ? 'Welcome back' : 'Create your account'}</h2>
      {mode === 'up' && <><label htmlFor="n">Full name</label><input id="n" className="field" autoComplete="name" value={name} maxLength={120} onChange={e => setName(e.target.value)} />
        <label htmlFor="p">Phone number</label><input id="p" className="field" autoComplete="tel" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} /></>}
      <label htmlFor="e">Email</label><input id="e" className="field" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
      <label htmlFor="w">Password</label><div className="pw"><input id="w" className="field" type={show ? 'text' : 'password'} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} /><button type="button" className="pw-eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(v => !v)}>{show ? <EyeOff size={22} /> : <Eye size={22} />}</button></div>
      {err && <p className="auth-err" role="alert">{err}</p>}{msg && <p className="auth-ok" role="status">{msg}</p>}
      <button className="btn ok wide" disabled={busy || !email || !password}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'} <ArrowRight size={18} /></button>
      <button type="button" className="link auth-switch" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setErr(''); setMsg(''); }}>{mode === 'in' ? 'New here? Create an account' : 'Already have an account? Sign in'}</button>
    </form>
  </div>;
}
