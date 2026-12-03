// Mirrors public.normalize_phone() in the database: canonical form is +<country code><number>.
export function normalizePhone(raw: string): string | null {
  const s = raw.replace(/[\s\-().]/g, '');
  if (/^0\d{10}$/.test(s)) return '+234' + s.slice(1);
  if (/^234\d{10}$/.test(s)) return '+' + s;
  if (/^\+2340\d{10}$/.test(s)) return '+234' + s.slice(5);
  if (/^\+\d{10,15}$/.test(s)) return s;
  return null;
}
