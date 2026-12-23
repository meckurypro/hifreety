// lib/security.ts
// App lock and PIN helpers (browser). The server is the real gate for money: the transaction PIN is checked in the
// database (hashed, attempt-limited). This file only holds the lock timings and a device-side check that lets the
// lock screen open when the phone has no connection, so a weak network never locks anyone out.
export const PIN_LENGTH = 4;
export const BACKGROUND_LOCK_MS = 2 * 60_000;   // away from the app (other app, locked screen) for this long -> lock
export const IDLE_LOCK_MS = 5 * 60_000;         // no touch or key while the app is open -> lock
export const FULL_LOGIN_MAX_MS = 30 * 86_400_000; // a full sign-in (Google or password) is needed at least this often
export const OFFLINE_TRIES = 5;

const K = { seen: 'hif.seen', login: 'hif.login', locked: (u: string) => `hif.locked.${u}`, verifier: (u: string) => `hif.v.${u}`, tries: (u: string) => `hif.tries.${u}` };
const ls = {
  get: (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k: string) => { try { window.localStorage.removeItem(k); } catch { /* ignore */ } },
};

export const markSeen = () => ls.set(K.seen, String(Date.now()));
export const lastSeen = () => Number(ls.get(K.seen) ?? 0);
export const markFullLogin = () => { ls.set(K.login, String(Date.now())); markSeen(); };
export const lastFullLogin = () => Number(ls.get(K.login) ?? 0);
/** After Google sign-in the server leaves a short-lived marker; count it as the full sign-in it was. True if there was one. */
export function consumeFreshLogin() {
  if (typeof document === 'undefined' || !document.cookie.split('; ').includes('hif_fresh=1')) return false;
  document.cookie = 'hif_fresh=; Path=/; Max-Age=0; SameSite=Lax'; markFullLogin(); return true;
}
export const isFlaggedLocked = (u: string) => ls.get(K.locked(u)) === '1';
export const setFlaggedLocked = (u: string, on: boolean) => (on ? ls.set(K.locked(u), '1') : ls.del(K.locked(u)));
export const offlineTries = (u: string) => Number(ls.get(K.tries(u)) ?? 0);
export const setOfflineTries = (u: string, n: number) => (n ? ls.set(K.tries(u), String(n)) : ls.del(K.tries(u)));

export function clearSecurityState(userId?: string) {
  [K.seen, K.login].forEach(ls.del);
  if (userId) [K.locked(userId), K.verifier(userId), K.tries(userId)].forEach(ls.del);
}

/** Same rules as the database (pin_is_weak): 4 digits, not all the same, not a simple run or common pattern. */
export function isWeakPin(p: string) {
  if (!/^[0-9]{4}$/.test(p)) return true;
  if (/^(\d)\1{3}$/.test(p)) return true;
  return ['0123', '1234', '2345', '3456', '4567', '5678', '6789', '9876', '8765', '7654', '6543', '5432', '4321', '3210', '1212', '2121', '1122', '1010', '2580', '6969'].includes(p);
}

// ---- device-side verifier (PBKDF2). Only used when the server cannot be reached. ----
const enc = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function derive(pin: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as BufferSource, iterations: 210_000, hash: 'SHA-256' }, key, 256));
}
export async function saveVerifier(userId: string, pin: string) {
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    ls.set(K.verifier(userId), JSON.stringify({ s: b64(salt), h: b64(await derive(pin, salt)) }));
  } catch { /* no WebCrypto: the server check still works */ }
}
export const hasVerifier = (userId: string) => !!ls.get(K.verifier(userId));
export async function checkVerifier(userId: string, pin: string) {
  try {
    const v = JSON.parse(ls.get(K.verifier(userId)) ?? 'null'); if (!v) return false;
    const got = await derive(pin, unb64(v.s)); const want = unb64(v.h);
    return got.length === want.length && got.every((x, i) => x === want[i]);
  } catch { return false; }
}
