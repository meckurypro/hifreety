import { userClient } from '@/lib/supabase/server';

/** Route-handler gate: returns the signed-in admin's id, or a ready-made error response. */
export async function requireAdmin(): Promise<{ id: string; email: string } | Response> {
  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });
  const { data: me } = await supa.from('profiles').select('role').eq('id', user.id).single();
  if (!me || (me.role !== 'admin' && me.role !== 'super_admin')) return Response.json({ error: 'Admin access required' }, { status: 403 });
  return { id: user.id, email: user.email ?? '' };
}
