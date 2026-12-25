// lib/backStack.ts (browser)
// Makes the phone's or browser's Back button behave like an app. Screens and pop-ups live inside one page, so on its own
// the browser knows nothing about them and Back would leave the app. Here every open screen, menu and pop-up owns one
// history entry:
//   Back closes whatever is on top (menu, pop-up, payment screen), then goes to the previous screen, then Home.
//   At Home, Back never returns to the sign-in or Google pages: a member's history starts after signing in.
//   If there was no sign-in in this tab, pressing Back twice at Home leaves the app as usual.
//
// Entry numbers are kept in history.state.hif: -1 is the page itself (below Home), 0 is Home, 1 and up are opened on top.
// We never add entries in answer to Back (browsers skip entries added without a tap); at the bottom we step forward instead.
'use client';
import { useEffect, useRef } from 'react';

const SIGNIN_KEY = 'hif.signin'; // this tab has been through a sign-in page
export const markSigninVisited = () => { try { sessionStorage.setItem(SIGNIN_KEY, '1'); } catch { /* private mode */ } };
const cameFromSignin = () => { try { return sessionStorage.getItem(SIGNIN_KEY) === '1'; } catch { return false; } };

type Layer = { close: () => void };
const layers: Layer[] = [];                  // menus and pop-ups, newest last
let depth = 0;                               // screens above Home
let screenBack: (() => void) | null = null;
let onLeave: (() => void) | null = null;     // set while the member app is on screen: protects Home
let cur = 0;                                 // number of the current history entry
let moving = false;                          // a history move we started ourselves
let timer: ReturnType<typeof setTimeout> | undefined;
let leaving: ReturnType<typeof setTimeout> | undefined;
let listening = false;

const read = (s: unknown) => { const n = (s as { hif?: unknown } | null)?.hif; return typeof n === 'number' ? n : null; };
const put = (n: number, how: 'pushState' | 'replaceState') => { window.history[how]({ ...(window.history.state ?? {}), hif: n }, ''); cur = n; };
const move = (by: number) => { moving = true; window.history.go(by); clearTimeout(stuck); stuck = setTimeout(() => { moving = false; }, 1000); };
let stuck: ReturnType<typeof setTimeout> | undefined; // never wait for ever for a move the browser ignored

// Brings the browser's history in line with what is on screen. Waits a tick, so closing the menu and opening a screen
// in one tap reuses the same entry.
function sync(wait = 0) { clearTimeout(timer); timer = setTimeout(run, wait); }
function run() {
  if (moving) return;
  const want = depth + layers.length;
  if (cur < 0 && want === 0) return; // just below Home: onPop decides
  if (want > cur) { clearTimeout(leaving); while (cur < want) put(cur + 1, 'pushState'); }
  else if (want < cur) move(want - cur);
}
function onPop(e: PopStateEvent) {
  const n = read(e.state) ?? 0;
  if (moving) { moving = false; clearTimeout(stuck); cur = n; sync(); return; }
  const wentBack = n < cur; cur = n;
  if (wentBack) {
    const top = layers[layers.length - 1];
    if (top) top.close(); else if (depth > 0) screenBack?.();
    else if (n < 0 && onLeave) {
      if (cameFromSignin()) setTimeout(() => move(1)); // stay on Home
      else { onLeave(); clearTimeout(leaving); leaving = setTimeout(() => { if (cur < 0) move(1); }, 3000); }
    }
  }
  sync(60); // after the screen has redrawn: puts the entry back if a pop-up refused to close (a payment in progress)
}
function listen() {
  if (listening) return; listening = true;
  cur = read(window.history.state) ?? 0;
  window.addEventListener('popstate', onPop);
}

/** A menu, pop-up or full-screen step. While `open`, Back calls `close` instead of leaving the screen. */
export function useBackLayer(open: boolean, close: () => void) {
  const fn = useRef(close); fn.current = close;
  useEffect(() => {
    if (!open) return;
    listen();
    const l: Layer = { close: () => fn.current() }; layers.push(l); sync();
    return () => { layers.splice(layers.indexOf(l), 1); sync(); };
  }, [open]);
}

/** The member app's screens: how many are open above Home, how to go back one, and what to say when Back is pressed at Home. */
export function useBackScreens(ready: boolean, count: number, back: () => void, leave: () => void) {
  const b = useRef(back); b.current = back; const l = useRef(leave); l.current = leave;
  useEffect(() => {
    if (!ready) return;
    const known = read(window.history.state);
    if (known === null) put(-1, 'replaceState'); // first time on this page
    listen(); cur = known ?? -1;
    if (cur < 0) put(0, 'pushState');
    screenBack = () => b.current(); onLeave = () => l.current();
    return () => { screenBack = null; onLeave = null; depth = 0; };
  }, [ready]);
  useEffect(() => { if (ready) { depth = count; sync(); } }, [ready, count]);
}
