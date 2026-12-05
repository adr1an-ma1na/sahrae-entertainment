import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, PartyPopper, Plus, Search } from 'lucide-react';
import { deezer } from '../services/deezer';
import type { CTrack } from '../services/curate';
import { savedGuestName, saveGuestName, useGuest } from '../services/party';

/**
 * A guest at a party (?party=CODE, from the host's QR): no account, no app to install.
 * Give a name, search the catalogue, add songs; see what is playing and what is next,
 * with who added it. Shown before Sahrae's sign-in, and only this page.
 */
export default function PartyGuest({ code }: { code: string }) {
  const [name, setName] = useState(savedGuestName());
  const [named, setNamed] = useState(!!savedGuestName());
  const { status, now, hostHere, ack, add, ended } = useGuest(named ? code : null, name);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<CTrack[]>([]);
  const [searching, setSearching] = useState(false);
  const [sent, setSent] = useState<Record<number, 'sending' | 'ok'>>({});
  const [toast, setToast] = useState('');
  const lastSent = useRef<number | null>(null);

  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) { setHits([]); return; }
    let on = true;
    setSearching(true);
    const t = window.setTimeout(() => {
      deezer.searchTracks(s, 20).then((r) => { if (on) setHits(r); }).catch(() => { if (on) setHits([]); }).finally(() => { if (on) setSearching(false); });
    }, 300);
    return () => { on = false; window.clearTimeout(t); };
  }, [q]);

  useEffect(() => {
    if (!ack) return;
    const id = lastSent.current;
    if (ack.ok) {
      if (id) setSent((s) => ({ ...s, [id]: 'ok' }));
      setToast(ack.ahead ? `Added. ${ack.ahead} guest song${ack.ahead > 1 ? 's' : ''} before yours.` : 'Added. It plays next.');
    } else {
      if (id) setSent((s) => { const n = { ...s }; delete n[id]; return n; });
      setToast(ack.why || 'Not added.');
    }
    const t = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(t);
  }, [ack]);

  const send = (c: CTrack) => {
    lastSent.current = c.id;
    setSent((s) => ({ ...s, [c.id]: 'sending' }));
    add({ dz: c.id, title: c.title, artist: c.artist, artistId: c.artistId, duration: c.duration, cover: c.cover });
    // No answer (the host closed the party): let them try again.
    window.setTimeout(() => setSent((s) => (s[c.id] === 'sending' ? (() => { const n = { ...s }; delete n[c.id]; return n; })() : s)), 6000);
  };

  if (!named) {
    return (
      <div className="min-h-screen bg-zinc-950 text-white flex items-center justify-center p-6">
        <form className="w-full max-w-sm flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); const n = name.trim().slice(0, 24); if (!n) return; saveGuestName(n); setName(n); setNamed(true); }}>
          <PartyPopper className="w-10 h-10 text-amber-400" />
          <h1 className="text-2xl font-bold">You're invited to a Sahrae party</h1>
          <p className="text-sm text-zinc-400">Add songs to what's playing. Your first name shows next to the songs you add.</p>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Your first name"
            className="h-12 px-4 rounded-xl bg-zinc-900 border border-white/10 text-white placeholder:text-zinc-500 outline-none focus:border-amber-400" />
          <button type="submit" disabled={!name.trim()} className="h-12 rounded-full bg-amber-400 text-black font-bold disabled:opacity-40">Join the party</button>
        </form>
      </div>
    );
  }

  const offline = status === 'down';
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <div className="max-w-xl mx-auto px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-24">
        <div className="flex items-center gap-3">
          <PartyPopper className="w-7 h-7 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <h1 className="text-lg font-bold truncate">{now ? `${now.host}'s party` : 'Sahrae party'}</h1>
            <p className={`text-xs ${offline ? 'text-red-400' : hostHere ? 'text-emerald-400' : 'text-zinc-400'}`}>
              {offline ? 'Cannot reach the party. Check your connection.' : hostHere ? `Connected as ${name}` : ended ? 'The party has ended. Thanks for coming.' : 'Looking for the party…'}
            </p>
          </div>
        </div>

        {now?.playing && (
          <div className="mt-5 flex items-center gap-3 p-3 rounded-2xl bg-white/5 border border-white/10">
            {now.playing.cover ? <img src={now.playing.cover} alt="" className="w-14 h-14 rounded-xl object-cover" /> : <div className="w-14 h-14 rounded-xl bg-zinc-800" />}
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-amber-400 font-bold">Now playing</p>
              <p className="font-semibold truncate">{now.playing.title}</p>
              <p className="text-sm text-zinc-400 truncate">{now.playing.artist}</p>
            </div>
          </div>
        )}

        <label className="mt-5 flex items-center gap-2 h-12 px-4 rounded-xl bg-zinc-900 border border-white/10 focus-within:border-amber-400">
          <Search className="w-5 h-5 text-zinc-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a song or artist" className="flex-1 bg-transparent outline-none text-white placeholder:text-zinc-500" />
          {searching && <Loader2 className="w-4 h-4 animate-spin text-zinc-500" />}
        </label>

        {hits.length > 0 && (
          <ul className="mt-3 space-y-1">
            {hits.map((c) => (
              <li key={c.id} className="flex items-center gap-3 p-2 rounded-xl hover:bg-white/5">
                {c.cover ? <img src={c.cover} alt="" className="w-11 h-11 rounded-lg object-cover" /> : <div className="w-11 h-11 rounded-lg bg-zinc-800" />}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{c.title}</p>
                  <p className="text-xs text-zinc-400 truncate">{c.artist}</p>
                </div>
                <button onClick={() => send(c)} disabled={!!sent[c.id] || !hostHere} aria-label={`Add ${c.title}`}
                  className={`w-10 h-10 rounded-full grid place-items-center shrink-0 ${sent[c.id] === 'ok' ? 'bg-emerald-500 text-black' : 'bg-amber-400 text-black disabled:opacity-40'}`}>
                  {sent[c.id] === 'ok' ? <Check className="w-5 h-5" /> : sent[c.id] === 'sending' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-5 h-5" />}
                </button>
              </li>
            ))}
          </ul>
        )}

        {now && now.next.length > 0 && !hits.length && (
          <div className="mt-6">
            <p className="text-[11px] uppercase tracking-wider text-zinc-400 font-bold mb-2">Up next</p>
            <ol className="space-y-2">
              {now.next.map((n, i) => (
                <li key={i} className="text-sm"><span className="font-semibold">{n.title}</span> <span className="text-zinc-400">· {n.artist}</span>{n.by && <span className="text-xs text-amber-400"> · added by {n.by}</span>}</li>
              ))}
            </ol>
          </div>
        )}

        <p className="mt-10 text-xs text-zinc-500 text-center">Want your own? <a href="./" className="text-amber-400 underline">Get Sahrae</a></p>
      </div>
      {toast && <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 px-4 py-2.5 rounded-full bg-white text-black text-sm font-semibold shadow-xl">{toast}</div>}
    </div>
  );
}
