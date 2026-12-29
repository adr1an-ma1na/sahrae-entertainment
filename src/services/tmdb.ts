import { isDataSaver } from './dataSaver.ts';
import { httpFetch } from './http.ts';
import { screenPixels } from './deviceTier.ts';
const API_KEY = 'f1a823e739bfce21511a8e2f8e42befc';
import { seasonGroupId, type EpisodeGroup } from './animeSubs.ts';
const BASE_URL = 'https://api.themoviedb.org/3';

/**
 * Every TMDB request goes through here, so none of them can hang.
 *
 * Each of the calls below used a bare fetch(), which has no timeout and no
 * retry: a stalled connection waited forever and one dropped packet was
 * permanent. That is what produced "Network Error — we had trouble connecting
 * to the movie database" across the whole app.
 *
 * The timeout and retry policy now lives in services/http.ts, shared with the
 * other remote services that had the identical fault.
 */
export const tmdbFetch = (url: string, init?: RequestInit): Promise<Response> =>
  httpFetch(url, init);

export interface Genre {
  id: number;
  name: string;
}

export interface Cast {
  id: number;
  name: string;
  character: string;
  profile_path: string | null;
}

export interface Crew {
  id: number;
  name: string;
  job: string;
}

export interface Video {
  id: string;
  key: string;
  name: string;
  site: string;
  type: string;
  iso_639_1?: string;
}

export interface MediaItem {
  id: number;
  title?: string;
  name?: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  media_type?: 'movie' | 'tv';
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  genre_ids?: number[];
}

export interface Season {
  id: number;
  name: string;
  season_number: number;
  episode_count: number;
}

export interface Episode {
  id: number;
  name: string;
  overview: string;
  air_date: string;
  episode_number: number;
  season_number: number;
  still_path?: string | null;
  runtime?: number;
}

export interface SeasonDetails {
  _id: string;
  id: number;
  name: string;
  overview: string;
  poster_path: string | null;
  season_number: number;
  episodes: Episode[];
}

export interface MediaDetails extends MediaItem {
  credits?: {
    cast: Cast[];
    crew: Crew[];
  };
  videos?: {
    results: Video[];
  };
  genres?: Genre[];
  /** ISO 639-1, e.g. "ja": marks the Original audio track in the player. */
  original_language?: string;
  /** Films carry it here; series only under external_ids. Finds Sahrae's own subtitles. */
  imdb_id?: string | null;
  external_ids?: { imdb_id?: string | null };
  origin_country?: string[];
  /** TMDB keywords (tv: results, movie: keywords); "anime" is 210024 (services/animeProviders.ts). */
  keywords?: { results?: { id: number; name: string }[]; keywords?: { id: number; name: string }[] };
  runtime?: number;
  episode_run_time?: number[];
  seasons?: Season[];
  streams?: { name: string; url: string; type: 'iframe' | 'm3u8' }[];
  next_episode_to_air?: Episode | null;
  last_episode_to_air?: Episode | null;
  status?: string;
  tagline?: string;
  release_dates?: { results: { iso_3166_1: string; release_dates: { certification: string }[] }[] };
  content_ratings?: { results: { iso_3166_1: string; rating: string }[] };
}

/** The age rating (PG-13, TV-MA), from the US listing, which nearly every title has. */
export function certificationOf(d: MediaDetails): string {
  const films = d.release_dates?.results?.find((r) => r.iso_3166_1 === 'US')?.release_dates || [];
  return films.map((x) => x.certification).find(Boolean)
    || d.content_ratings?.results?.find((r) => r.iso_3166_1 === 'US')?.rating
    || '';
}

// ── Title logos ──────────────────────────────────────────────────────────────
const LOGO_KEY = 'sahrae.titleLogos.v1';
let logos: Record<string, string> | null = null;
const logoStore = (): Record<string, string> => {
  if (logos) return logos;
  try { logos = JSON.parse(localStorage.getItem(LOGO_KEY) || '{}') as Record<string, string>; } catch { logos = {}; }
  return logos!;
};
const logoRequests = new Map<string, Promise<string>>();

