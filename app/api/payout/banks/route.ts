// app/api/payout/banks/route.ts
import { userClient } from '@/lib/supabase/server';
import { getBanks } from '@/lib/payout-banks';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const supa = await userClient();
  const { data: { user } } = await supa.auth.getUser();
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 });
  const banks = await getBanks();
  return Response.json({ banks: banks.map(b => [b.code, b.name]) });
}
