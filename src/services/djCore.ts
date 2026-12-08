/**
 * Sauti DJ: the listener's whole library, played as a set (owner, 2026-12-05: "a dj for
 * playlists ... better than the Spotify DJ, that can go through your library and play
 * songs across it").
 *
 * Pure, so dj-check.mjs can hold it to its promises. The set is made of short segments,
 * each with a reason the DJ says out loud and shows:
 *
 *   rotation   what has been on repeat these two weeks
 *   throwback  songs played before that have not come round in a month or more
 *   saved      songs in playlists and Liked Songs that have hardly been played
 *   new        songs the listener has never played, from the stations of artists they love
 *   deep       more by the listener's own artists, songs not in their library yet
 *
 * What it does that a plain shuffle cannot: it reads plays, not just saves (a song saved
 * and never played is "saved", one played to death is "rotation"); it says why each run
 * is there; it learns within the session (a kind that keeps getting skipped comes round
 * less, one played through comes round more); and "Switch it up" moves to another kind
 * at once. No song twice in a session, no artist twice in a row.
 *
 * Styles (owner, 2026-12-08: "the dj doesn't just settle on the library but also has new
 * songs added to the mix ... an unimaginable listening experience for all music
 * archetypes"). The listener picks how the set leans, and every familiar run has new
 * music threaded through it, so the library is the spine and never the whole set:
 *
 *   mix       Everything: the balance above, one new song in every familiar run
 *   comfort   Comfort: mostly their own music, a new one every other run
 *   discover  Discover: new music first, two new songs in every familiar run
 *   rewind    Rewind: throwbacks first, one new song per run
 *   world     Around the world: scenes they do not play (dj.ts finds them by genre's
 *             own artists), two in every familiar run
 */
import type { Track } from './ytmusic.ts';
import { artistKey, leadArtist } from './taste.ts';

export type DjKind = 'rotation' | 'throwback' | 'saved' | 'new' | 'deep';
export type DjStyle = 'mix' | 'comfort' | 'discover' | 'rewind' | 'world';
export const DJ_STYLES: { id: DjStyle; label: string; blurb: string }[] = [
  { id: 'mix', label: 'Everything', blurb: 'Your music, with new finds threaded through' },
  { id: 'comfort', label: 'Comfort', blurb: 'The songs you know, the odd new one' },
  { id: 'discover', label: 'Discover', blurb: 'New music first, close to your taste' },
  { id: 'rewind', label: 'Rewind', blurb: 'Songs you have not played in a while' },
  { id: 'world', label: 'Around the world', blurb: 'Scenes you have never played' },
];
/** New songs threaded into a familiar run of 4, by style; comfort's 1 is every other run. */
const BLEND: Record<DjStyle, number> = { mix: 1, comfort: 1, discover: 2, rewind: 1, world: 2 };
/** How each style leans, added to a kind's pull. */
const LEAN: Record<DjStyle, Partial<Record<DjKind, number>>> = {
  mix: {},
  comfort: { rotation: 0.5, saved: 0.3, throwback: 0.2, new: -0.8, deep: -0.4 },
  discover: { new: 1, deep: 0.7, rotation: -0.5, saved: -0.2 },
  rewind: { throwback: 1.4, saved: 0.2, new: -0.3 },
  world: { new: 1.3, deep: -2, rotation: -0.3 },
};
export const DJ_KINDS: DjKind[] = ['rotation', 'throwback', 'saved', 'new', 'deep'];
const FAMILIAR: ReadonlySet<DjKind> = new Set(['rotation', 'throwback', 'saved']);

export interface DjPlay { at: number; artist: string; title: string; secs: number; dur: number }
export interface DjLibrary {
  liked: Track[];
  playlists: { name: string; tracks: Track[] }[];
  recent: Track[];
  /** Songs from first-run onboarding: the listener's taste before any history. */
  seeds: Track[];
  /** Every play (recap.ts), newest last or in any order. */
  log: DjPlay[];
}
/** A song the listener has never played, found on the station of an artist they play. */
export interface DjFresh { t: Track; because: string; /** Around the world: the scene it is from. */ scene?: string }

export interface DjSong { t: Track; key: string; plays: number; recentPlays: number; last: number; liked: boolean; lists: string[] }
export interface DjSegment {
  kind: DjKind; title: string; line: string; tracks: Track[];
  /** The new songs threaded into a familiar run (djKey), judged as "new" when skipped. */
  fresh: string[];
}
export interface DjState {
  heard: Set<string>;
  skips: Record<DjKind, number>;
  done: Record<DjKind, number>;
  turn: number;
  last: DjKind[];
  style: DjStyle;
  /** Familiar runs so far, for comfort's every-other-run blend. */
  familiarRuns: number;
}