type ImageList = { logos?: { file_path: string; iso_639_1: string | null; vote_average: number }[]; posters?: { file_path: string; iso_639_1: string | null; vote_average: number }[] };
const imageLists = new Map<string, Promise<ImageList>>();
/** A title's image list, asked for once a session however many parts of the page want it. */
function imagesOf(id: number, type: 'movie' | 'tv'): Promise<ImageList> {
  const key = `${type}-${id}`;
  let job = imageLists.get(key);
  if (!job) {
    job = tmdbFetch(`${BASE_URL}/${type}/${id}/images?api_key=${API_KEY}&include_image_language=en,null`).then((r) => r.json() as Promise<ImageList>);
    job.catch(() => imageLists.delete(key));
    imageLists.set(key, job);
  }
  return job;
}

// ── Text-free posters ────────────────────────────────────────────────────────
// The phone's showcase card puts the title's own logo on its poster, so it wants
// the poster without the title printed on it (TMDB files these with no language);
// over a poster that has one, the name showed twice.
const CLEAN_KEY = 'sahrae.cleanPosters.v1';
let cleans: Record<string, string> | null = null;
const cleanStore = (): Record<string, string> => {
  if (cleans) return cleans;
  try { cleans = JSON.parse(localStorage.getItem(CLEAN_KEY) || '{}') as Record<string, string>; } catch { cleans = {}; }
  return cleans!;
};
/** A text-free poster path already found: a path, '' for "none", undefined if never looked. */
export const knownCleanPoster = (id: number, type: 'movie' | 'tv'): string | undefined => cleanStore()[`${type}-${id}`];
export async function fetchCleanPoster(id: number, type: 'movie' | 'tv'): Promise<string> {
  const key = `${type}-${id}`;
  const known = cleanStore()[key];
  if (known !== undefined) return known;
  try {
    const j = await imagesOf(id, type);
    const best = (j.posters || []).filter((p) => p.iso_639_1 === null).sort((a, b) => b.vote_average - a.vote_average)[0];
    const store = cleanStore();
    store[key] = best?.file_path || '';
    const keys = Object.keys(store);
    if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete store[k];
    try { localStorage.setItem(CLEAN_KEY, JSON.stringify(store)); } catch { /* storage full: this session still has it */ }
    return store[key];
  } catch {
    return '';
  }
}

/** A logo already found on this device: a URL, '' for "none suitable", undefined if never looked. */
export const knownTitleLogo = (id: number, type: 'movie' | 'tv'): string | undefined => logoStore()[`${type}-${id}`];

/** A black logo disappears on dark artwork. Assumed fine if the pixels cannot be read. */
function logoReads(url: string): Promise<boolean> {
  return new Promise((done) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => done(true);
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 48; c.height = 24;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) { done(true); return; }
        ctx.drawImage(img, 0, 0, 48, 24);
        const { data } = ctx.getImageData(0, 0, 48, 24);
        let sum = 0, n = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) { sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; n++; }
        done(!n || sum / n > 55);
      } catch { done(true); }
    };
    // Its own cache entry: the same picture already shown by a plain <img> is cached without
    // the cross-origin header, and reading that copy failed (QA: CORS errors, and dark logos
    // let through on dark artwork).
    img.src = url + (url.includes('?') ? '&' : '?') + 'cors=1';
  });
}

/** The title's English logo, or '' when it has none that reads on dark artwork. */
export function fetchTitleLogo(id: number, type: 'movie' | 'tv'): Promise<string> {
  const key = `${type}-${id}`;
  const known = logoStore()[key];
  if (known !== undefined) return Promise.resolve(known);
  const running = logoRequests.get(key);
  if (running) return running;
  const job = (async () => {
    try {
      const j = await imagesOf(id, type);
      const ranked = (j.logos || []).filter((l) => l.iso_639_1 === 'en').sort((a, b) => b.vote_average - a.vote_average).slice(0, 3);
      let found = '';
      for (const l of ranked) {
        const url = `https://image.tmdb.org/t/p/w500${l.file_path}`;
        if (await logoReads(url)) { found = url; break; }
      }
      logoStore()[key] = found;
      try { localStorage.setItem(LOGO_KEY, JSON.stringify(logoStore())); } catch { /* storage full: this session still has it */ }
      return found;
    } catch {
      return '';
    } finally {
      logoRequests.delete(key);
    }
  })();
  logoRequests.set(key, job);
  return job;
}

