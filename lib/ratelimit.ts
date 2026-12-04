// lib/ratelimit.ts
// Best-effort per-instance limiter (serverless instances do not share memory). It protects the
// account-resolution endpoint from accidental hammering; it is not a security boundary.
const hits = new Map<string, number[]>();

export function allow(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter(t => now - t < windowMs);
  if (recent.length >= max) { hits.set(key, recent); return false; }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const k of hits.keys()) { if (!(hits.get(k) ?? []).some(t => now - t < windowMs)) hits.delete(k); }
  return true;
}
