// Public page: readable before sign-up (middleware allows /terms without a session).
import type { Metadata } from 'next';
import TermsDocument from '@/components/TermsDocument';
import { userClient } from '@/lib/supabase/server';
import { normalizeLegal } from '@/lib/legal';
import { normalizeRules } from '@/lib/rules';

export const metadata: Metadata = { title: 'Terms & Conditions · Hifreety Empowerment' };
export const dynamic = 'force-dynamic';

export default async function TermsPage() {
  // Business details are filled in by admins. If they cannot be read, the page still shows the full Terms.
  const supa = await userClient();
  const [{ data }, rl] = await Promise.all([supa.rpc('get_legal_info'), supa.rpc('get_public_rules')]);
  return <div className="legal-page">
    <header className="legal-top"><a href="/"><img src="/logo.png" alt="Hifreety Empowerment" /></a><span><a className="link" href="/about">About us</a> · <a className="link" href="/login">Back to sign in</a></span></header>
    <main className="legal-wrap"><TermsDocument info={normalizeLegal(data)} rules={normalizeRules(rl.data)} /></main>
  </div>;
}
