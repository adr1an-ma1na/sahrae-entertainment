import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ArrowRight, Check, FileUp, Loader2, X } from 'lucide-react';
import { useMusic } from '../hooks/useMusic';
import { asTrack } from '../services/resolveYt';
import { parseCsv, parseSpotifyLinks, type SourceList, type SourceSong } from '../services/spotifyImport';
import { canReadLinks, matchSongs, readSpotify } from '../services/spotifyMove';

export const OPEN_MOVE = 'sahrae:move-spotify';
export const openMoveFromSpotify = () => window.dispatchEvent(new Event(OPEN_MOVE));
const HIDE_KEY = 'sahrae.moveSpotify.hidden.v1';

type Job = { key: string; label: string; state: 'reading' | 'matching' | 'done' | 'failed'; total: number; done: number; found?: number; missing?: SourceSong[]; error?: string };

/**
 * Move from Spotify: playlists across in a minute, many at once, no Spotify sign-in.
 * Links on the phone and TV apps; CSV exports on the website, where a browser may not
 * read Spotify's pages (services/spotifyImport.ts says why). Each becomes a Sauti playlist.
 */
export default function MoveFromSpotify() {
  const { importPlaylist } = useMusic();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const native = canReadLinks();

  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(OPEN_MOVE, on);
    return () => window.removeEventListener(OPEN_MOVE, on);
  }, []);

  const patch = (key: string, p: Partial<Job>) => setJobs((js) => js.map((j) => (j.key === key ? { ...j, ...p } : j)));

  // One list at a time: the catalogue's pace is shared, and the order they finish in is the order shown.
  const bring = async (lists: { key: string; label: string; load: () => Promise<SourceList> }[]) => {
    if (!lists.length) return;
    setBusy(true);
    setJobs((js) => [...lists.map((l) => ({ key: l.key, label: l.label, state: 'reading' as const, total: 0, done: 0 })), ...js.filter((j) => !lists.some((l) => l.key === j.key))]);
    for (const l of lists) {
      try {
        const src = await l.load();
        patch(l.key, { label: src.name, state: 'matching', total: src.songs.length });
        const { found, missing } = await matchSongs(src.songs, (done) => patch(l.key, { done }));
        if (found.length) importPlaylist(src.name, found.map((c) => asTrack(c)));
        patch(l.key, { state: found.length ? 'done' : 'failed', found: found.length, missing, error: found.length ? undefined : 'None of its songs are in the catalogue.' });
      } catch (e) {
        const msg = e instanceof Error ? e.message : '';
        patch(l.key, { state: 'failed', error: msg === 'web' ? 'A web browser cannot read Spotify links. Use a CSV file here, or paste the link in the Sahrae app.' : msg || 'Could not read it.' });
      }
    }
    setBusy(false);
  };

  const fromLinks = () => {
    const refs = parseSpotifyLinks(text);
    if (!refs.length) { setNote('No playlist or album links in that. In Spotify: ⋯ on the playlist, Share, Copy link.'); return; }
    setNote('');
    // On the web the links can only fail (a browser cannot read Spotify), so they stay to copy into the app.
    if (Capacitor.isNativePlatform()) setText('');
    bring(refs.map((r) => ({ key: `${r.kind}:${r.id}`, label: `Spotify ${r.kind}`, load: () => readSpotify(r) })));
  };

  const fromFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setNote('');
    const lists = await Promise.all([...files].slice(0, 20).map(async (f) => {
      const name = f.name.replace(/\.csv$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported from Spotify';
      const parsed = parseCsv(await f.text(), name);
      return { key: `csv:${f.name}:${f.size}`, label: name, load: async () => { if (!parsed) throw new Error('That file has no Track Name and Artist columns.'); return parsed; } };
    }));
    if (fileRef.current) fileRef.current.value = '';
    bring(lists);
  };

  if (!open) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Move from Spotify" data-tv-layer className="fixed inset-0 z-[126] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="relative w-full max-w-xl bg-zinc-950 border border-white/10 rounded-t-3xl sm:rounded-3xl p-6 max-h-[92vh] overflow-y-auto">
        <button onClick={() => setOpen(false)} data-tv-close data-tv-focusable aria-label="Close" className="absolute top-4 right-4 w-10 h-10 grid place-items-center rounded-full bg-white/10 text-white"><X className="w-5 h-5" /></button>
        <p className="overline text-[#1ed760]">Move from Spotify</p>
        <h2 className="text-2xl font-display font-bold text-white mt-1 pr-10">Your playlists, here in a minute</h2>
        <p className="text-sm text-zinc-400 mt-2">No Spotify sign-in. Each song is found by its artist, title and length; anything that is not in the catalogue is listed, never swapped for something else.</p>

        <div className="mt-5">
          <label className="text-sm font-semibold text-white" htmlFor="move-links">Paste playlist or album links, as many as you like</label>
          <textarea id="move-links" value={text} onChange={(e) => { setText(e.target.value); setNote(''); }} rows={3}
            placeholder={'https://open.spotify.com/playlist/…\nhttps://open.spotify.com/playlist/…'}
            className="mt-2 w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#1ed760]/60" />
          <p className="text-xs text-zinc-500 mt-1">In Spotify: ⋯ on a playlist, then Share, then Copy link. The playlist must be public. Up to its first 100 songs come across from a link.</p>
          <button onClick={fromLinks} disabled={busy || !text.trim()} data-tv-focusable
            className="mt-3 w-full h-11 rounded-full bg-[#1ed760] text-black font-bold flex items-center justify-center gap-2 disabled:opacity-40">
            Bring them over <ArrowRight className="w-4 h-4" />
          </button>
          {!native && <p className="text-xs text-amber-300/90 mt-2">On the website, Spotify does not let other sites read its links. Paste them in the Sahrae app on your phone or TV, or use a CSV file below.</p>}
        </div>

        <div className="mt-6 pt-5 border-t border-white/10">
          <p className="text-sm font-semibold text-white">Or choose CSV files</p>
          <p className="text-xs text-zinc-500 mt-1">A playlist exported from Spotify as CSV (Exportify does this on its own site, with your Spotify sign-in there) brings every song, however long the playlist.</p>
          <input ref={fileRef} type="file" accept=".csv,text/csv" multiple className="hidden" onChange={(e) => fromFiles(e.target.files)} />
          <button onClick={() => fileRef.current?.click()} disabled={busy} data-tv-focusable className="mt-3 h-10 px-4 rounded-full bg-white/10 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-40">
            <FileUp className="w-4 h-4" /> Choose files
          </button>
        </div>

        {note && <p role="status" className="text-sm text-amber-300 mt-4">{note}</p>}

        {jobs.length > 0 && (
          <ul className="mt-6 space-y-3" aria-live="polite">
            {jobs.map((j) => (
              <li key={j.key} className="p-3 rounded-2xl bg-white/5 border border-white/10">
                <div className="flex items-center gap-3">
                  {j.state === 'done' ? <Check className="w-5 h-5 text-[#1ed760] shrink-0" /> : j.state === 'failed' ? <X className="w-5 h-5 text-red-400 shrink-0" /> : <Loader2 className="w-5 h-5 animate-spin text-zinc-400 shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">{j.label}</p>
                    <p className="text-xs text-zinc-400">
                      {j.state === 'reading' ? 'Reading the playlist…'
                        : j.state === 'matching' ? `Finding songs: ${j.done} of ${j.total}`
                        : j.state === 'done' ? `In your Library: ${j.found} song${j.found === 1 ? '' : 's'}${j.missing?.length ? `, ${j.missing.length} not found` : ''}`
                        : j.error}
                    </p>
                  </div>
                </div>
                {j.state === 'done' && !!j.missing?.length && (
                  <details className="mt-2 text-xs text-zinc-400">
                    <summary className="cursor-pointer">Not found</summary>
                    <ul className="mt-1 space-y-0.5">{j.missing.slice(0, 60).map((m, i) => <li key={i}>{m.title} · {m.artist}</li>)}</ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** On Sauti's home: an invitation to move, until it is used or put away. */
export function MoveBanner({ playlists }: { playlists: number }) {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; } });
  if (hidden || playlists >= 3) return null;
  const hide = () => { setHidden(true); try { localStorage.setItem(HIDE_KEY, '1'); } catch { /* this visit only */ } };
  return (
    <div className="relative mb-6 p-4 md:p-5 rounded-3xl border border-white/10 flex flex-col sm:flex-row sm:items-center gap-3 overflow-hidden"
      style={{ background: 'linear-gradient(110deg, rgba(30,215,96,.22), rgba(30,215,96,.05) 55%, rgba(255,255,255,.03))' }}>
      <div className="min-w-0 flex-1 pr-8 sm:pr-0">
        <p className="font-display font-bold text-white">Coming from Spotify?</p>
        <p className="text-sm text-zinc-300">Bring your playlists across in a minute. No Spotify sign-in.</p>
      </div>
      <button onClick={openMoveFromSpotify} data-tv-focusable className="h-10 px-5 rounded-full bg-[#1ed760] text-black text-sm font-bold flex items-center gap-2 self-start sm:self-auto shrink-0">
        Move my music <ArrowRight className="w-4 h-4" />
      </button>
      <button onClick={hide} data-tv-focusable aria-label="Not now" className="absolute top-3 right-3 w-8 h-8 grid place-items-center rounded-full text-zinc-400 hover:text-white"><X className="w-4 h-4" /></button>
    </div>
  );
}
