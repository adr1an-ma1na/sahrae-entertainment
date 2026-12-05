import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../supabase';

/**
 * A live link between devices over Supabase Realtime broadcast: no table, no
 * sign-in, messages go device to device through the channel and are not
 * stored. Presence says who is on the other end. The phone remote and watch
 * together both run on this.
 *
 * A channel name is a random code, so only someone shown it can join; every
 * message is checked by the receiver (linkCore.ts) before it does anything.
 */

export type Peer = { id: string; role: string; name: string };

export type Link = {
  send: (event: string, payload: unknown) => void;
  close: () => void;
};

const me = (() => {
  try {
    const k = 'sahrae.linkId.v1';
    const v = sessionStorage.getItem(k) || Math.random().toString(36).slice(2, 12);
    sessionStorage.setItem(k, v);
    return v;
  } catch { return Math.random().toString(36).slice(2, 12); }
})();

export const linkAvailable = () => !!supabase;

export function openLink(
  name: string,
  self: { role: string; name: string },
  on: {
    message: (event: string, payload: unknown) => void;
    peers?: (peers: Peer[]) => void;
    status?: (s: 'connecting' | 'live' | 'down') => void;
  },
  events: string[],
): Link {
  if (!supabase) return localLink(name, self, on, events);
  on.status?.('connecting');
  const ch: RealtimeChannel = supabase.channel(name, { config: { broadcast: { self: false }, presence: { key: me } } });
  for (const ev of events) ch.on('broadcast', { event: ev }, (p) => on.message(ev, p.payload));
  const peers = () => {
    const st = ch.presenceState() as Record<string, { role?: string; name?: string }[]>;
    on.peers?.(Object.entries(st).filter(([id]) => id !== me).map(([id, metas]) => ({ id, role: String(metas[0]?.role || ''), name: String(metas[0]?.name || '') })));
  };
  ch.on('presence', { event: 'sync' }, peers);
  let closed = false;
  ch.subscribe(async (s) => {
    if (closed) return;
    if (s === 'SUBSCRIBED') {
      on.status?.('live');
      try { await ch.track(self); } catch { /* presence is a nicety */ }
    } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' || s === 'CLOSED') {
      on.status?.('down');
    }
  });
  return {
    send: (event, payload) => { if (!closed) void ch.send({ type: 'broadcast', event, payload }); },
    close: () => { closed = true; void supabase!.removeChannel(ch); },
  };
}

/**
 * Without the link service (a local test build, VITE_AUTH_LOCAL), tabs of the same browser
 * still reach each other, so Party Mode and the remote can be tried on one computer. The
 * same messages and the same presence, carried by BroadcastChannel; nothing leaves the browser.
 */
function localLink(
  name: string,
  self: { role: string; name: string },
  on: { message: (event: string, payload: unknown) => void; peers?: (peers: Peer[]) => void; status?: (s: 'connecting' | 'live' | 'down') => void },
  events: string[],
): Link {
  if (typeof BroadcastChannel === 'undefined') { on.status?.('down'); return { send: () => {}, close: () => {} }; }
  const id = `${me}-${Math.random().toString(36).slice(2, 7)}`;
  const bc = new BroadcastChannel(`sahrae-link:${name}`);
  const seen = new Map<string, { role: string; name: string; at: number }>();
  const report = () => on.peers?.([...seen].map(([pid, p]) => ({ id: pid, role: p.role, name: p.name })));
  const hello = () => bc.postMessage({ k: 'hi', id, ...self });
  bc.onmessage = (e) => {
    const m = e.data as { k?: string; id?: string; role?: string; name?: string; ev?: string; payload?: unknown };
    if (!m || m.id === id) return;
    if (m.k === 'hi' && m.id) {
      const fresh = !seen.has(m.id);
      seen.set(m.id, { role: String(m.role || ''), name: String(m.name || ''), at: Date.now() });
      if (fresh) { hello(); report(); }
    } else if (m.k === 'bye' && m.id) { if (seen.delete(m.id)) report(); }
    else if (m.k === 'msg' && m.ev && events.includes(m.ev)) on.message(m.ev, m.payload);
  };
  const beat = window.setInterval(() => {
    hello();
    const now = Date.now();
    let gone = false;
    for (const [pid, p] of seen) if (now - p.at > 12_000) { seen.delete(pid); gone = true; }
    if (gone) report();
  }, 4000);
  on.status?.('live');
  hello();
  return {
    send: (ev, payload) => bc.postMessage({ k: 'msg', id, ev, payload }),
    close: () => { window.clearInterval(beat); bc.postMessage({ k: 'bye', id }); bc.close(); },
  };
}
