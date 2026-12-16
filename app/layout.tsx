import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/lexend/wght.css';
import './globals.css';
import PwaRegister from '@/components/PwaRegister';
// Every page is per-member and authenticated; never prerender or cache.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Hifreety Empowerment', description: 'Pay a fixed amount every Saturday and watch your card fill up.', appleWebApp: { capable: true, title: 'Hifreety', statusBarStyle: 'default' } };
export const viewport: Viewport = { themeColor: '#0c3a22', width: 'device-width', initialScale: 1, viewportFit: 'cover' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}<PwaRegister /></body></html>;
}