export const fetchTrending = async (type: 'movie' | 'tv' = 'movie'): Promise<MediaItem[]> => {
  const res = await tmdbFetch(`${BASE_URL}/trending/${type}/week?api_key=${API_KEY}&language=en-US`);
  const data = await res.json();
  return data.results.map((item: any) => ({ ...item, media_type: type }));
};

export const fetchSeasonDetails = async (tvId: number, seasonNumber: number): Promise<SeasonDetails> => {
  const res = await tmdbFetch(`${BASE_URL}/tv/${tvId}/season/${seasonNumber}?api_key=${API_KEY}&language=en-US`);
  return await res.json();
};

/** How TMDB's viewers split a long-running show into seasons (services/animeSubs). */
export const fetchSeasonGroup = async (tvId: number): Promise<EpisodeGroup | null> => {
  const list = await (await tmdbFetch(`${BASE_URL}/tv/${tvId}/episode_groups?api_key=${API_KEY}`)).json();
  const id = seasonGroupId(list?.results || []);
  return id ? await (await tmdbFetch(`${BASE_URL}/tv/episode_group/${id}?api_key=${API_KEY}`)).json() : null;
};

// The search box offers "Films, series, actors": a person found brings their work (QA,
// 2026-12-10: "Cillian Murphy" found nothing, people were dropped from the results).
// When the best match is a person, page 1 is their best-known films and series, then
// any titles matching the words; other people add the three titles they are known for.
export const searchMedia = async (query: string, page: number = 1): Promise<{results: MediaItem[], totalPages: number}> => {
  const res = await tmdbFetch(`${BASE_URL}/search/multi?api_key=${API_KEY}&query=${encodeURIComponent(query)}&language=en-US&include_adult=false&page=${page}`);
  const data = await res.json();
  const all: any[] = Array.isArray(data.results) ? data.results : [];
  const isTitle = (item: any) => item && (item.media_type === 'movie' || item.media_type === 'tv');
  const out: any[] = [];
  const seen = new Set<string>();
  const add = (item: any, type?: string) => {
    const t = { ...item, media_type: item.media_type || type };
    if (!isTitle(t) || !t.poster_path) return;
    const k = t.media_type + ':' + t.id;
    if (!seen.has(k)) { seen.add(k); out.push(t); }
  };
  const lead = all[0];
  if (page === 1 && lead?.media_type === 'person') {
    try {
      const cr = await (await tmdbFetch(`${BASE_URL}/person/${lead.id}/combined_credits?api_key=${API_KEY}&language=en-US`)).json();
      const directing = lead.known_for_department === 'Directing';
      const work: any[] = directing ? (cr.crew || []).filter((c: any) => c.job === 'Director') : (cr.cast || []);
      // Talk shows and award nights are not their work.
      work.filter((w) => !(w.media_type === 'tv' && (w.genre_ids || []).some((g: number) => g === 10767 || g === 10763)))
        .sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0)).slice(0, 20).forEach((w) => add(w));
    } catch { /* fall back to what the search itself knows */ }
  }
  for (const item of all) {
    if (isTitle(item)) add(item);
    else if (item.media_type === 'person') (item.known_for || []).forEach((k: any) => add(k));
  }
  return { results: out, totalPages: data.total_pages };
};

export const fetchGenres = async (type: 'movie' | 'tv' = 'movie'): Promise<Genre[]> => {
  const cacheKey = `sahrae_tmdb_genres_${type}`;
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      // Valid for 7 days
      if (Date.now() - parsed.timestamp < 7 * 24 * 60 * 60 * 1000) {
        return parsed.data;
      }
    }
  } catch (e) {
    console.error('Error reading genres cache', e);
  }

  const res = await tmdbFetch(`${BASE_URL}/genre/${type}/list?api_key=${API_KEY}&language=en-US`);
  const data = await res.json();
  const result = data.genres;

  try {
    localStorage.setItem(cacheKey, JSON.stringify({ timestamp: Date.now(), data: result }));
  } catch (e) {
    console.error('Error saving genres cache', e);
  }

  return result;
};

/**
 * Minimum votes required before a title may appear in a rating-sorted shelf.
 *
 * Sorting by `vote_average.desc` with no floor returns films with a single
 * 10/10 vote, which is why the "Award-Winning Dramas" rail was 20 titles nobody
 * has heard of, every one of them showing a perfect score. TMDB's own "top
 * rated" lists apply a vote floor for exactly this reason.
 */
