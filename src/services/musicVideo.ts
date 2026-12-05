import { songBase, type YtCandidate } from './curate.ts';

/**
 * The music video of a song, for Video mode (owner, 2026-12-05: "ensure the video of the
 * song is present"). A song is matched to YouTube Music's SONG upload (resolveYt.ts), which
 * is often the label's audio with the cover as its picture. Video mode looks for the
 * song's own music video and plays that instead, from the same moment, as YouTube Music's
 * Song/Video switch does; leaving Video mode goes back to the song upload.
 *
 * A video counts only when it is the same song by the same artist: not a lyric video, a
 * visualiser, a live take, a dance or reaction video, a cover or another version. Its
 * length may run longer than the song (an intro, a scene at the end), never much shorter.
 */

const fold = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const words = (s: string) => fold(s).split(' ').filter((w) => w.length > 1);

/** Not the music video, though it has the song's name. */
const NOT_THE_VIDEO = /\b(lyrics?|lyric video|visuali[sz]er|audio|live|performance|session|dance|choreo\w*|tutorial|reaction|react|behind the scenes|bts|teaser|trailer|snippet|preview|karaoke|instrumental|cover|sped up|slowed|nightcore|8d|remix|mashup|loop|1 hour|hour|acoustic|stripped|unplugged|a ?cappella|edit|extended)\b/i;

/** Words a music video's title carries besides the song and the artist, which say nothing against it. */
const PLAIN = new Set(['official', 'music', 'video', 'mv', 'hd', '4k', 'ft', 'feat', 'featuring', 'and', 'the', 'x', 'with', 'prod', 'by', 'version', 'clip', 'officiel', 'videoclip']);

/**
 * How surely `v` (a raw YouTube result: its own title, its channel's name) is the song's
 * music video; 0 when it is not. Raw titles, because tidied ones lose "(Official Video)"
 * from the real upload and keep it on a re-upload (found 2026-12-05: Suzanna).
 */
export function musicVideoScore(song: { title: string; artist: string; duration: number }, v: YtCandidate & { verified?: boolean }): number {
  const base = songBase(song.title) || song.title;
  const want = words(base);
  if (!want.length) return 0;
  // A ringtone offer ("SMS [Skiza 9935604] to 811") is not part of the title.
  const raw = v.title.replace(/\bsms\b.*$/i, '').replace(/\[?\bskiza\b.*$/i, '');
  const title = fold(raw), all = fold(`${raw} ${v.artist}`);
  // What the song's own title says is fine in the video's (a song called "Live Your Life").
  const own = fold(song.title);
  const bad = (raw.match(new RegExp(NOT_THE_VIDEO.source, 'gi')) || []).some((w) => !own.includes(fold(w)));
  if (bad) return 0;
  const have = new Set(all.split(' '));
  const share = want.filter((w) => have.has(w)).length / want.length;
  if (share < 0.75) return 0;
  const who = fold(song.artist);
  const lead = who.split(' ').find((w) => w.length >= 3) || who;
  if (!lead || !all.includes(lead)) return 0;
  // A "- Topic" upload is the label's audio with the cover for a picture: what this replaces.
  if (/-\s*topic\s*$/i.test(v.artist)) return 0;
  const d = song.duration && v.duration ? v.duration - song.duration : 0;
  if (d < -12 || d > 150) return 0;
  let s = 0.5 + share * 0.3;
  // The artist's own channel is where the real video lives; anyone can type "Official".
  const chan = fold(v.artist);
  if (chan.includes(who) || chan.split(' ').includes(lead) || /vevo$/.test(chan.replace(/ /g, ''))) s += 0.4;
  if (v.verified) s += 0.1;
  if (/\bofficial\b/.test(title)) s += 0.2;
  else if (/\b(music video|mv|video)\b/.test(title)) s += 0.1;
  // Other words (a celebration, a TV show, "full") mean another cut of it.
  const known = new Set([...words(song.title), ...words(song.artist), ...words(v.artist)]);
  const extra = title.split(' ').filter((w) => w.length > 1 && !/^\d+$/.test(w) && !known.has(w) && !PLAIN.has(w)).length;
  s -= Math.min(0.3, extra * 0.05);
  s -= Math.min(0.15, Math.abs(d) / 600);
  return s;
}

/** The song's music video among search results, or null. */
export function pickMusicVideo(song: { title: string; artist: string; duration: number }, list: (YtCandidate & { verified?: boolean })[]): YtCandidate | null {
  let best: YtCandidate | null = null, bestS = 0;
  for (const v of list) { const s = musicVideoScore(song, v); if (s > bestS) { best = v; bestS = s; } }
  return bestS >= 0.85 ? best : null;
}

// ── Looked up once per song, and kept ────────────────────────────────────────
const KEY = 'sahrae.music.mv.v2';
const MAX = 800;
const MISS_RETRY_MS = 7 * 86_400_000;
type Kept = Record<string, { v: string; at: number }>;
const read = (): Kept => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Kept; } catch { return {}; } };
const keep = (id: string, v: string) => {
  try {
    const k = read();
    k[id] = { v, at: Date.now() };
    const ids = Object.keys(k);
    if (ids.length > MAX) ids.sort((a, b) => k[a].at - k[b].at).slice(0, ids.length - MAX).forEach((x) => delete k[x]);
    localStorage.setItem(KEY, JSON.stringify(k));
  } catch { /* this visit only */ }
};
const pending = new Map<string, Promise<string | null>>();

/**
 * The YouTube id of the music video for the song playing as `songId` (`songId` itself when
 * the song upload is the video), '' when it has none, null when YouTube could not be asked.
 * `search` is YouTube's video search (free, Piped).
 */
export function musicVideoFor(
  songId: string, song: { title: string; artist: string; duration: number },
  search: (q: string) => Promise<(YtCandidate & { verified?: boolean })[]>,
): Promise<string | null> {
  const hit = read()[songId];
  if (hit && (hit.v || Date.now() - hit.at < MISS_RETRY_MS)) return Promise.resolve(hit.v);
  if (pending.has(songId)) return pending.get(songId)!;
  const job = search(`${song.artist} ${songBase(song.title) || song.title} official video`.slice(0, 100))
    .then((list) => pickMusicVideo(song, list)?.id || '')
    .catch(() => null)
    .then((v) => {
      pending.delete(songId);
      if (v === null) return null;          // could not ask: try again next time
      keep(songId, v);
      return v;
    });
  pending.set(songId, job);
  return job;
}
