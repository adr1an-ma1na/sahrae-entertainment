import { recordSourceOutcome, rankSources } from './sportsSources.ts';
import { mergeEvents, newYorkTime, type FeedLink } from './sportsMerge.ts';
import { noteSandboxRefusers } from './adShield.ts';
/**
 * Live sports fixtures.
 *
 * WHY THIS REPLACED THE STATIC FILE. The app read a `feed.json` committed to our
 * own GitHub repo. Measured on 2026-08-21: 356 events, of which only 34 (10%)
 * carried any stream. The upstream API the file is generated FROM had, at the
 * same moment, 312 events with 312 carrying streams — 100%. The sparse listings,
 * the drifting kick-off times and the "opens with nothing to watch" reports were
 * all the staleness of a snapshot, not a bad provider.
 *
 * So this queries the live API and keeps the committed file as an offline
 * fallback only. Same source, used properly.
 *
 * Verified CORS-clean from the app origin, so it works on the PWA as well as in
 * the Android shell (which could have proxied around it anyway).
 */

export interface FeedTeam { name?: string; badge?: string; /** Team colour, when the source has no crest. */ color?: string }

export interface FeedEvent {
  id: string;
  title: string;
  category: string;
  date: number;
  popular?: boolean;
  /** The API's match artwork, as an absolute https URL. */
  poster?: string;
  /** Competition, as the source names it ("Serie A", "NBA", "24/7 channel"). */
  league?: string;
  live?: boolean;
  teams?: { home?: FeedTeam; away?: FeedTeam } | null;
  /** Ready-to-play embed URLs. */
  embeds?: string[];
  /** Every feed for the match, best first, from every source that carries it (sportsMerge.ts). */
  feeds?: FeedLink[];
  /** Per-stream detail from the API: real quality/language, never guessed. */
  streamMeta?: { embedUrl: string; hd: boolean; language?: string; source: string; streamNo: number; viewers?: number }[];
}

export interface Feed { events: FeedEvent[] }

const API_BASE = 'https://streamed.pk/api';
/** Snapshot in our own repo — only used when the API cannot be reached. */
const FALLBACK_URLS = [
  'https://raw.githubusercontent.com/adr1an-ma1na/sahrae-sports-feed/main/feed.json',
  'https://cdn.jsdelivr.net/gh/adr1an-ma1na/sahrae-sports-feed@main/feed.json',
];
const CACHE_KEY = 'sahrae.sportsFeed.v5'; // v5: every feed ppv.st lists, not only the first
const CACHE_TTL_MS = 5 * 60_000;

interface ApiSource { source: string; id: string }
interface ApiMatch {
  id: string;
  title: string;
  category: string;
  date: number;
  popular?: boolean;
  poster?: string;
  teams?: { home?: FeedTeam; away?: FeedTeam } | null;
  sources?: ApiSource[];
}

async function getJson<T>(url: string, timeoutMs = 12000): Promise<T | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const r = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(timer);
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Real streams for one match, from one source.
 *
 * `/api/stream/{source}/{id}` returns the exact embedUrl per stream plus real
 * `hd` and `language` flags — so quality labels come from the provider rather
 * than being inferred.
 *
 * IT NO LONGER INVENTS A URL WHEN THE ANSWER IS EMPTY.
 * This used to end with a fabricated `/embed/{source}/{id}/1` whenever the API
 * returned nothing, on the theory that a guess beat dropping the match. It does
 * not. The `echo` source is named on 149 of 232 live fixtures and returns an
 * empty list every single time, so that line manufactured a dead "Server 1" for
 * two fifths of the schedule — motorsport and F1 worst of all. The viewer got a
 * list of servers where none of them opened, which is the exact complaint this
 * file's own comment describes a few lines further down without connecting it.
 *
 * An empty answer is information. It is now returned as an empty list, recorded
 * against the source so the ranking learns, and the caller moves to the next
 * source instead of offering a link nobody has any reason to believe in.
 */
export async function fetchStreamsFor(source: string, id: string): Promise<FeedEvent['streamMeta']> {
  const rows = await getJson<{ embedUrl: string; hd: boolean; language?: string; source: string; streamNo: number; viewers?: number }[]>(
    `${API_BASE}/stream/${encodeURIComponent(source)}/${encodeURIComponent(id)}`,
    9000,
  );
  const got = Array.isArray(rows) && rows.length > 0;
  recordSourceOutcome(source, got);
  return got ? rows! : [];
}

