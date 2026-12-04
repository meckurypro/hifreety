// lib/names.ts
const tokens = (s: string) => s.toUpperCase().replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter(t => t.length > 1);

/** True when a bank account name plausibly belongs to the profile name (order-independent). */
export function namesMatch(accountName: string, profileName: string): boolean {
  const a = new Set(tokens(accountName));
  const b = tokens(profileName);
  if (!a.size || !b.length) return false;
  const hits = b.filter(t => a.has(t)).length;
  return hits >= Math.min(2, a.size, b.length);
}
