import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { PartyPopper, X } from 'lucide-react';
import { useMusic } from '../hooks/useMusic';
import { useAuth } from '../hooks/useAuth';
import { openLink, type Link } from '../services/link';
import { PARTY_CHANNEL, endParty, hostingParty, partyLink, showPartySheet, useHostParty } from '../services/party';
import { mayAdd, validAdd, type PartyAck, type PartyNow } from '../services/partyCore';
import { asTrack } from '../services/resolveYt';
import { haptics } from '../services/haptics';

function Qr({ text }: { text: string }) {
  const cells = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { n, d };
  }, [text]);
  return (
    <svg viewBox={`-2 -2 ${cells.n + 4} ${cells.n + 4}`} className="w-52 h-52 rounded-2xl bg-white" role="img" aria-label="QR code to join the party">
      <path d={cells.d} fill="#000" />
    </svg>
  );
}

/**
 * The host's side of Party Mode: answers guests while a party is on (whether or not its
 * sheet is open), puts their songs into Up next in the order they came, before the
 * station's own picks, and tells every guest what is playing and what is next.
 */
export default function PartyHost() {
  const { code, sheet } = useHostParty();
  const { current, queue, index, insertInQueue } = useMusic();
  const { activeProfile } = useAuth();
  const [guests, setGuests] = useState(0);
  const [added, setAdded] = useState<{ name: string; title: string; artist: string; at: number }[]>([]);
  const link = useRef<Link | null>(null);
  // Who added which catalogue song, and when each guest last added one.
  const byDz = useRef(new Map<number, { guest: string; name: string }>());
  const lastAdd = useRef(new Map<string, number>());
  // The queue as it is now, for the message handler (which outlives renders).
  const live = useRef({ queue, index, insertInQueue });
  live.current = { queue, index, insertInQueue };
  const hostName = activeProfile?.name || 'Sahrae';

  const nowMsg = (): PartyNow => {
    const { queue: q, index: i } = live.current;
    const c = q[i];
    return {
      t: 'now', host: hostName,
      playing: c ? { title: c.title, artist: c.artist, cover: c.artwork } : null,
      next: q.slice(i + 1, i + 11).map((t) => ({ title: t.title, artist: t.artist, by: t.dz ? byDz.current.get(t.dz.id)?.name : undefined })),
    };
  };

  useEffect(() => {
    if (!code) return;
    const l = openLink(PARTY_CHANNEL(code), { role: 'host', name: hostName }, {
      message: (ev, p) => {
        if (ev !== 'add') return;
        const a = validAdd(p);
        if (!a) return;
        const { queue: q, index: i, insertInQueue: put } = live.current;
        const waitingList = q.slice(i + 1);
        const theirs = waitingList.filter((t) => t.dz && byDz.current.get(t.dz.id)?.guest === a.guest).length;
        const queued = q.slice(i).some((t) => t.dz?.id === a.song.dz);
        const ok = mayAdd(Date.now(), lastAdd.current.get(a.guest), theirs, queued);
        if ('why' in ok) { l.send('ack', { t: 'ack', guest: a.guest, ok: false, why: ok.why } satisfies PartyAck); return; }
        // After every guest song still waiting, before the station's picks.
        let after = 0;
        waitingList.forEach((t, k) => { if (t.dz && byDz.current.has(t.dz.id)) after = k + 1; });
        byDz.current.set(a.song.dz, { guest: a.guest, name: a.name });
        lastAdd.current.set(a.guest, Date.now());
        put(asTrack({ id: a.song.dz, title: a.song.title, artist: a.song.artist, artistId: a.song.artistId, duration: a.song.duration, cover: a.song.cover, coverXl: a.song.cover?.replace(/\/\d+x\d+-/, '/1000x1000-') }), after);
        haptics.tap();
        setAdded((x) => [{ name: a.name, title: a.song.title, artist: a.song.artist, at: Date.now() }, ...x].slice(0, 30));
        l.send('ack', { t: 'ack', guest: a.guest, ok: true, ahead: after } satisfies PartyAck);
      },
      peers: (ps) => {
        const n = ps.filter((x) => x.role === 'guest').length;
        setGuests((before) => { if (n > before) l.send('now', nowMsg()); return n; });
      },
    }, ['add']);
    link.current = l;
    return () => {
      // Ended (not the app closing): tell the guests, so they are not left looking for it.
      if (!hostingParty()) l.send('end', { t: 'end' });
      l.close(); link.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Every guest sees the queue change as it happens.
  const sig = `${current?.id}|${queue.slice(index + 1, index + 11).map((t) => t.id).join(',')}`;
  useEffect(() => { if (code) link.current?.send('now', nowMsg()); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [sig, code]);

  if (!code || !sheet) return null;
  const url = partyLink(code);
  return (
    <div role="dialog" aria-modal="true" aria-label="Party" data-tv-layer className="fixed inset-0 z-[126] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="relative w-full max-w-3xl bg-zinc-950 border border-white/10 rounded-3xl p-6 md:p-8 shadow-2xl max-h-[92vh] overflow-y-auto">
        <button onClick={() => showPartySheet(false)} data-tv-close data-tv-focusable aria-label="Close" className="absolute top-4 right-4 w-10 h-10 grid place-items-center rounded-full bg-white/10 text-white"><X className="w-5 h-5" /></button>
        <div className="grid md:grid-cols-2 gap-8 items-center">
          <div className="flex flex-col items-center text-center gap-4">
            <PartyPopper className="w-10 h-10 text-sauti" />
            <div>
              <h2 className="text-2xl font-bold text-white">Party Mode</h2>
              <p className="text-sm text-zinc-400 mt-1 max-w-xs">Friends scan this with their phone camera and add songs to what's playing here. No account needed.</p>
            </div>
            <Qr text={url} />
            <p className="text-3xl font-mono font-extrabold tracking-[0.3em] text-white" aria-label={`Code ${code.split('').join(' ')}`}>{code}</p>
            <p className={`text-sm font-semibold ${guests ? 'text-emerald-400' : 'text-zinc-400'}`}>
              {guests ? `${guests} guest${guests > 1 ? 's' : ''} in` : 'Waiting for guests…'}
            </p>
          </div>
          <div className="min-w-0">
            <p className="overline mb-3">Added by guests</p>
            {added.length === 0
              ? <p className="text-sm text-zinc-500">Songs your guests add show here, and play next, in the order they came.</p>
              : <ul className="space-y-2">{added.map((a) => (
                <li key={a.at} className="text-sm"><span className="text-white font-semibold">{a.title}</span> <span className="text-zinc-400">· {a.artist}</span><br /><span className="text-xs text-sauti">added by {a.name}</span></li>
              ))}</ul>}
            <div className="flex gap-3 mt-6">
              <button onClick={() => showPartySheet(false)} data-tv-focusable data-tv-autofocus className="lux-btn px-6 py-2.5">Keep playing</button>
              <button onClick={endParty} data-tv-focusable className="px-5 py-2.5 rounded-full bg-white/10 text-white font-semibold">End party</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
