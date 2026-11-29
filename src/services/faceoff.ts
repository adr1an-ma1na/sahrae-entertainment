import type { MediaItem } from './tmdb';

/**
 * Face-off: four strong titles, two at a time, and the viewer picks the one they would
 * rather watch until one is left (owner, 2026-11-29: viewers stuck choosing among too
 * much good content, "so they feel they selected despite the guide").
 *
 * The guide narrows it to four that fit the time and mood the viewer set; the viewer
 * makes every choice. Three taps, never more: 1 v 2, 3 v 4, then the two winners.
 * Pure apart from the device store; tested in faceoff-check.mjs.
 */
export const CONTENDERS = 4;
/** A title passed over is not offered again for this long, so the next face-off is fresh. */
export const REST_DAYS = 14;
const KEY = 'sahrae.faceoff.v1';

type Seen = Record<string, number>;

/**
 * The four: well rated, with a picture to show, not passed over lately, and spread across
 * genres (no two with the same first genre while there is a choice), best rated first.
 */
export function pickContenders(items: MediaItem[], seen: Seen = {}, now = Date.now(), n = CONTENDERS): MediaItem[] {
  const rest = REST_DAYS * 86_400_000;
  const resting = (id: number) => { const at = seen[String(id)]; return typeof at === 'number' && now - at < rest; };
  const fit = items.filter((m) => m && m.backdrop_path && (m.vote_average ?? 0) >= 6.5 && !resting(m.id));
  const sorted = [...fit].sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0));
  const out: MediaItem[] = [];
  const genres = new Set<number>();
  for (const m of sorted) {
    if (out.length >= n) break;
    const g = m.genre_ids?.[0];
    if (g !== undefined && genres.has(g)) continue;
    out.push(m);
    if (g !== undefined) genres.add(g);
  }
  // Fewer genres than places: fill with the best of the rest.
  for (const m of sorted) { if (out.length >= n) break; if (!out.includes(m)) out.push(m); }
  return out;
}

/**
 * The pair to choose between now, given the winners so far: [0,1], then [2,3], then the
 * two winners. Null when the face-off is decided (or there is nothing to choose).
 */
export function nextPair(contenders: MediaItem[], winners: MediaItem[]): [MediaItem, MediaItem] | null {
  if (contenders.length < 2) return null;
  if (contenders.length < 4) {
    // Two or three: a single round, then the winner against the third.
    if (winners.length === 0) return [contenders[0], contenders[1]];
    if (winners.length === 1 && contenders[2]) return [winners[0], contenders[2]];
    return null;
  }
  if (winners.length === 0) return [contenders[0], contenders[1]];
  if (winners.length === 1) return [contenders[2], contenders[3]];
  if (winners.length === 2) return [winners[0], winners[1]];
  return null;
}

/** How many choices this face-off takes in all (for "Round 2 of 3"). */
export const roundsFor = (contenders: MediaItem[]) => (contenders.length >= 4 ? 3 : Math.max(0, contenders.length - 1));

/** The pick: the last winner, once there is no pair left. */
export function champion(contenders: MediaItem[], winners: MediaItem[]): MediaItem | null {
  return nextPair(contenders, winners) === null && winners.length ? winners[winners.length - 1] : contenders.length === 1 ? contenders[0] : null;
}

export function readSeen(): Seen {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Seen; } catch { return {}; }
}
/** Remember the titles passed over (not the pick), so they rest a while. */
export function notePassedOver(ids: number[], now = Date.now()): void {
  try {
    const s = readSeen();
    ids.forEach((id) => { s[String(id)] = now; });
    // Keep the last 200.
    const keys = Object.keys(s).sort((a, b) => s[b] - s[a]).slice(200);
    keys.forEach((k) => delete s[k]);
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch { /* this visit only */ }
}
