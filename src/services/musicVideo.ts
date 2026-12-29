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
const NOT_THE_VIDEO = /\b(lyrics?|lyric video|visuali[sz]er|audio|live|performance|session|dance|choreo\w*|tutorial|reaction|react|behind the scenes|bts|teaser|trailer|snippet|preview|karaoke|instrumental|cover|sped up|slowed|nightcore|8d|remix|mashup|loop|1 hour|hour|tour|concert|lights up|red bull|tiny desk|colors show|acoustic|stripped|unplugged|a ?cappella|edit|extended)\b/i;

/** Words a music video's title carries besides the song and the artist, which say nothing against it. */
const PLAIN = new Set(['official', 'music', 'video', 'mv', 'hd', '4k', 'ft', 'feat', 'featuring', 'and', 'the', 'x', 'with', 'prod', 'by', 'version', 'clip', 'officiel', 'videoclip']);

/** Named as the song alone and as long as it: quite likely the audio with its cover, not a video. */
export function mayBeStill(song: { title: string; artist: string; duration: number }, v: YtCandidate): boolean {
  const lead = fold(song.artist).split(' ').find((w) => w.length >= 3) || fold(song.artist);
  return !/\b(official|video|clip|mv)\b/i.test(v.title) && !fold(v.title).split(' ').includes(lead)
    && !!song.duration && Math.abs(v.duration - song.duration) <= 3;
}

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
  s -= Math.min(0.45, extra * 0.05);
  s -= Math.min(0.15, Math.abs(d) / 600);
  // Only the song's name, and exactly its length: the label's audio with its cover, which search
  // lists under the artist's own name without "- Topic" (2026-12-29: "Espresso" played that,
  // with the real video second). Behind anything that says it is a video.
  if (mayBeStill(song, v)) s -= 0.4;
  return s;
}

/**
 * Something to watch when a song has no music video of its own: another cut of it, on the
 * artist's own (or a verified) channel, as long as the song: the official visualiser
 * or lyric video. The sound must be the song's own, since it takes over mid-song: never a
 * remix, a live take, a cover, a reaction, nor a still "official audio".
 * 0 when it is not one (owner, 2026-12-29: a video exists, yet the visualiser showed).
 */
const NEVER = /\b(audio|remix|live|acoustic|session|performance|concert|tour|stripped|unplugged|extended|tutorial|reaction|react|behind the scenes|bts|teaser|trailer|snippet|preview|karaoke|instrumental|cover|sped up|slowed|nightcore|8d|mashup|loop|hour|a ?cappella|choreo\w*|dance)\b/i;
export function secondVideoScore(song: { title: string; artist: string; duration: number }, v: YtCandidate & { verified?: boolean }): number {
  if (NEVER.test(v.title) && !NEVER.test(song.title)) return 0;
  if (/-\s*topic\s*$/i.test(v.artist)) return 0;
  const want = words(songBase(song.title) || song.title);
  const have = new Set(fold(v.title).split(' '));
  if (!want.length || want.filter((w) => have.has(w)).length / want.length < 0.75) return 0;
  const who = fold(song.artist), lead = who.split(' ').find((w) => w.length >= 3) || who, chan = fold(v.artist);
  if (!lead || !fold(`${v.title} ${v.artist}`).includes(lead)) return 0;
  const own = chan.includes(who) || chan.split(' ').includes(lead);
  if (!own && !v.verified) return 0;
  const d = song.duration && v.duration ? Math.abs(v.duration - song.duration) : 0;
  if (d > 20) return 0;
  return (own ? 0.5 : 0.3) + (/visuali[sz]er/i.test(v.title) ? 0.2 : /lyric/i.test(v.title) ? 0.1 : 0.05) - d / 300;
}

