import { pickSubs, subsUrl, type SubFile } from './openSubs.ts';

/**
 * English subtitles for anime, for the right episode and the right cut (owner,
 * 2026-12-29: "anime is in japanese, need to have english subtitles … matches
 * the speech, for instance Black Clover").
 *
 * Two things go wrong with anime that do not with other series:
 *  - Numbering. TMDB may keep a show as one long season (Black Clover 1x120)
 *    where the subtitle catalogue has seasons (3x18), or the other way round
 *    (Naruto Shippuden 5x20 is 1x109 there). TMDB's own "Seasons" episode group
 *    gives the seasons; the running number is the other way to ask.
 *  - Cuts. The files were timed to different copies (Japanese broadcast,
 *    streaming, the American TV cut), 9 to 16 seconds apart. So every English
 *    file goes to the player, which keeps the one as long as its video
 *    (public/frame-options.js, `alts`).
 */
export interface Slot { s: number; e: number }
export interface EpisodeRef { season_number: number; episode_number: number }
export interface EpisodeGroup { name?: string; type?: number; groups?: { order: number; name?: string; episodes: EpisodeRef[] }[] }

/** A season longer than any broadcast season: numbered as one run, not as aired. */
const LONG_SEASON = 30;
export const needsSeasons = (seasons: { season_number: number; episode_count: number }[]) =>
  seasons.some((x) => x.season_number > 0 && x.episode_count > LONG_SEASON);

/** The episode group that splits a show into seasons, from TMDB's list. Null when none does. */
export function seasonGroupId(list: { id: string; name?: string; type?: number; group_count?: number }[]): string | null {
  const fits = (list || []).filter((g) => (g.group_count || 0) > 1 && (/^seasons?$/i.test(g.name || '') || /tvdb/i.test(g.name || '')));
  return (fits.find((g) => /^seasons?$/i.test(g.name || '')) || fits[0])?.id || null;
}

/** Where TMDB's s×e sits in that group. */
export function slotIn(group: EpisodeGroup | null, s: number, e: number): Slot | null {
  for (const g of group?.groups || []) {
    if (!(g.order > 0)) continue;
    const i = g.episodes.findIndex((x) => x.season_number === s && x.episode_number === e);
    if (i >= 0) return { s: g.order, e: i + 1 };
  }
  return null;
}

/** The running number of s×e, counted over the seasons before it. */
export function runningNumber(seasons: { season_number: number; episode_count: number }[], s: number, e: number): number {
  return seasons.reduce((n, x) => (x.season_number > 0 && x.season_number < s ? n + x.episode_count : n), 0) + e;
}

/**
 * Does a file's own name say it is another episode? "S01E52" and "- 120 [720p]"
 * are read; a name with no number is believed.
 */
export function namesAnother(name: string, slots: Slot[], running: number): boolean {
  const m = /s(\d{1,2})[ ._-]*e(\d{1,4})/i.exec(name);
  if (m) return !slots.some((x) => x.s === +m[1] && x.e === +m[2]) && +m[2] !== running;
  const n = /(?:^|\s)-\s*0*(\d{1,4})(?:v\d)?(?=\s*[\s.[(_]|$)/i.exec(name);
  return !!n && +n[1] !== running && !slots.some((x) => x.e === +n[1]);
}

interface Raw { url?: unknown; lang?: unknown; subtitleFileName?: unknown; movieReleaseName?: unknown }
const fileName = (x: Raw) => String(x?.subtitleFileName || x?.movieReleaseName || '');

/** One file per language, with every English file that is for this episode as `alts`. */
export function pickAnimeSubs(answers: unknown[], slots: Slot[], running: number, prefer?: string | null): SubFile[] {
  const rows = answers.flatMap((a) => ((a as { subtitles?: Raw[] })?.subtitles || []))
    .filter((x) => !namesAnother(fileName(x), slots, running));
  const list = pickSubs({ subtitles: rows }, prefer);
  // English for the Japanese sound: a file made for the dub only when there is no other.
  const eng = rows.filter((x) => x.lang === 'eng');
  const plain = eng.filter((x) => !/\bdub(bed)?\b/i.test(fileName(x)));
  const alts = pickEach(plain.length ? plain : eng);
  return list.map((f) => (f.label === 'English' && alts.length ? { ...f, url: alts[0], alts } : f));
}
function pickEach(rows: Raw[]): string[] {
  const out: string[] = [];
  for (const r of rows) { const u = pickSubs({ subtitles: [r] })[0]?.url; if (u && !out.includes(u)) out.push(u); }
  return out.slice(0, 5);
}

async function json(url: string): Promise<unknown> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 9000);
  try { const r = await fetch(url, { signal: ctl.signal }); return r.ok ? await r.json() : null; } catch { return null; } finally { clearTimeout(t); }
}

const cache = new Map<string, Promise<SubFile[]>>();
/** `group` answers TMDB's season layout for the show, or null (services/tmdb.fetchSeasonGroup). */
export function fetchAnimeSubs(imdb: string | null, seasons: { season_number: number; episode_count: number }[], s: number, e: number,
  group: () => Promise<EpisodeGroup | null>, prefer?: string | null): Promise<SubFile[]> {
  if (!subsUrl(imdb, 'tv', s, e)) return Promise.resolve([]);
  const key = `${imdb}:${s}:${e}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const p = (async () => {
    const running = runningNumber(seasons, s, e);
    const mapped = needsSeasons(seasons) ? slotIn(await group().catch(() => null), s, e) : null;
    // With a season layout, TMDB's own s×e is some other episode in the catalogue: not asked for.
    const slots: Slot[] = [mapped || { s, e }];
    if (!slots.some((x) => x.s === 1 && x.e === running)) slots.push({ s: 1, e: running });
    const answers = await Promise.all(slots.map((x) => json(subsUrl(imdb, 'tv', x.s, x.e)!)));
    return pickAnimeSubs(answers, slots, running, prefer);
  })();
  cache.set(key, p);
  p.then((l) => { if (!l.length) cache.delete(key); }, () => cache.delete(key));
  return p;
}