const MIN_VOTES_FOR_RATING_SORT = 300;

export const fetchDiscover = async (type: 'movie' | 'tv' = 'movie', page: number = 1, genreId?: number, sortBy: string = 'popularity.desc', year?: string): Promise<MediaItem[]> => {
  // Series sort by first air date and have no box office (QA: film-only sorts sent for TV).
  if (type === 'tv') sortBy = sortBy.replace('primary_release_date', 'first_air_date').replace(/^revenue\./, 'popularity.');
  const genreParam = genreId ? `&with_genres=${genreId}` : '';
  const sortParam = `&sort_by=${sortBy}`;
  const yearParam = year ? (type === 'movie' ? `&primary_release_year=${year}` : `&first_air_date_year=${year}`) : '';
  // Only rating sorts need the floor; popularity/date sorts are already sane and
  // a floor there would needlessly hide new releases.
  const voteFloorParam = sortBy.startsWith('vote_average')
    ? `&vote_count.gte=${MIN_VOTES_FOR_RATING_SORT}`
    : '';
  // Newest means out already (QA, 2026-12-10: "100 Years (2099)" and Avatar 5 led the list),
  // and something people have watched, not a placeholder page.
  const today = new Date().toISOString().slice(0, 10);
  const newestParam = /release_date|air_date/.test(sortBy)
    ? (type === 'movie' ? `&primary_release_date.lte=${today}` : `&first_air_date.lte=${today}`) + '&vote_count.gte=10'
    : '';
  const res = await tmdbFetch(`${BASE_URL}/discover/${type}?api_key=${API_KEY}&language=en-US&include_adult=false&page=${page}${genreParam}${sortParam}${yearParam}${voteFloorParam}${newestParam}`);
  if (!res.ok) throw new Error(`TMDB discover failed: ${res.status}`);
  const data = await res.json();
  return Array.isArray(data.results)
    ? data.results.map((item: any) => ({ ...item, media_type: type }))
    : [];
};

/** Discover with any TMDB parameters (time-and-mood picks, local rows). */
export const discoverWith = async (type: 'movie' | 'tv', params: Record<string, string>): Promise<MediaItem[]> => {
  const q = new URLSearchParams({ api_key: API_KEY, language: 'en-US', ...params });
  const res = await tmdbFetch(`${BASE_URL}/discover/${type}?${q}`);
  if (!res.ok) throw new Error(`TMDB discover failed: ${res.status}`);
  const data = await res.json();
  return Array.isArray(data.results) ? data.results.map((item: any) => ({ ...item, media_type: type })) : [];
};

const DETAILS_KEY_PREFIX = 'sahrae_tmdb_details_';
/** Hard cap on cached title blobs. Each is ~10-40 KB with credits and videos. */
const MAX_CACHED_DETAILS = 100;
/** The keys gained a "v2-" in front, and the clean-up below stopped seeing them: the cache grew without end and filled the device (2026-11-11). */
const isDetailsKey = (k: string) => k.startsWith(DETAILS_KEY_PREFIX) || k.startsWith('v2-' + DETAILS_KEY_PREFIX);

/**
 * Write a title blob to the details cache, evicting the oldest entries when the
 * cap or the storage quota is reached.
 *
 * Why this is not just a try/catch: localStorage is a single ~5 MB bucket shared
 * by EVERYTHING this app persists. Caching one blob per title viewed, with no
 * eviction, meant a browsing session eventually filled it — and once full, every
 * other `setItem` in the app starts throwing too. Watch progress, My List and
 * the auth session would silently stop saving, with the only remedy a "clear
 * cache" button in Settings that a user has no reason to look for. Bounding the
 * cache keeps the failure contained to what is genuinely disposable.
 */
function writeDetailsCache(key: string, payload: { timestamp: number; data: unknown }): void {
  const serialized = JSON.stringify(payload);
  try {
    evictOldestDetails(MAX_CACHED_DETAILS - 1);
    localStorage.setItem(key, serialized);
  } catch {
    // Quota hit even after trimming (other data may dominate). Drop to a small
    // working set and try once more; if it still fails the cache is simply
    // skipped — the value is a cache, never the source of truth.
    try {
      evictOldestDetails(40);
      localStorage.setItem(key, serialized);
    } catch {
      /* cache unavailable — fetches still work, just uncached */
    }
  }
}

