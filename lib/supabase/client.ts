import { createBrowserClient } from '@supabase/ssr';

// Browser client: uses only the public anon key. All data access is gated by RLS;
// all money movement goes through SECURITY DEFINER RPCs.
export const createClient = () =>
  createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
