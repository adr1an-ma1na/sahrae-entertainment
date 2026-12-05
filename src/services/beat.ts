import { deezer } from './deezer.ts';
import { isDataSaver } from './dataSaver.ts';
import { HOP, onsetEnvelope, tempoFrom } from './beatCore.ts';
import type { Track } from './ytmusic.ts';

/**
 * The tempo of the song playing, for Now Playing's colours (components/ui/BeatGlow.tsx).
 *
 * Deezer's own figure when it has one; otherwise measured once from Deezer's 30-second
 * preview of the song (about half a megabyte) and kept on the device, so a song is never
 * measured twice. Not on Data Saver. 0 when the song cannot be matched or has no beat, and
 * then the colours breathe slowly instead of pretending to keep time.
 */
const KEY = 'sahrae.bpm.v1';
const MAX = 600;
type Kept = Record<string, number>;
const read = (): Kept => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Kept; } catch { return {}; } };
const keep = (id: string, bpm: number) => {
  try {
    const k = read();
    k[id] = bpm;
    const ids = Object.keys(k);
    if (ids.length > MAX) ids.slice(0, ids.length - MAX).forEach((x) => delete k[x]);
    localStorage.setItem(KEY, JSON.stringify(k));
  } catch { /* this visit only */ }
};

const fold = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)|\[.*?\]|feat\..*$|ft\..*$/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/** The Deezer song this is: its own id, or a search that agrees on artist and title. */
async function deezerId(t: Track): Promise<number | null> {
  if (t.dz?.id) return t.dz.id;
  try {
    const hits = await deezer.searchTracks(`${t.artist} ${t.title}`.slice(0, 90), 5);
    const want = fold(t.title), who = fold(t.artist);
    const hit = hits.find((h) => fold(h.title) === want && (fold(h.artist).includes(who.split(' ')[0]) || who.includes(fold(h.artist).split(' ')[0])));
    return hit ? hit.id : null;
  } catch { return null; }
}

async function measure(previewUrl: string): Promise<number> {
  const r = await fetch(previewUrl, { mode: 'cors', cache: 'force-cache' });
  if (!r.ok) return 0;
  const bytes = await r.arrayBuffer();
  const Ctor = window.OfflineAudioContext || (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Ctor) return 0;
  const ctx = new Ctor(1, 22050 * 31, 22050);
  const buf = await ctx.decodeAudioData(bytes);
  // Mono, the two channels together.
  const mono = new Float32Array(buf.length);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < d.length; i++) mono[i] += d[i] / buf.numberOfChannels; }
  // Spread over a few slices of idle time would be gentler; at ~25 ms on a phone it is done at once.
  return tempoFrom(onsetEnvelope(mono), HOP / buf.sampleRate);
}

const pending = new Map<string, Promise<number>>();

/** The tempo of `t` in beats a minute, or 0. Resolves at once for a song measured before. */
export function tempoOf(t: Track | null | undefined): Promise<number> {
  if (!t || t.isPodcast || t.audioUrl) return Promise.resolve(0);
  const known = read()[t.id];
  if (known !== undefined) return Promise.resolve(known);
  if (pending.has(t.id)) return pending.get(t.id)!;
  const job = (async () => {
    const id = await deezerId(t);
    if (!id) return 0;
    const info = await deezer.trackInfo(id);
    if (info.bpm > 0) return Math.round(info.bpm * 10) / 10;
    if (!info.preview || isDataSaver()) return 0;
    return measure(info.preview);
  })().catch(() => 0).then((bpm) => { keep(t.id, bpm); pending.delete(t.id); return bpm; });
  pending.set(t.id, job);
  return job;
}