/** Trim the details cache down to at most `keep` entries, oldest evicted first. */
function evictOldestDetails(keep: number): void {
  const entries: { key: string; timestamp: number }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !isDetailsKey(k)) continue;
    let timestamp = 0;
    try {
      timestamp = JSON.parse(localStorage.getItem(k) || '{}').timestamp || 0;
    } catch {
      /* unparseable entry — timestamp 0 sends it to the front of the queue */
    }
    entries.push({ key: k, timestamp });
  }
  if (entries.length <= keep) return;
  entries.sort((a, b) => a.timestamp - b.timestamp);
  for (const e of entries.slice(0, entries.length - keep)) {
    try {
      localStorage.removeItem(e.key);
    } catch {
      /* ignore */
    }
  }
}

export const fetchMediaDetails = async (id: number, type: 'movie' | 'tv' = 'movie'): Promise<MediaDetails> => {
  const cacheKey = `v2-sahrae_tmdb_details_${type}_${id}`;
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      // Valid for 3 days
      if (Date.now() - parsed.timestamp < 3 * 24 * 60 * 60 * 1000) {
        return parsed.data;
      }
    }
  } catch (e) {
    console.error('Error reading media details cache', e);
  }

  const res = await tmdbFetch(`${BASE_URL}/${type}/${id}?api_key=${API_KEY}&append_to_response=credits,videos,release_dates,content_ratings,keywords,external_ids&language=en-US&include_video_language=en,null`);
  const data = await res.json();
  const result = { ...data, media_type: type };

  writeDetailsCache(cacheKey, { timestamp: Date.now(), data: result });

  return result;
};

export const fetchRecommendations = async (id: number, type: 'movie' | 'tv' = 'movie'): Promise<MediaItem[]> => {
  const res = await tmdbFetch(`${BASE_URL}/${type}/${id}/recommendations?api_key=${API_KEY}&language=en-US&page=1`);
  const data = await res.json();
  return data.results.map((item: any) => ({ ...item, media_type: type }));
};

export const fetchSimilar = async (id: number, type: 'movie' | 'tv' = 'movie'): Promise<MediaItem[]> => {
  const res = await tmdbFetch(`${BASE_URL}/${type}/${id}/similar?api_key=${API_KEY}&language=en-US&page=1`);
  const data = await res.json();
  return data.results.map((item: any) => ({ ...item, media_type: type }));
};

/**
 * Inline 2:3 poster placeholder.
 *
 * This used to point at via.placeholder.com, which no longer serves images — so
 * every title with a missing poster produced a broken image plus a hanging
 * request to a third party that also learned how often our users hit gaps. A
 * data URI renders instantly, offline, and tells nobody anything.
 */
