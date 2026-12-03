import { redirect } from 'next/navigation';
import { userClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Server-side gate. Data access is still enforced by RLS and admin-only RPCs.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user) redirect('/login');
  const { data: p } = await supa.from('profiles').select('role').eq('id', user.id).single();
  if (!p || (p.role !== 'admin' && p.role !== 'super_admin')) redirect('/');
  return <>{children}</>;
}
