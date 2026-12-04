// Public page: readable before sign-up (middleware allows /terms without a session).
import type { Metadata } from 'next';
import TermsDocument from '@/components/TermsDocument';

export const metadata: Metadata = { title: 'Terms & Conditions · Hifreety Investments' };

export default function TermsPage() {
  return <div className="legal-page">
    <header className="legal-top"><a href="/login"><img src="/logo.png" alt="Hifreety Investments" /></a><a className="link" href="/login">Back to sign in</a></header>
    <main className="legal-wrap"><TermsDocument /></main>
  </div>;
}
