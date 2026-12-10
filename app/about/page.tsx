// app/about/page.tsx
// Public page: readable before sign-up (middleware allows /about without a session).
import type { Metadata } from 'next';
import AboutDocument from '@/components/AboutDocument';
import { userClient } from '@/lib/supabase/server';
import { normalizeLegal } from '@/lib/legal';

export const metadata: Metadata = { title: 'About us · Hifreety Empowerment' };
export const dynamic = 'force-dynamic';

export default async function AboutPage() {
  const { data } = await (await userClient()).rpc('get_legal_info');
  return <div className="legal-page">
    <header className="legal-top"><a href="/"><img src="/logo.png" alt="Hifreety Empowerment" /></a><span><a className="link" href="/terms">Terms</a> · <a className="link" href="/login">Sign in</a></span></header>
    <main className="legal-wrap"><AboutDocument info={normalizeLegal(data)} /></main>
  </div>;
}
