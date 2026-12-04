'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

const POLL_MS = 8000, GIVE_UP_MS = 10 * 60_000;

/**
 * After a member says they've sent a bank transfer, refresh the wallet every few seconds until the balance
 * rises. Nothing is ever credited client-side: the balance only moves when the verified Paystack webhook
 * posts a ledger entry. State lives in the caller so it survives re-renders of inline child components.
 */
export function useTransferWatch(balance: number, reload: () => unknown, onReceived: (kobo: number) => void) {
  const [waiting, setWaiting] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const base = useRef(0), started = useRef(0), cb = useRef(onReceived);
  useEffect(() => { cb.current = onReceived; });

  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => {
      reload();
      if (Date.now() - started.current > GIVE_UP_MS) { setWaiting(false); setTimedOut(true); }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [waiting, reload]);

  useEffect(() => {
    if (waiting && balance > base.current) { setWaiting(false); cb.current(balance - base.current); }
  }, [balance, waiting]);

  const start = useCallback(() => { base.current = balance; started.current = Date.now(); setTimedOut(false); setWaiting(true); }, [balance]);
  const stop = useCallback(() => setWaiting(false), []);
  return { waiting, timedOut, start, stop };
}