function toFeedEvent(m: ApiMatch, live: boolean): FeedEvent {
  // One embed per source up-front (stream 1). The per-stream detail is fetched
  // lazily when the event is opened, so listing 300 matches does not fire 300
  // extra requests.
  //
  // Ranked, because the feed's own order is not informative: the source it names
  // most often is the one that never yields a stream. Best-believed first means
  // the first thing tried is the thing most likely to play.
  const embeds = rankSources(m.sources || []).map((s) => `https://embed.st/embed/${s.source}/${s.id}/1`);
  return {
    id: m.id,
    title: m.title,
    category: m.category,
    date: m.date,
    popular: m.popular,
    poster: m.poster && m.poster.startsWith('/') ? 'https://streamed.pk' + m.poster : undefined,
    live,
    teams: m.teams,
    embeds,
  };
}

/** The API's source list for a match, needed to expand streams on open. */
export const sourcesById = new Map<string, ApiSource[]>();

function readCache(): Feed | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { at, feed } = JSON.parse(raw);
    if (!feed || !Array.isArray(feed.events)) return null;
    return Date.now() - at < CACHE_TTL_MS ? feed : null;
  } catch {
    return null;
  }
}

function writeCache(feed: Feed) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), feed }));
  } catch { /* cache is advisory */ }
}

/** Last known good feed, ignoring TTL — so a failed refresh never blanks the screen. */
export function readStaleCache(): Feed | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { feed } = JSON.parse(raw);
    return feed && Array.isArray(feed.events) ? feed : null;
  } catch {
    return null;
  }
}

/**
 * Fixtures, freshest source first:
 *   1. in-memory/localStorage cache inside its TTL (instant open)
 *   2. the live API — `all` for the schedule, `live` to mark what is on air now
 *   3. the committed snapshot
 *   4. a stale cache, rather than an empty screen
 */
export async function loadSportsFeed(): Promise<Feed> {
  const cached = readCache();
  if (cached) return cached;

  // Streamed (streamed.pk) closed on 2026-10-26 ("We are no longer operating
  // Streamed") and every API address now forwards to that notice, so the
  // schedule comes from ppv.st, the first site Streamed points to. Its feed is
  // public and CORS-open.
  // Three schedules read together (Streamed's own list of successors): a match
  // any two carry gets both their feeds. One that does not answer is skipped.
  const [ppv, sf, tim] = await Promise.all([loadPpvFeed(), loadStreamFree(), loadTimStreams()]);
  const merged = mergeEvents(mergeEvents(ppv?.events || [], sf || []), tim || []);
  if (merged.length) {
    const feed = { events: merged };
    writeCache(feed);
    return feed;
  }

  for (const url of FALLBACK_URLS) {
    const snapshot = await getJson<Feed | FeedEvent[]>(url, 15000);
    if (snapshot) {
      const feed: Feed = Array.isArray(snapshot) ? { events: snapshot } : snapshot;
      if (Array.isArray(feed.events) && feed.events.length) return feed;
    }
  }

  return readStaleCache() || { events: [] };
}

// ── ppv.st ───────────────────────────────────────────────────────────────
interface PpvStream {
  id: number; name: string; tag?: string; poster?: string; uri_name?: string;
  starts_at: number; ends_at: number; always_live?: number; category_name?: string;
  iframe?: string; viewers?: string | number; colors?: string[];
  /** "HD | Sky Sports F1": the picture and whose broadcast it is. */
  source_tag?: string; locale?: string;
  /** The same match again: the SD copy, and other broadcasters' pictures of it. */
  substreams?: { uri_name?: string; source_tag?: string; locale?: string; iframe?: string }[];
}
const PPV_API = 'https://api.ppv.st/api/streams';

