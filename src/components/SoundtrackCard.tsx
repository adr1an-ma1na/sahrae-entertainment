import { useEffect, useState } from 'react';
import { Disc3, Loader2, Play, Shuffle } from 'lucide-react';
import { deezer, type DzAlbum } from '../services/deezer';
import { byYear, soundtrackCandidates } from '../services/soundtrack';
import { asTrack } from '../services/resolveYt';
import { useMusic } from '../hooks/useMusic';

const KEY = 'sahrae.soundtrack.v1';
const TTL = 14 * 86_400_000;
type Kept = Record<string, { a: DzAlbum | null; at: number }>;
const read = (): Kept => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Kept; } catch { return {}; } };
const keep = (k: string, a: DzAlbum | null) => {
  try {
    const m = read();
    m[k] = { a, at: Date.now() };
    const ks = Object.keys(m);
    if (ks.length > 300) ks.sort((x, y) => m[x].at - m[y].at).slice(0, ks.length - 300).forEach((x) => delete m[x]);
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch { /* this visit only */ }
};
const pending = new Map<string, Promise<DzAlbum | null>>();

/** The soundtrack album of a film or series, found once and kept (services/soundtrack.ts). */
export function findSoundtrack(key: string, title: string, year: number): Promise<DzAlbum | null> {
  const hit = read()[key];
  if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.a);
  if (pending.has(key)) return pending.get(key)!;
  const job = (async () => {
    // Once more after a pause: a busy catalogue can refuse one answer (seen 2026-12-05 on
    // Black Panther while Sauti was loading), and a failure here is not kept.
    const q = `${title} soundtrack`;
    const list = await deezer.searchAlbums(q, 16).catch(() => new Promise((r) => setTimeout(r, 2000)).then(() => deezer.searchAlbums(q, 16)));
    const cands = soundtrackCandidates(title, list).slice(0, 3);
    if (cands.length < 2) return cands[0] || null;
    const years = await Promise.all(cands.map((a) => deezer.albumYear(a.id).catch(() => 0)));
    return byYear(cands.map((a, i) => ({ ...a, year: years[i] })), year);
  })().then((a) => { keep(key, a); pending.delete(key); return a; }, () => { pending.delete(key); return null; });
  pending.set(key, job);
  return job;
}

/**
 * On a film's or series' page: its soundtrack, playing in Sauti in one press (2026-12-05).
 * Shown only when the catalogue has the title's own soundtrack; nothing otherwise.
 */
export default function SoundtrackCard({ id, type, title, year }: { id: number; type: 'movie' | 'tv'; title: string; year: number }) {
  const { playQueue, playShuffled, setExpanded } = useMusic();
  const [album, setAlbum] = useState<DzAlbum | null>(null);
  const [busy, setBusy] = useState<'play' | 'shuffle' | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    setAlbum(null);
    if (!title) return;
    findSoundtrack(`${type}:${id}`, title, year).then((a) => { if (on) setAlbum(a); });
    return () => { on = false; };
  }, [id, type, title, year]);

  if (!album) return null;
  const go = async (how: 'play' | 'shuffle') => {
    setBusy(how); setFailed(false);
    try {
      const songs = (await deezer.albumTracks(album.id, { cover: album.cover, coverXl: album.coverXl })).map((c) => asTrack(c));
      if (!songs.length) { setFailed(true); return; }
      const from = `Soundtrack · ${title}`;
      if (how === 'shuffle') playShuffled(songs, from); else playQueue(songs, 0, from);
      setExpanded(true);
    } catch { setFailed(true); } finally { setBusy(null); }
  };
  return (
    <div className="mt-12">
      <h3 className="text-xl md:text-2xl font-display font-bold text-white tracking-tight mb-4">Soundtrack</h3>
      <div className="flex items-center gap-4 p-3 rounded-2xl bg-white/5 border border-white/10">
        {album.cover ? <img src={album.cover} alt="" className="w-20 h-20 md:w-24 md:h-24 rounded-xl object-cover shrink-0" loading="lazy" />
          : <div className="w-20 h-20 rounded-xl bg-zinc-800 grid place-items-center shrink-0"><Disc3 className="w-8 h-8 text-zinc-500" /></div>}
        <div className="min-w-0 flex-1">
          <p className="text-white font-semibold leading-snug line-clamp-2">{album.title}</p>
          <p className="text-sm text-zinc-400 truncate">{album.artist}</p>
          <div className="flex gap-2 mt-3">
            <button onClick={() => go('play')} disabled={!!busy} data-tv-focusable className="h-9 px-4 rounded-full bg-white text-black text-sm font-bold flex items-center gap-1.5 disabled:opacity-60">
              {busy === 'play' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-current" />} Play in Sauti
            </button>
            <button onClick={() => go('shuffle')} disabled={!!busy} data-tv-focusable aria-label="Shuffle the soundtrack" className="h-9 w-9 rounded-full bg-white/10 text-white grid place-items-center disabled:opacity-60">
              {busy === 'shuffle' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Shuffle className="w-4 h-4" />}
            </button>
            {failed && <span role="status" className="text-xs text-rose-300">The soundtrack would not load. Try again in a moment.</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Sauti's home: the soundtracks of what was watched lately, the bridge back from films and
 * series to music. Looked up a few at a time and kept, so it costs nothing on a return visit.
 */
export function WatchedSoundtracks({ watched, header }: { watched: { id: number; type: 'movie' | 'tv'; title: string; year: number }[]; header: React.ReactNode }) {
  const { playQueue } = useMusic();
  const [found, setFound] = useState<{ title: string; album: DzAlbum }[]>([]);
  const sig = watched.map((w) => `${w.type}:${w.id}`).join(',');
  useEffect(() => {
    let on = true;
    (async () => {
      const out: { title: string; album: DzAlbum }[] = [];
      for (const w of watched.slice(0, 10)) {
        const a = await findSoundtrack(`${w.type}:${w.id}`, w.title, w.year).catch(() => null);
        if (!on) return;
        if (a && !out.some((x) => x.album.id === a.id)) { out.push({ title: w.title, album: a }); setFound([...out]); }
      }
    })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  if (!found.length) return null;
  const play = async (f: { title: string; album: DzAlbum }) => {
    const songs = (await deezer.albumTracks(f.album.id, { cover: f.album.cover, coverXl: f.album.coverXl }).catch(() => [])).map((c) => asTrack(c));
    if (songs.length) playQueue(songs, 0, `Soundtrack · ${f.title}`);
  };
  return (
    <section className="mb-9">
      {header}
      <div className="flex overflow-x-auto gap-4 pt-1 pb-4 scrollbar-hide">
        {found.map((f) => (
          <button key={f.album.id} onClick={() => play(f)} data-tv-focusable className="w-[144px] md:w-[176px] shrink-0 text-left group">
            <div className="relative aspect-square rounded-xl overflow-hidden bg-zinc-800">
              {f.album.coverXl || f.album.cover ? <img src={f.album.coverXl || f.album.cover} alt="" loading="lazy" className="w-full h-full object-cover" /> : <Disc3 className="w-10 h-10 text-zinc-500 m-auto" />}
              <span className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-white text-black grid place-items-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"><Play className="w-4 h-4 fill-current ml-0.5" /></span>
            </div>
            <p className="mt-2 text-sm font-semibold text-white truncate">{f.title}</p>
            <p className="text-xs text-zinc-400 truncate">{f.album.artist}</p>
          </button>
        ))}
      </div>
    </section>
  );
}