const DAY = 86_400_000;
export const RECENT_DAYS = 14;
export const THROWBACK_DAYS = 30;
export const SEGMENT = 4;

const fold = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
/** One song across its catalogue and YouTube copies: lead artist and title, spelling aside. */
export const djKey = (artist: string, title: string) => `${artistKey(artist)}|${fold(title)}`;
const counts = (p: DjPlay) => p.secs >= Math.min(30, (p.dur || 60) / 2);

export const newDjState = (style: DjStyle = 'mix'): DjState => ({
  heard: new Set(),
  skips: { rotation: 0, throwback: 0, saved: 0, new: 0, deep: 0 },
  done: { rotation: 0, throwback: 0, saved: 0, new: 0, deep: 0 },
  turn: 0,
  last: [],
  style,
  familiarRuns: 0,
});

/** Everything the listener has, one entry per song, with how and when it was played. */
export function indexLibrary(lib: DjLibrary, now = Date.now()): Map<string, DjSong> {
  const songs = new Map<string, DjSong>();
  const add = (t: Track, liked: boolean, list?: string) => {
    if (!t || !t.title || t.isPodcast || t.audioUrl) return;
    const key = djKey(t.artist, t.title);
    const s = songs.get(key) || { t, key, plays: 0, recentPlays: 0, last: 0, liked: false, lists: [] };
    if (liked) s.liked = true;
    if (list && !s.lists.includes(list)) s.lists.push(list);
    songs.set(key, s);
  };
  for (const t of lib.liked) add(t, true, 'Liked Songs');
  for (const p of lib.playlists) for (const t of p.tracks) add(t, false, p.name);
  for (const t of lib.recent) add(t, false);
  for (const t of lib.seeds) add(t, false);
  for (const p of lib.log) {
    if (!counts(p)) continue;
    const s = songs.get(djKey(p.artist, p.title));
    if (!s) continue;
    s.plays++;
    if (now - p.at <= RECENT_DAYS * DAY) s.recentPlays++;
    s.last = Math.max(s.last, p.at);
  }
  return songs;
}

/** The listener's artists: plays (recent ones twice), then saves. */
export function topArtists(songs: Map<string, DjSong>, n = 5): string[] {
  const by = new Map<string, { name: string; w: number }>();
  for (const s of songs.values()) {
    const k = artistKey(s.t.artist);
    const e = by.get(k) || { name: leadArtist(s.t.artist), w: 0 };
    e.w += s.plays + s.recentPlays + (s.liked ? 2 : 0) + s.lists.filter((l) => l !== 'Liked Songs').length;
    by.set(k, e);
  }
  return [...by.values()].sort((a, b) => b.w - a.w).slice(0, n).map((e) => e.name);
}

