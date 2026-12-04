import type { Metadata } from 'next';
import './globals.css';
// Every page is per-member and authenticated; never prerender or cache.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Hifreety Investments', description: 'A simpler way to grow your investment.' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
