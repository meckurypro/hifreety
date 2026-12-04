// Public page: readable before sign-up (middleware allows /terms without a session).
import type { Metadata } from 'next';
import TermsDocument from '@/components/TermsDocument';
import { userClient } from '@/lib/supabase/server';
import { normalizeLegal } from '@/lib/legal';

export const metadata: Metadata = { title: 'Terms & Conditions · Hifreety Empowerment' };
export const dynamic = 'force-dynamic';

export default async function TermsPage() {
  // Business details are filled in by admins. If they cannot be read, the page still shows the full Terms.
  const { data } = await (await userClient()).rpc('get_legal_info');
  return <div className="legal-page">
    <header className="legal-top"><a href="/login"><img src="/logo.png" alt="Hifreety Empowerment" /></a><a className="link" href="/login">Back to sign in</a></header>
    <main className="legal-wrap"><TermsDocument info={normalizeLegal(data)} /></main>
  </div>;
}
