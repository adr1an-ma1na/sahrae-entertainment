import { useEffect, useRef, useState } from 'react';
import { openLink, type Link } from './link';
import { makeCode, normalizeCode } from './linkCore';
import { PUBLIC_URL } from './room';
import { validAck, validNow, type PartyAck, type PartyAdd, type PartyNow, type PartySong } from './partyCore';

/**
 * Party Mode (2026-12-05): the TV, or any Sahrae playing music, hosts; guests scan its
 * code and add songs to its queue from their phones, with no account. Runs on the same
 * device-to-device link as the phone remote (link.ts): nothing is stored, and the host
 * checks every message (partyCore.ts) before it touches the queue.
 *
 * Here: the host's party (one at a time, closed when ended) and the guest's side.
 * The host's handling of songs lives with the queue, in components/PartyHost.tsx.
 */

export const PARTY_CHANNEL = (code: string) => `sahrae-party:${code}`;
const CODE_KEY = 'sahrae.party.code.v1';

/** The address a guest opens: the public site, or this computer's own test build. */
export function partyLink(code: string): string {
  const local = typeof location !== 'undefined' && location.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  return `${local ? location.origin + location.pathname : PUBLIC_URL}?party=${code}`;
}

// ── The host's party ──────────────────────────────────────────────────────────
let partyCode: string | null = (() => { try { return sessionStorage.getItem(CODE_KEY); } catch { return null; } })();
let sheetOpen = false;
const subs = new Set<() => void>();
const changed = () => subs.forEach((f) => f());

export function startParty(): string {
  if (!partyCode) {
    partyCode = makeCode();
    try { sessionStorage.setItem(CODE_KEY, partyCode); } catch { /* this visit only */ }
  }
  sheetOpen = true;
  changed();
  return partyCode;
}
export function endParty() {
  partyCode = null; sheetOpen = false;
  try { sessionStorage.removeItem(CODE_KEY); } catch { /* ignore */ }
  changed();
}
/** Whether this device is hosting a party now. */
export const hostingParty = () => !!partyCode;
export function showPartySheet(open: boolean) { sheetOpen = open && !!partyCode; changed(); }

export function useHostParty(): { code: string | null; sheet: boolean } {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return { code: partyCode, sheet: sheetOpen };
}

// ── A guest ───────────────────────────────────────────────────────────────────
const GUEST_KEY = 'sahrae.party.guest.v1';
const NAME_KEY = 'sahrae.party.name.v1';
export const guestId = (() => {
  try {
    const v = localStorage.getItem(GUEST_KEY) || Math.random().toString(36).slice(2, 14);
    localStorage.setItem(GUEST_KEY, v);
    return v;
  } catch { return Math.random().toString(36).slice(2, 14); }
})();
export const savedGuestName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };
export const saveGuestName = (n: string) => { try { localStorage.setItem(NAME_KEY, n); } catch { /* this visit only */ } };

/** The party code in this page's address (?party=CODE), if any. */
export function partyInUrl(): string | null {
  try { return normalizeCode(new URLSearchParams(window.location.search).get('party') || ''); } catch { return null; }
}

export function useGuest(code: string | null, name: string) {
  const [status, setStatus] = useState<'connecting' | 'live' | 'down'>('connecting');
  const [now, setNow] = useState<PartyNow | null>(null);
  const [hostHere, setHostHere] = useState(false);
  const [ack, setAck] = useState<PartyAck | null>(null);
  // The host ended it (not a dropped connection, which says it is looking).
  const [ended, setEnded] = useState(false);
  const link = useRef<Link | null>(null);
  useEffect(() => {
    if (!code) return;
    const l = openLink(PARTY_CHANNEL(code), { role: 'guest', name: name || 'A guest' }, {
      message: (ev, p) => {
        if (ev === 'now') { const n = validNow(p); if (n) setNow(n); }
        if (ev === 'ack') { const a = validAck(p); if (a && a.guest === guestId) setAck(a); }
        if (ev === 'end') setEnded(true);
      },
      peers: (ps) => { const h = ps.some((x) => x.role === 'host'); setHostHere(h); if (h) setEnded(false); },
      status: setStatus,
    }, ['now', 'ack', 'end']);
    link.current = l;
    return () => { l.close(); link.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);
  const add = (song: PartySong) => {
    const msg: PartyAdd = { t: 'add', guest: guestId, name, song };
    link.current?.send('add', msg);
  };
  return { status, now, hostHere, ack, add, ended };
}
