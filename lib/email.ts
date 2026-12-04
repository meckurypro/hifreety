// Server-only helpers for sending email through the SMTP settings an admin saved (SQL 22).
import nodemailer from 'nodemailer';
import { serviceClient } from '@/lib/supabase/server';

export type SmtpSettings = { enabled: boolean; host: string; port: number; secure: boolean; username: string; password: string | null; from_name: string; from_email: string; reply_to: string };

export async function loadSmtp(): Promise<SmtpSettings | null> {
  const { data, error } = await serviceClient().rpc('email_settings_secret');
  if (error || !data) return null;
  const s = data as SmtpSettings;
  return s.host && s.from_email ? s : null;
}

export function makeTransport(s: SmtpSettings) {
  return nodemailer.createTransport({
    host: s.host, port: s.port, secure: s.secure,
    requireTLS: !s.secure,            // never fall back to plain text on a STARTTLS port
    auth: s.username ? { user: s.username, pass: s.password ?? '' } : undefined,
    pool: true, maxConnections: 3, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  });
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plain text in, safe HTML + text out. {{name}} becomes the member's first name. Only https links are made clickable. */
export function renderEmail(opts: { subject: string; body: string; name: string; brand?: string }) {
  const first = (opts.name || '').trim().split(/\s+/)[0] || 'there';
  const text = opts.body.replace(/\{\{\s*name\s*\}\}/gi, first);
  const html = text.split(/\n{2,}/).map(p => esc(p.trim()).replace(/\n/g, '<br>')
    .replace(/(https:\/\/[^\s<]+)/g, (u) => `<a href="${u}" style="color:#1a6b30">${u}</a>`)).filter(Boolean)
    .map(p => `<p style="margin:0 0 16px;line-height:1.6">${p}</p>`).join('');
  const brand = esc(opts.brand || 'Hifreety');
  return {
    text: `${text}\n\n— ${opts.brand || 'Hifreety'}\nYou are receiving this because you have a ${opts.brand || 'Hifreety'} account.`,
    html: `<div style="background:#fafbf6;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#16281c"><div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e4eadc;border-radius:14px;overflow:hidden"><div style="background:#0d4a22;padding:16px 24px;border-bottom:3px solid #d4a017;color:#fff;font-size:18px;font-weight:700">${brand}</div><div style="padding:24px;font-size:16px">${html}</div><div style="padding:14px 24px;background:#f3f6ec;color:#5a6b5f;font-size:12px">You are receiving this because you have a ${brand} account.</div></div></div>`,
  };
}
