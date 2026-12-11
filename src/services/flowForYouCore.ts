/**
 * Flow Channels › For You (owner, 2026-12-08: "build the For You flow channel"). The other
 * channels are a genre's popular films shuffled: the same for everyone, and a trailer led
 * nowhere. For You is the viewer's own channel, and every trailer is a decision:
 *
 *   Watch now      opens the title
 *   My List        keeps it for later
 *   Not for me     skips it at once, never shows it again, and its genres come round less
 *
 * What it plays: titles recommended from what the viewer watched lately and saved to My
 * List (TMDB recommendations), each with the title it came from ("Because you watched
 * Dune"); titles found from several of their titles first; nothing they have watched,
 * saved, or turned down. With no history yet, their favourite genres, then what is popular.
 * Pure; flow-check.mjs.
 */

export interface FySeed { id: number; type: 'movie' | 'tv'; title: string; at: number }
export interface FyItem { id: number; type: 'movie' | 'tv'; title?: string; name?: string; genre_ids?: number[]; vote_average?: number; vote_count?: number; backdrop_path?: string | null; poster_path?: string | null }
export interface FyPick { item: FyItem; type: 'movie' | 'tv'; because: string; score: number }
/** Turned down: the titles, when, and how often each genre was turned down. */
export interface NotForMe { ids: Record<string, number>; genres: Record<string, number> }

export const FY_SEEDS = 5;
export const FY_LENGTH = 12;
export const emptyNotForMe = (): NotForMe => ({ ids: {}, genres: {} });

/**
 * The titles to recommend from: the latest watched (one per title, newest first), then My
 * List, five at most, so one binge does not fill the channel.
 */
export function pickSeeds(
  watched: { mediaId: number; mediaType: 'movie' | 'tv'; timestamp: number; removed?: boolean; item: { title?: string; name?: string } }[],
  myList: { id: number; media_type?: 'movie' | 'tv'; title?: string; name?: string }[],
  n = FY_SEEDS,
): FySeed[] {
  const seen = new Set<string>();
  const fresh = (type: string, id: number) => { const k = `${type}:${id}`; if (seen.has(k)) return false; seen.add(k); return true; };
  const history: FySeed[] = [...watched].filter((w) => !w.removed).sort((a, b) => b.timestamp - a.timestamp)
    .filter((w) => fresh(w.mediaType, w.mediaId))
    .map((w) => ({ id: w.mediaId, type: w.mediaType, title: w.item.title || w.item.name || '', at: w.timestamp }));
  // My List gets two places when titles are saved, and whatever history leaves.
  const listSlots = Math.min(myList.length, n, Math.max(2, n - history.length));
  const out = history.slice(0, n - listSlots);
  for (const m of myList) {
    if (out.length >= n) break;
    const type = m.media_type || 'movie';
    if (out.some((s) => s.id === m.id && s.type === type)) continue;
    out.push({ id: m.id, type, title: m.title || m.name || '', at: 0 });
  }
  return out;
}

/** Turning a title down: it is gone for good, and each of its genres counts once against. */
export function turnDown(store: NotForMe, item: FyItem, now = Date.now()): NotForMe {
  const next: NotForMe = { ids: { ...store.ids, [String(item.id)]: now }, genres: { ...store.genres } };
  for (const g of item.genre_ids || []) next.genres[String(g)] = (next.genres[String(g)] || 0) + 1;
  // Keep the last 300 turned down.
  const keys = Object.keys(next.ids).sort((a, b) => next.ids[b] - next.ids[a]);
  for (const k of keys.slice(300)) delete next.ids[k];
  return next;
}

/**
 * The channel: recommendations from every seed, merged and ranked, each with its reason.
 * `recs` holds each seed's recommendations in TMDB's order. `exclude`: watched and saved.
 * `liked`: genre weights from the viewer's taste (tasteProfileCore.screenTaste).
 */
export function rankForYou(
  seeds: FySeed[],
  recs: FyItem[][],
  opts: { exclude?: Set<number>; notForMe?: NotForMe; liked?: Record<number, number> } = {},
  n = FY_LENGTH,
): FyPick[] {
  const exclude = opts.exclude || new Set<number>();
  const nfm = opts.notForMe || emptyNotForMe();
  const liked = opts.liked || {};
  const by = new Map<number, { item: FyItem; type: 'movie' | 'tv'; from: string[]; best: number }>();
  recs.forEach((list, s) => {
    const seed = seeds[s];
    if (!seed) return;
    list.forEach((item, i) => {
      if (!item || exclude.has(item.id) || nfm.ids[String(item.id)] || seeds.some((x) => x.id === item.id)) return;
      if (!item.backdrop_path && !item.poster_path) return;
      const e = by.get(item.id) || { item, type: item.type || seed.type, from: [], best: 99 };
      if (!e.from.includes(seed.title)) e.from.push(seed.title);
      e.best = Math.min(e.best, i);
      by.set(item.id, e);
    });
  });
  const picks: FyPick[] = [...by.values()].map((e) => {
    const g = e.item.genre_ids || [];
    let score = (e.from.length - 1) * 3            // found from several of their titles
      + (20 - Math.min(20, e.best)) * 0.15           // high in a seed's own list
      + (e.item.vote_average || 0) * 0.35
      + Math.min(1, Math.log10(1 + (e.item.vote_count || 0)) / 4);
    for (const id of g) score += (liked[id] || 0) * 1.2 - (nfm.genres[String(id)] || 0) * 0.8;
    const because = e.from.length > 1 ? `More like ${e.from[0]} and ${e.from[1]}` : `More like ${e.from[0]}`; // a seed may be only in My List, never watched (QA)
    return { item: e.item, type: e.type, because, score };
  });
  picks.sort((a, b) => b.score - a.score);
  // Not every trailer from the same title in a row: no reason twice running while there is a choice.
  const out: FyPick[] = [];
  const left = [...picks];
  while (out.length < n && left.length) {
    const prev = out[out.length - 1]?.because;
    const i = left.findIndex((p) => p.because !== prev);
    out.push(left.splice(i < 0 ? 0 : i, 1)[0]);
  }
  return out;
}

/** With no history: titles in the viewer's genres, or what is popular, said plainly. */
export function coldStart(items: FyItem[], genreName: string | null, opts: { exclude?: Set<number>; notForMe?: NotForMe } = {}, n = FY_LENGTH): FyPick[] {
  const nfm = opts.notForMe || emptyNotForMe();
  return items
    .filter((m) => m && !(opts.exclude?.has(m.id)) && !nfm.ids[String(m.id)] && (m.backdrop_path || m.poster_path))
    .slice(0, n)
    .map((item, i) => ({ item, type: item.type || 'movie', because: genreName ? `Because you like ${genreName}` : 'Popular this week, while we learn your taste', score: n - i }));
}