const POSTER_PLACEHOLDER =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750" viewBox="0 0 500 750">
      <rect width="500" height="750" fill="#18181b"/>
      <path d="M250 330a34 34 0 1 0 0-68 34 34 0 0 0 0 68Zm-95 130 62-78 44 52 34-38 50 64Z" fill="#3f3f46"/>
      <text x="250" y="560" fill="#52525b" font-family="system-ui,sans-serif" font-size="28" text-anchor="middle">No artwork</text>
    </svg>`,
  );

export type TmdbImageSize = 'w500' | 'original' | 'w1280' | 'w780' | 'w342' | 'w185' | 'w300';

/** How wide each named size actually is, in pixels. `original` is unbounded. */
const SIZE_PX: Record<TmdbImageSize, number> = {
  w185: 185, w300: 300, w342: 342, w500: 500, w780: 780, w1280: 1280, original: 4096,
};

/**
 * Never ask for artwork wider than the screen can show.
 *
 * A full-bleed backdrop is the one image asked for at `original`: up to 3840 px
 * and ~60 MB decoded, on phones whose screens are 720 px wide. Capping it at
 * the screen's own pixel width is invisible — the image still fills the display
 * edge to edge — and it is what stopped a 3 GB phone killing its own renderer.
 *
 * Smaller sizes are left exactly as asked. A poster requested at w500 is being
 * drawn on a card a couple of hundred pixels wide, so it is already modest, and
 * second-guessing it would cost visible sharpness for very little memory.
 */
export const getImageUrl = (path: string | null, size: TmdbImageSize = 'w500', opts: { tall?: boolean } = {}) => {
  if (!path) return POSTER_PLACEHOLDER;
  if (path.startsWith('http')) return path;
  let asked: TmdbImageSize = size;
  // Data Saver: one step down for posters (w500 is about twice the bytes of
  // w342) and backdrops capped at w780, which still fills a phone.
  if (isDataSaver()) {
    if (size === 'w500') asked = 'w342';
    else if (SIZE_PX[size] > 780) asked = 'w780';
    return `https://image.tmdb.org/t/p/${asked}${path}`;
  }
  if (SIZE_PX[size] >= 780) {
    let budget = screenPixels();
    // A wide picture filling a TALL area (the home banner on a phone held upright) shows
    // only its middle, blown up: sized by that, at the screen's real density, it was
    // a 780 px image stretched across some 3,300 device pixels and looked blurry on
    // phones while sharp on a TV or laptop (owner, 2026-11-19).
    // A phone (narrow screen) at its real density, up to 3x: capped at 2x, a 3x phone got a
    // 780 px backdrop for a page 1,125 device pixels across, a little soft.
    if (typeof window !== 'undefined' && window.innerWidth < 600) budget = Math.round(window.innerWidth * Math.min(window.devicePixelRatio || 1, 3));
    if (opts.tall && typeof window !== 'undefined') {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      budget = Math.round(Math.max(window.innerWidth, window.innerHeight * 0.75 * (16 / 9)) * dpr);
    }
    // A 720 px phone at 2x wants ~1440 px across: w1280 fills it, and costs
    // about 3.7 MB decoded where `original` costs 60. A full-HD TV or monitor
    // (1920 px) and anything wider keep the full file: w1280 stretched to 1920
    // is visibly soft.
    const fits: TmdbImageSize = budget < 800 ? 'w780' : budget < 1600 ? 'w1280' : 'original';
    if (SIZE_PX[fits] < SIZE_PX[size]) asked = fits;
  }
  return `https://image.tmdb.org/t/p/${asked}${path}`;
};

export const searchPeople = async (query: string, page: number = 1): Promise<{results: any[], totalPages: number}> => {
  const res = await tmdbFetch(`${BASE_URL}/search/person?api_key=${API_KEY}&query=${encodeURIComponent(query)}&language=en-US&include_adult=false&page=${page}`);
  const data = await res.json();
  return {
    results: data.results || [],
    totalPages: data.total_pages || 1
  };
};

export const fetchPopularPeople = async (page: number = 1): Promise<{results: any[], totalPages: number}> => {
  const res = await tmdbFetch(`${BASE_URL}/person/popular?api_key=${API_KEY}&language=en-US&page=${page}`);
  const data = await res.json();
  return {
    results: data.results || [],
    totalPages: data.total_pages || 1
  };
};

export const fetchPersonDetails = async (id: number): Promise<any> => {
  const res = await tmdbFetch(`${BASE_URL}/person/${id}?api_key=${API_KEY}&language=en-US&append_to_response=combined_credits`);
  return await res.json();
};


/**
 * A series' last and next episode, for the notifications (services/notify.ts).
 * Its own light request: the details above are kept for three days, far too
 * long to notice an episode that came out yesterday.
 */
export interface Airing { name: string; poster_path: string | null; last: Episode | null; next: Episode | null }
export async function fetchAiring(id: number): Promise<Airing | null> {
  try {
    const res = await tmdbFetch(`${BASE_URL}/tv/${id}?api_key=${API_KEY}&language=en-US`);
    if (!res.ok) return null;
    const d = await res.json();
    return { name: d.name || '', poster_path: d.poster_path ?? null, last: d.last_episode_to_air ?? null, next: d.next_episode_to_air ?? null };
  } catch { return null; }
}

/**
 * A title not out yet: its release (film) or first air date (series) is after today.
 * Returned as a short date ("18 Dec 2026") for "Coming ..." in place of Play, so nothing
 * opens a player on a film no server has (QA 2026-12-10: Avengers: Doomsday offered Play).
 */
export function comingOn(m: { release_date?: string; first_air_date?: string } | null | undefined, now = new Date()): string | null {
  const d = m?.release_date || m?.first_air_date;
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (d <= today) return null;
  const [y, mo, da] = d.split('-').map(Number);
  return new Date(y, mo - 1, da).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