/** ppv.st's sport names onto the app's categories. Not sport (cartoons, 24/7 shows): dropped. */
export function ppvCategory(name: string): string | null {
  const n = (name || '').toLowerCase();
  if (n === 'football' || n === 'soccer') return 'football';
  if (n.includes('american football')) return 'american-football';
  if (n.includes('basketball')) return 'basketball';
  if (n.includes('baseball')) return 'baseball';
  if (n.includes('hockey')) return 'hockey';
  if (n.includes('cricket')) return 'cricket';
  if (n.includes('tennis')) return 'tennis';
  if (n.includes('golf')) return 'golf';
  if (n.includes('rugby') || n.includes('australian football')) return 'rugby';
  if (n.includes('motor') || n.includes('formula') || n.includes('racing') || n.includes('f1')) return 'motor-sports';
  if (n.includes('wrestling') || n.includes('mma') || n.includes('ufc') || n.includes('boxing') || n.includes('combat') || n.includes('fight')) return 'fight';
  if (n.includes('darts')) return 'darts';
  if (n.includes('24/7')) return null;
  return 'other';
}

const HEX = /^#[0-9a-f]{6}$/i;
function withColors(t: FeedEvent['teams'], colors?: string[]): FeedEvent['teams'] {
  if (!t || !Array.isArray(colors)) return t;
  return {
    home: { ...t.home, color: HEX.test(colors[0] || '') ? colors[0] : undefined },
    away: { ...t.away, color: HEX.test(colors[1] || '') ? colors[1] : undefined },
  };
}

/** "Sassuolo vs. Lazio" → home Sassuolo, away Lazio. */
export function ppvTeams(name: string): FeedEvent['teams'] {
  const m = (name || '').match(/^(.+?)\s+(?:vs\.?|v\.?|@)\s+(.+)$/i);
  return m ? { home: { name: m[1].trim() }, away: { name: m[2].trim() } } : null;
}

/** American listings read "Ravens at Bills": the Ravens away at the Bills. Only for the American leagues, where "at" is that. */
const US_AT = new Set(['american-football', 'basketball', 'hockey', 'baseball']);
export function atTeams(name: string): FeedEvent['teams'] {
  const m = (name || '').match(/^(.+?)\s+at\s+(.+)$/i);
  return m ? { home: { name: m[2].trim() }, away: { name: m[1].trim() } } : null;
}

const LANGS: Record<string, string> = { nl: 'Dutch', de: 'German', es: 'Spanish', fr: 'French', it: 'Italian', pt: 'Portuguese', pl: 'Polish', cs: 'Czech', sv: 'Swedish', da: 'Danish', no: 'Norwegian', ar: 'Arabic', tr: 'Turkish', ro: 'Romanian', el: 'Greek', ru: 'Russian', hi: 'Hindi' };
const isEnglish = (l?: string) => !l || /^en\b/i.test(l);

/**
 * Every picture ppv.st has of a match, best first. It lists more than the one Sahrae
 * used: an SD copy of nearly every match, and for the big ones other broadcasters'
 * (2026-12-04: 120 of its 121 events, 174 more feeds, none of them offered). A match had
 * one feed there and nowhere to go when it died, which is what "dead servers" was
 * (owner, 2026-12-04). Its own picture first, the other HD ones (English before the rest),
 * then SD, which holds on a line that HD stalls on.
 */