/** The song's videos among search results, best first: its music video, then other cuts of it. */
export function rankMusicVideos(song: { title: string; artist: string; duration: number }, list: (YtCandidate & { verified?: boolean })[]): YtCandidate[] {
  const scored = list.map((v) => {
    const a = musicVideoScore(song, v);
    // Its music video on a verified channel, just under the line for lack of the word "official".
    return { v, s: a >= 0.85 || (a >= 0.7 && v.verified) ? 10 + a : secondVideoScore(song, v) };
  }).filter((x) => x.s > 0);
  scored.sort((a, b) => b.s - a.s);
  return scored.map((x) => x.v).filter((v, i, l) => l.findIndex((o) => o.id === v.id) === i);
}

/** The song's music video among search results, or null. */
export function pickMusicVideo(song: { title: string; artist: string; duration: number }, list: (YtCandidate & { verified?: boolean })[]): YtCandidate | null {
  const best = rankMusicVideos(song, list)[0];
  return best && (musicVideoScore(song, best) >= 0.7) ? best : null;
}

// ── Looked up once per song, and kept ────────────────────────────────────────
// v3 (2026-12-29): under v2 a search that failed was remembered as "no video" for a week,
// so one bad minute of the search server hid real videos. Everyone starts afresh.
const KEY = 'sahrae.music.mv.v3';
const MAX = 800;
const MISS_RETRY_MS = 86_400_000;
/** The videos of a song, best first: the first is played, the others are for when YouTube will not play it here. */
type Kept = Record<string, { v: string[]; at: number }>;
const read = (): Kept => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Kept; } catch { return {}; } };
const keep = (id: string, v: string[]) => {
  try {
    const k = read();
    k[id] = { v, at: Date.now() };
    const ids = Object.keys(k);
    if (ids.length > MAX) ids.sort((a, b) => k[a].at - k[b].at).slice(0, ids.length - MAX).forEach((x) => delete k[x]);
    localStorage.setItem(KEY, JSON.stringify(k));
  } catch { /* this visit only */ }
};
const pending = new Map<string, Promise<string | null>>();

type Found = YtCandidate & { verified?: boolean };
type SongLike = { title: string; artist: string; duration: number };

/** What is already known: a video's id, '' for a song with none, undefined when not looked up. */
export function knownVideo(songId: string, refused: (id: string) => boolean = () => false): string | undefined {
  const hit = read()[songId];
  if (!hit || !Array.isArray(hit.v)) return undefined;
  const v = hit.v.find((x) => !refused(x));
  if (v) return v;
  return Date.now() - hit.at < MISS_RETRY_MS ? '' : undefined;
}

/**
 * The YouTube id of the music video for the song playing as `songId` (`songId` itself when
 * the song upload is the video), '' when it has none, null when YouTube could not be asked.
 * Each of `searches` answers a list, or null for "could not answer": the next one is then
 * asked. A song is only said to have no video when a search really answered; and then a
 * second wording is tried first, since "official video" can crowd out the video itself.
 */
export function musicVideoFor(
  songId: string, song: SongLike,
  searches: ((q: string) => Promise<Found[] | null>)[],
  refused: (id: string) => boolean = () => false,
): Promise<string | null> {
  const known = knownVideo(songId, refused);
  if (known !== undefined) return Promise.resolve(known);
  if (pending.has(songId)) return pending.get(songId)!;
  const ask = async (q: string): Promise<Found[] | null> => {
    for (const s of searches) {
      const list = await s(q.slice(0, 100)).catch(() => null);
      if (list && list.length) return list;
    }
    return null;
  };
  const job = (async () => {
    const name = `${song.artist} ${songBase(song.title) || song.title}`;
    let list = await ask(`${name} official video`);
    if (!list) return null;               // could not ask: try again next time
    if (!pickMusicVideo(song, list)) {
      const more = await ask(name);
      if (more) list = [...list, ...more];
    }
    const ids = rankMusicVideos(song, list).map((v) => v.id).slice(0, 4);
    keep(songId, ids);
    return ids.find((x) => !refused(x)) || '';
  })().catch(() => null).finally(() => pending.delete(songId));
  pending.set(songId, job);
  return job;
}
