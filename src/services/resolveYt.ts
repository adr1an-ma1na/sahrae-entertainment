/**
 * A catalogue song (Deezer) → the YouTube audio that plays it.
 *
 * Tried in order: the answer kept from before; YouTube Music's song search
 * through Piped (free); and, only for a song about to play (resolveForPlay), the
 * official API (whose answers every listener shares, ytDataApi). Background matching
 * of a whole mix never spends the official allowance. A match must be the same
 * song: title words, artist and length (curate.bestMatch), never a cover,
 * karaoke or sped-up edit.
 */
import { ytmusic, dominantColor, type Track } from './ytmusic';
import { bestMatch, type CTrack } from './curate';
import { isMusicTrack } from './musicFilter';
import { raceLanes } from './playRace';

const KEY = 'sahrae.music.yt.v1';
const MAX = 3000;
const MISS_RETRY_MS = 86_400_000;
type Kept = Record<string, { y: string; at: number }>;

// Uploads YouTube will not play outside its own site: never chosen again for a month.
const REFUSED_KEY = 'sahrae.music.refused.v1';
const REFUSED_MS = 30 * 86_400_000;
let refused: Record<string, number> | null = null;
function loadRefused(): Record<string, number> {
  if (!refused) { try { refused = JSON.parse(localStorage.getItem(REFUSED_KEY) || '{}') as Record<string, number>; } catch { refused = {}; } }
  return refused!;
}
export const isRefused = (id: string): boolean => Date.now() - (loadRefused()[id] || 0) < REFUSED_MS;
export function noteRefused(id: string): void {
  const m = loadRefused();
  m[id] = Date.now();
  const ids = Object.keys(m);
  if (ids.length > 1000) ids.sort((a, b) => m[a] - m[b]).slice(0, ids.length - 1000).forEach((x) => delete m[x]);
  try { localStorage.setItem(REFUSED_KEY, JSON.stringify(m)); } catch { /* storage full: kept in memory */ }
}

const keyOf = (t: { artist: string; title: string }) => `${t.artist}|${t.title}`.toLowerCase();
let kept: Kept | null = null;
function load(): Kept {
  if (kept) return kept;
  try { kept = JSON.parse(localStorage.getItem(KEY) || '{}') as Kept; } catch { kept = {}; }
  return kept!;
}
function remember(k: string, y: string) {
  const m = load();
  m[k] = { y, at: Date.now() };
  const ks = Object.keys(m);
  if (ks.length > MAX) ks.sort((a, b) => m[a].at - m[b].at).slice(0, ks.length - MAX).forEach((x) => delete m[x]);
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* storage full: kept in memory */ }
}

/** A catalogue song as a Sauti track: its YouTube id once matched, or `dz:<id>` until then. */
export function asTrack(c: CTrack, ytId?: string): Track {
  const id = ytId || `dz:${c.id}`;
  return {
    id, title: c.title, artist: c.artist, duration: c.duration,
    artwork: c.cover, artworkLarge: c.coverXl || c.cover, dominantColor: dominantColor(String(c.id)),
    dz: { id: c.id, artistId: c.artistId },
  } as Track;
}

/** What is already known for this song: a YouTube id, `null` for "no match found recently", undefined if never tried. */
export function knownMatch(c: { artist: string; title: string }): string | null | undefined {
  const hit = load()[keyOf(c)];
  if (!hit) return undefined;
  if (hit.y) return isRefused(hit.y) ? undefined : hit.y;
  return Date.now() - hit.at < MISS_RETRY_MS ? null : undefined;
}

const inflight = new Map<string, Promise<string | null>>();

type Song = { title: string; artist: string; duration: number };
const pickFor = (c: Song) => (list: Track[]): string | null =>
  bestMatch(c, list.filter((t) => isMusicTrack(t) && !isRefused(t.id)).map((t) => ({ id: t.id, title: t.title, artist: t.artist, duration: t.duration })))?.id || null;

/** The YouTube id for a song, or null, ahead of time: the free route only, in its turn. */
export function resolveYt(c: Song): Promise<string | null> {
  const k = keyOf(c);
  const known = knownMatch(c);
  if (known !== undefined) return Promise.resolve(known);
  if (inflight.has(k)) return inflight.get(k)!;
  const job = (async () => {
    const id = pickFor(c)(await ytmusic.searchSongsFree(`${c.artist} ${c.title}`));
    if (id) remember(k, id);
    return id;
  })().finally(() => inflight.delete(k));
  inflight.set(k, job);
  return job;
}

/** At most this long to find a song someone pressed Play on. */
const PLAY_CAP_MS = 8000;

/**
 * The YouTube id for a song someone pressed Play on, as fast as it can be had.
 * `answered` false means no server could say: the song is kept to try again, and
 * not remembered as missing (a short outage used to hide songs for a day).
 */
export async function resolveForPlay(c: Song, not: string | null = null): Promise<{ id: string | null; answered: boolean }> {
  const known = knownMatch(c);
  if (known && known !== not) return { id: known, answered: true };
  const q = `${c.artist} ${c.title}`;
  // A video that is another performance is not the song asked for.
  const live = /\b(live|acoustic|session)\b/i;
  const studio = (l: Track[] | null) => l && l.filter((t) => t.id !== not && (live.test(c.title) || !live.test(t.title)));
  const { hit, answered } = await raceLanes<Track[], string>(
    [() => ytmusic.searchSongsNow(q).then((l) => l && l.filter((t) => t.id !== not)), () => ytmusic.searchVideosNow(q).then(studio), () => ytmusic.searchSongsOfficial(q).then(studio)],
    pickFor(c), { headStartMs: 1800, capMs: PLAY_CAP_MS });
  if (hit || (answered && !not)) remember(keyOf(c), hit || '');
  return { id: hit, answered };
}

/** Match the songs of a list in the background, a few at a time, free route only. */
export async function prefetchMatches(list: { title: string; artist: string; duration: number }[], parallel = 3): Promise<void> {
  const todo = list.filter((c) => knownMatch(c) === undefined);
  let i = 0;
  const worker = async () => { while (i < todo.length) { const c = todo[i++]; await resolveYt(c).catch(() => null); } };
  await Promise.all(Array.from({ length: Math.min(parallel, todo.length) }, worker));
}