export function ppvFeeds(s: Pick<PpvStream, 'iframe' | 'source_tag' | 'locale' | 'substreams'>): FeedLink[] {
  const one = (x: { iframe?: string; source_tag?: string; locale?: string; uri_name?: string }, main: boolean) => {
    if (!x.iframe || !/^https:\/\//.test(x.iframe)) return null;
    const [q, ...who] = (x.source_tag || '').split('|').map((t) => t.trim());
    const sd = /^sd$/i.test(q) || /_540p$/.test(x.uri_name || '') || /_540p$/.test(x.iframe);
    const lang = isEnglish(x.locale) ? '' : LANGS[(x.locale || '').slice(0, 2).toLowerCase()] || (x.locale || '').toUpperCase();
    return { url: x.iframe, label: [who.join(' ') || 'PPV', sd ? 'SD' : 'HD', lang].filter(Boolean).join(' · ').slice(0, 40), hd: !sd || undefined, sd, lang: !!lang, main };
  };
  const all = [one(s, true), ...(s.substreams || []).map((x) => one(x, false))].filter(Boolean) as NonNullable<ReturnType<typeof one>>[];
  const hd = all.filter((f) => !f.sd).sort((a, b) => Number(b.main) - Number(a.main) || Number(a.lang) - Number(b.lang)).slice(0, 5);
  // One SD copy is enough: of the first picture where there is one.
  const sd = all.filter((f) => f.sd).sort((a, b) => Number(a.lang) - Number(b.lang));
  const first = hd[0] && sd.find((f) => f.url.startsWith(hd[0].url));
  return [...hd.map((f, i) => ({ url: f.url, label: f.label, hd: f.hd, rank: i ? 0.5 + i / 10 : 0 })), ...[first || sd[0]].filter(Boolean).map((f) => ({ url: f!.url, label: f!.label, hd: undefined, rank: 2.9 }))];
}

export function ppvToEvent(s: PpvStream, category: string, nowSec: number): FeedEvent | null {
  if (!s.iframe || !/^https:\/\//.test(s.iframe)) return null;
  const feeds = ppvFeeds(s);
  const always = !!s.always_live;
  const live = always || (s.starts_at > 0 && s.starts_at <= nowSec && nowSec <= (s.ends_at || s.starts_at + 3 * 3600));
  return {
    id: `ppv-${s.id}`,
    title: s.name,
    category,
    // A 24/7 channel has no kick-off; 0 keeps it listed as always on.
    date: always || !s.starts_at ? 0 : s.starts_at * 1000,
    popular: Number(s.viewers || 0) >= 500,
    poster: s.poster && /^https:\/\//.test(s.poster) ? s.poster : undefined,
    league: s.tag || undefined,
    live,
    teams: withColors(US_AT.has(category) ? atTeams(s.name) || ppvTeams(s.name) : ppvTeams(s.name), s.colors),
    // First (owner, 2026-11-29: "use ppv.st for sports"), then StreamFree's.
    embeds: feeds.map((f) => f.url),
    feeds,
  };
}

async function loadPpvFeed(): Promise<Feed | null> {
  const j = await getJson<{ streams?: { category: string; streams: PpvStream[] }[] }>(PPV_API, 15000);
  if (!j || !Array.isArray(j.streams)) return null;
  const now = Date.now() / 1000;
  const events: FeedEvent[] = [];
  const hosts = new Set<string>();
  for (const group of j.streams) {
    const cat = ppvCategory(group.category);
    if (!cat) continue;
    for (const st of group.streams || []) {
      const e = ppvToEvent(st, cat, now);
      if (!e) continue;
      events.push(e);
      try { hosts.add(new URL(st.iframe!).hostname); } catch { /* skip */ }
    }
  }
  shareEmbedHosts([...hosts]);
  // Its player will not run sandboxed on the website (services/adShield.ts).
  noteSandboxRefusers([...hosts]);
  return { events };
}

// ── StreamFree (strmfree.st) ─────────────────────────────────────────────
// Public, CORS-open list of the day's matches; each has a 1080p and a 540p
// player page that may be shown inside another site (X-Frame-Options ALLOWALL).
interface SfStream {
  stream_key: string; name: string; category: string; league?: string; match_timestamp: number;
  team1?: { name?: string; logo?: string }; team2?: { name?: string; logo?: string }; viewers?: number;
}
const SF_BASE = 'https://strmfree.st';

export function sfCategory(c: string): string | null {
  switch ((c || '').toLowerCase()) {
    case 'soccer': return 'football';
    case 'football': return 'american-football';
    case 'basketball': return 'basketball';
    case 'hockey': return 'hockey';
    case 'baseball': return 'baseball';
    case 'combat': return 'fight';
    case 'racing': return 'motor-sports';
    case 'tennis': return 'tennis';
    case 'cricket': return 'cricket';
    default: return 'other';
  }
}

const httpsLogo = (u?: string) => (u && /^https:\/\//.test(u) ? u : undefined);

export function sfToEvent(s: SfStream, nowMs: number): FeedEvent | null {
  const cat = sfCategory(s.category);
  if (!s.stream_key || !s.name || !cat || !/^[a-z0-9-]+$/i.test(s.stream_key) || !/^[a-z0-9-]+$/i.test(s.category)) return null;
  const start = s.match_timestamp > 0 ? s.match_timestamp * 1000 : 0;
  const base = `${SF_BASE}/embed/${s.category}/${s.stream_key}`;
  const teams = s.team1?.name && s.team2?.name
    ? { home: { name: s.team1.name, badge: httpsLogo(s.team1.logo) }, away: { name: s.team2.name, badge: httpsLogo(s.team2.logo) } }
    : null;
  return {
    id: `sf-${s.stream_key}`,
    title: s.name,
    category: cat,
    date: start,
    popular: Number(s.viewers || 0) >= 500,
    league: s.league || undefined,
    live: !!start && start <= nowMs && nowMs <= start + 3 * 3600_000,
    teams,
    embeds: [`${base}1080p`, `${base}540p`],
    feeds: [
      { url: `${base}1080p`, label: '1080p', hd: true, rank: 1 },
      { url: `${base}540p`, label: '540p backup', rank: 3 },
    ],
  };
}

async function loadStreamFree(): Promise<FeedEvent[] | null> {
  const j = await getJson<{ streams?: Record<string, SfStream[]> }>(`${SF_BASE}/streams`, 12000);
  if (!j || !j.streams || typeof j.streams !== 'object') return null;
  const now = Date.now();
  const out = Object.values(j.streams).flat().map((s) => sfToEvent(s, now)).filter(Boolean) as FeedEvent[];
  if (out.length) shareEmbedHosts(['strmfree.st']);
  return out;
}

// ── Tim Streams (tim-streams.com) ────────────────────────────────────────
// Public list of matches with the broadcasters' channels for each ("DAZN1
// Italia", "beIN Sports Connect 4"). Times are New York wall-clock.
interface TimEvent { url: string; name: string; genre: number; time: string; isevent?: boolean; streams?: { name: string; url: string; vip?: boolean }[] }
const TIM_API = 'https://tim-streams.com/api/live-upcoming';

export function timCategory(genre: number): string | null {
  switch (genre) {
    case 1: return 'football';
    case 2: return 'motor-sports';
    case 3: case 6: return 'fight';
    case 7: return 'basketball';
    case 8: return 'american-football';
    case 9: return 'baseball';
    case 10: return 'tennis';
    case 11: return 'hockey';
    case 12: return 'darts';
    case 13: return 'cricket';
    case 15: case 16: return 'rugby';
    case 17: return null; // live shows, not sport
    default: return 'other';
  }
}

/** "Cagliari @ Lazio": Cagliari away at Lazio. "A vs B": A at home. */
export function timTeams(name: string): FeedEvent['teams'] {
  const at = (name || '').match(/^(.+?)\s+@\s+(.+)$/);
  if (at) return { home: { name: at[2].trim() }, away: { name: at[1].trim() } };
  return ppvTeams(name);
}

export function timToEvent(e: TimEvent, nowMs: number): FeedEvent | null {
  const cat = timCategory(e.genre);
  const feeds = (e.streams || []).filter((s) => !s.vip && /^https:\/\//.test(s.url || '')).slice(0, 4)
    .map((s, i) => ({ url: s.url, label: (s.name || 'Channel').slice(0, 40), rank: 2 + i / 10 }));
  if (!cat || !e.url || !feeds.length) return null;
  const start = newYorkTime(e.time);
  return {
    id: `tim-${e.url}`,
    title: e.name,
    category: cat,
    date: start,
    live: !!start && start <= nowMs && nowMs <= start + 3 * 3600_000,
    teams: timTeams(e.name),
    embeds: feeds.map((f) => f.url),
    feeds,
  };
}

async function loadTimStreams(): Promise<FeedEvent[] | null> {
  const j = await getJson<{ events?: TimEvent[] }>(TIM_API, 12000);
  if (!j || !Array.isArray(j.events)) return null;
  const now = Date.now();
  const out = j.events.map((e) => timToEvent(e, now)).filter(Boolean) as FeedEvent[];
  const hosts = new Set<string>();
  for (const e of out) for (const u of e.embeds || []) { try { hosts.add(new URL(u).hostname); } catch { /* skip */ } }
  shareEmbedHosts([...hosts]);
  return out;
}

/** Tell the Android app the player's site, so it plays like the built-in hosts (it moves domains). */
function shareEmbedHosts(hosts: string[]) {
  const caps = (window as unknown as { __sahraeCaps?: { embedHosts?: boolean } }).__sahraeCaps;
  if (!caps?.embedHosts || !hosts.length) return;
  fetch(`https://localhost/__embedhosts?h=${encodeURIComponent(hosts.join(','))}`, { cache: 'no-store' }).catch(() => {});
}
