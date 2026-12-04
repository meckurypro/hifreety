// Sends one test email (to the signed-in admin by default) to prove the SMTP settings work.
import { loadSmtp, makeTransport, renderEmail } from '@/lib/email';
import { requireAdmin } from '@/lib/adminGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: Request) {
  const who = await requireAdmin(); if (who instanceof Response) return who;
  const body = await req.json().catch(() => null);
  const to = String(body?.to ?? who.email).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return Response.json({ error: 'Enter a valid email address.' }, { status: 400 });
  const smtp = await loadSmtp();
  if (!smtp) return Response.json({ error: 'Save the email settings first.' }, { status: 400 });
  const transport = makeTransport(smtp);
  try {
    await transport.verify();
    const m = renderEmail({ subject: 'Test email', body: 'Hello {{name}},\n\nThis is a test email from your Hifreety admin console. If you can read it, your email settings work.', name: '', brand: smtp.from_name || 'Hifreety' });
    await transport.sendMail({ from: { name: smtp.from_name || 'Hifreety', address: smtp.from_email }, to, replyTo: smtp.reply_to || undefined, subject: 'Hifreety test email', text: m.text, html: m.html });
    return Response.json({ ok: true, to });
  } catch (e) {
    return Response.json({ error: `The mail server refused: ${e instanceof Error ? e.message : 'unknown error'}` }, { status: 502 });
  } finally { transport.close(); }
}
