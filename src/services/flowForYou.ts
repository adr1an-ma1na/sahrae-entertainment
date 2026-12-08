/**
 * Flow › For You, the parts that reach out (flowForYouCore.ts decides): recommendations
 * for each seed from TMDB, and the titles the viewer turned down, kept on this device.
 */
import { fetchDiscover, fetchRecommendations, fetchTrending, type MediaItem } from './tmdb';
import { SCREEN_GENRES } from './tasteProfileCore';
import { coldStart, emptyNotForMe, pickSeeds, rankForYou, turnDown, type FyItem, type FyPick, type NotForMe } from './flowForYouCore';
import type { WatchProgress } from '../hooks/useWatchProgress';

const KEY = 'sahrae.flow.notforme.v1';

export function readNotForMe(): NotForMe {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && v.ids && v.genres ? v : emptyNotForMe(); } catch { return emptyNotForMe(); }
}
export function markNotForMe(item: FyItem): void {
  try { localStorage.setItem(KEY, JSON.stringify(turnDown(readNotForMe(), item))); } catch { /* this visit only */ }
}

const asFy = (m: MediaItem, type: 'movie' | 'tv'): FyItem => ({ ...m, type: m.media_type || type });

/** The For You channel for this viewer, best first. */
export async function buildForYou(
  progress: WatchProgress[],
  myList: MediaItem[],
  liked: { id: number; name: string; weight: number }[],
): Promise<FyPick[]> {
  const notForMe = readNotForMe();
  const exclude = new Set<number>([...progress.map((p) => p.mediaId), ...myList.map((m) => m.id)]);
  const seeds = pickSeeds(progress, myList);
  const likedW: Record<number, number> = {};
  for (const g of liked) likedW[g.id] = g.weight;
  if (seeds.length) {
    const recs = await Promise.all(seeds.map((s) => fetchRecommendations(s.id, s.type).then((l) => l.map((m) => asFy(m, s.type))).catch(() => [] as FyItem[])));
    const ranked = rankForYou(seeds, recs, { exclude, notForMe, liked: likedW });
    if (ranked.length >= 4) return ranked;
  }
  // Too little history: the viewer's favourite genre, or what is popular.
  const top = liked[0];
  const list = top
    ? await fetchDiscover('movie', 1, top.id).catch(() => [] as MediaItem[])
    : await fetchTrending('movie').catch(() => [] as MediaItem[]);
  return coldStart(list.map((m) => asFy(m, 'movie')), top ? (SCREEN_GENRES[top.id] || top.name) : null, { exclude, notForMe });
}
