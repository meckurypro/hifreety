// components/SignedInRedirect.tsx
// For the sign-in and landing pages. Browsers can bring an old copy of these pages back when Back is pressed, without
// asking the server. If the member is signed in by then, go straight to the app instead of showing it.
'use client';
import { useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';

export default function SignedInRedirect() {
  useEffect(() => {
    const show = async (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      const { data } = await createClient().auth.getSession();
      if (data.session) window.location.replace('/');
    };
    window.addEventListener('pageshow', show); return () => window.removeEventListener('pageshow', show);
  }, []);
  return null;
}