/** A run with no artist twice in a row, kept as close to `list`'s order as that allows. */
export function spread<T extends { artist: string }>(list: T[], n: number): T[] {
  const left = [...list], out: T[] = [];
  while (out.length < n && left.length) {
    const prev = out.length ? artistKey(out[out.length - 1].artist) : '';
    const i = left.findIndex((t) => artistKey(t.artist) !== prev);
    if (i < 0) break;
    out.push(left.splice(i, 1)[0]);
  }
  return out;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pick = <T,>(list: T[], turn: number) => list[turn % list.length];

/** The songs a kind would play now, best first, none heard this session. */
function candidates(kind: DjKind, songs: Map<string, DjSong>, fresh: DjFresh[], state: DjState, now: number): { t: Track; s?: DjSong; because?: string; scene?: string }[] {
  const unheard = [...songs.values()].filter((s) => !state.heard.has(s.key));
  const mine = new Set([...songs.values()].map((s) => artistKey(s.t.artist)));
  switch (kind) {
    case 'rotation':
      return unheard.filter((s) => s.recentPlays >= 2 || (s.recentPlays >= 1 && s.liked))
        .sort((a, b) => b.recentPlays - a.recentPlays || b.last - a.last).map((s) => ({ t: s.t, s }));
    case 'throwback':
      return unheard.filter((s) => s.plays >= 1 && s.last && now - s.last >= THROWBACK_DAYS * DAY)
        .sort((a, b) => b.plays - a.plays || a.last - b.last).map((s) => ({ t: s.t, s }));
    case 'saved':
      return unheard.filter((s) => (s.liked || s.lists.length) && s.plays <= 1)
        .sort((a, b) => b.lists.length - a.lists.length || Number(b.liked) - Number(a.liked)).map((s) => ({ t: s.t, s }));
    case 'new':
    case 'deep':
      return fresh.filter((f) => {
        const k = djKey(f.t.artist, f.t.title);
        if (state.heard.has(k) || songs.has(k)) return false;
        return (kind === 'deep') === mine.has(artistKey(f.t.artist));
      }).map((f) => ({ t: f.t, because: f.because, scene: f.scene }));
  }
}

/** What the DJ says to open a segment: the reason, with names in it. */
export function lineFor(kind: DjKind, first: { t: Track; s?: DjSong; because?: string; scene?: string }, turn: number, list?: string): { title: string; line: string } {
  const artist = leadArtist(first.t.artist), title = first.t.title;
  switch (kind) {
    case 'rotation':
      return { title: 'On repeat', line: pick([
        `You've had ${artist} on repeat lately. Let's start there.`,
        `Here's what you keep coming back to, starting with ${title}.`,
        `Your heavy rotation right now. ${artist}, take it away.`,
      ], turn) };
    case 'throwback': {
      const when = first.s?.last ? MONTHS[new Date(first.s.last).getMonth()] : '';
      return { title: 'Throwbacks', line: pick([
        when ? `Going back a little. You haven't played ${title} since ${when}.` : `Going back a little, with ${title}.`,
        `Remember this one? ${artist}, from a while back.`,
        `A few you used to play a lot. Starting with ${title}.`,
      ], turn) };
    }
    case 'saved': {
      const from = list || first.s?.lists[0] || 'your library';
      return { title: from === 'Liked Songs' ? 'From your Liked Songs' : `From ${from}`, line: pick([
        `You saved these and hardly played them. From ${from}, here's ${title}.`,
        `Some songs from ${from} that deserve more plays. ${artist} first.`,
        `Back into ${from}, for the ones you saved and forgot.`,
      ], turn) };
    }
    case 'new':
      if (first.scene) return { title: `Around the world · ${first.scene}`, line: pick([
        `Let's travel. ${artist}, from the ${first.scene} scene.`,
        `A new stamp in the passport: ${first.scene}. Here's ${artist}.`,
        `Somewhere you haven't been yet. ${first.scene}, with ${title}.`,
      ], turn) };
      return { title: 'New for you', line: pick([
        `Something new: ${artist}. It's here because you play ${first.because}.`,
        `You haven't heard this one yet. If you like ${first.because}, try ${artist}.`,
        `Let's find you something new. ${title}, by ${artist}.`,
      ], turn) };
    case 'deep':
      return { title: 'Deep cuts', line: pick([
        `More from ${artist}, songs you haven't saved yet.`,
        `You know ${artist}. Here's one you might have missed: ${title}.`,
        `Deeper into the artists you love, starting with ${artist}.`,
      ], turn) };
  }
}

/** How much the DJ wants a kind next: its base pull, what this session taught, and variety. */
export function kindWeight(kind: DjKind, state: DjState): number {
  const base: Record<DjKind, number> = { rotation: 1, throwback: 0.85, saved: 0.75, new: 0.9, deep: 0.7 };
  let w = base[kind] + (LEAN[state.style || 'mix'][kind] || 0) + 0.15 * state.done[kind] - 0.35 * state.skips[kind];
  const [a, b] = state.last;
  if (a === kind) w -= 2;                                  // never the same kind twice running
  if (b === kind) w -= 0.4;
  // Two familiar runs in a row: time for something new, and the other way round.
  const famRun = state.last.slice(0, 2).filter((k) => FAMILIAR.has(k)).length;
  if (state.last.length >= 2 && famRun === 2 && !FAMILIAR.has(kind)) w += 0.6;
  if (state.last.length >= 2 && famRun === 0 && FAMILIAR.has(kind)) w += 0.6;
  return w;
}

/**
 * The next segment of the set, or null when there is nothing left to play. Marks its
 * songs as heard. `avoid` leaves a kind out (Switch it up).
 */
export function nextSegment(songs: Map<string, DjSong>, fresh: DjFresh[], state: DjState, now = Date.now(), avoid?: DjKind): DjSegment | null {
  // The first segment opens with the listener's own music when there is any.
  const ranked = DJ_KINDS.filter((k) => k !== avoid)
    .map((k) => ({ k, w: kindWeight(k, state) + (state.turn === 0 && k === 'rotation' ? 1 : 0), c: candidates(k, songs, fresh, state, now) }))
    .filter((r) => r.c.length >= (FAMILIAR.has(r.k) ? 3 : 2))
    .sort((a, b) => b.w - a.w);
  const top = ranked[0];
  if (!top) return null;
  let pool = top.c;
  let list: string | undefined;
  if (top.k === 'saved') {
    // One playlist at a time, the one with the most waiting, so the line can name it.
    const tally = new Map<string, number>();
    for (const c of pool) for (const l of c.s?.lists || []) tally.set(l, (tally.get(l) || 0) + 1);
    list = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const inList = pool.filter((c) => c.s?.lists.includes(list!));
    if (inList.length >= 3) pool = inList;
  }
  // New music threaded through a familiar run: never only the library.
  const familiar = FAMILIAR.has(top.k);
  const style = state.style || 'mix';
  let want = familiar ? BLEND[style] : 0;
  if (familiar && style === 'comfort' && state.familiarRuns % 2 === 1) want = 0;
  const blend = want ? blendFor(songs, fresh, state, style, want) : [];
  const run = spread(pool.map((c) => ({ ...c, artist: c.t.artist })), SEGMENT - blend.length);
  if (!run.length) return null;
  const tracks = thread(run.map((c) => c.t), blend.map((b) => b.t));
  for (const t of tracks) state.heard.add(djKey(t.artist, t.title));
  let { title, line } = lineFor(top.k, run[0], state.turn, list);
  const placed = blend.filter((b) => tracks.includes(b.t));
  if (placed.length) {
    const b = placed[0];
    line += b.scene ? ` And a stop in ${b.scene} on the way, with ${leadArtist(b.t.artist)}.`
      : placed.length > 1 ? ` With two new ones in there, starting with ${leadArtist(b.t.artist)}.`
      : ` And a new one in there from ${leadArtist(b.t.artist)}.`;
  }
  if (familiar) state.familiarRuns++;
  state.turn++;
  state.last = [top.k, ...state.last].slice(0, 3);
  return { kind: top.k, title, line, tracks, fresh: placed.map((b) => djKey(b.t.artist, b.t.title)) };
}

/** New songs to thread into a familiar run: artists they do not play first, unless the style is a comfortable one. */
function blendFor(songs: Map<string, DjSong>, fresh: DjFresh[], state: DjState, style: DjStyle, n: number): DjFresh[] {
  const mine = new Set([...songs.values()].map((s) => artistKey(s.t.artist)));
  const open = fresh.filter((f) => { const k = djKey(f.t.artist, f.t.title); return !state.heard.has(k) && !songs.has(k); });
  const strange = open.filter((f) => !mine.has(artistKey(f.t.artist)));
  const known = open.filter((f) => mine.has(artistKey(f.t.artist)));
  const order = style === 'comfort' || style === 'rewind' ? [...known, ...strange] : [...strange, ...known];
  const out: DjFresh[] = [];
  for (const f of order) {
    if (out.length >= n) break;
    if (out.some((o) => artistKey(o.t.artist) === artistKey(f.t.artist))) continue;
    out.push(f);
  }
  return out;
}

/**
 * The new songs set into a run, spaced out (one: third; two: second and fourth), each
 * moved along where it would follow its own artist. One that cannot sit anywhere is left out.
 */
export function thread(run: Track[], extra: Track[]): Track[] {
  const out = [...run];
  const slots = extra.length === 1 ? [2] : [1, 3];
  extra.forEach((t, i) => {
    const ok = (at: number) => artistKey(out[at - 1]?.artist || '') !== artistKey(t.artist) && artistKey(out[at]?.artist || '') !== artistKey(t.artist);
    const want = Math.min(slots[i] ?? out.length, out.length);
    const at = [want, ...Array.from({ length: out.length + 1 }, (_, k) => k)].find((k) => ok(k));
    if (at !== undefined) out.splice(at, 0, t);
  });
  return out;
}

/** A song of a segment ended: played through, or skipped. The next choices follow. */
export function noteResult(state: DjState, kind: DjKind, skipped: boolean): void {
  if (skipped) state.skips[kind]++;
  else state.done[kind]++;
}
