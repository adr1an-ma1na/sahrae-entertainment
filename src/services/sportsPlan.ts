/**
 * Which feeds a match offers, in what order, and which one waits in the wings.
 *
 * Owner, 2026-12-30: the feeds should be in order of quality and of what works,
 * without rows that do not work or 540p copies among them, and a match should
 * start faster. So: HD first; a feed that just failed here goes behind; the
 * low-data copies are kept apart (they still save a weak line, and are the last
 * thing tried); one that is down is not offered as if it were a choice.
 *
 * Pure apart from the small memory at the bottom (sportsplan-check.mjs).
 */
import { nextStream, type Stream } from './sportsStreams.ts';

const LOW_LABEL = /(^|[\s·])(sd|360p|480p|540p)(?=$|[\s·])/i;

/** The small copy of a picture: said by its label or its address, or measured while it played. */
export function isLowData(f: { label?: string; url?: string; embed?: string }, height?: number): boolean {
  if (height) return height < 700;
  return LOW_LABEL.test(f.label || '') || /[_-]?(360|480|540)p($|[?#])/i.test(f.embed || f.url || '');
}

const LANGUAGES = new Set(['dutch', 'german', 'spanish', 'french', 'italian', 'portuguese', 'polish', 'czech', 'swedish', 'danish', 'norwegian', 'arabic', 'turkish', 'romanian', 'greek', 'russian', 'hindi', 'english', 'italia', 'españa']);

/** "2 · Sky Sports F1 · HD · Dutch" as a viewer reads it: whose picture, how sharp, which language. */
export function describeFeed(label: string, n: number, height?: number): { name: string; quality: string; language: string } {
  let name = '', quality = '', language = '';
  for (const part of (label || '').split('·').map((p) => p.trim()).filter(Boolean)) {
    if (/^\d+$/.test(part)) continue;
    const q = /^(4k|hd|full hd|sd|\d{3,4}p)( backup)?$/i.exec(part);
    if (q) quality = /p$/i.test(q[1]) ? q[1].toLowerCase() : q[1].toUpperCase() === 'FULL HD' ? '1080p' : q[1].toUpperCase();
    else if (LANGUAGES.has(part.toLowerCase())) language = part;
    // The site's own name says nothing to a viewer.
    else if (!/^(ppv|feed \d+|server \d+)$/i.test(part)) name = name ? `${name} ${part}` : part;
  }
  return { name: name || `Feed ${n}`, quality: height ? `${height}p` : quality, language };
}

/** When a site last played, and last failed, on this device. */
export interface SiteMark { ok?: number; bad?: number }
const RECENT_MS = 20 * 60_000;
export const failedLately = (m: SiteMark | undefined, now: number): boolean => !!m?.bad && m.bad > (m.ok || 0) && now - m.bad < RECENT_MS;

/**
 * Feeds in the order they are tried and shown: full pictures before small ones,
 * then sites that have not just failed here, then the order they came in (which
 * already carries the source's rank and what lasted for other viewers).
 */
export function orderFeeds<T extends { label?: string; url?: string; embed?: string }>(feeds: T[], siteOf: (f: T) => string, marks: Record<string, SiteMark>, now: number): T[] {
  return feeds
    .map((f, i) => ({ f, i, low: Number(isLowData(f)), bad: Number(failedLately(marks[siteOf(f)], now)) }))
    .sort((a, b) => a.low - b.low || a.bad - b.bad || a.i - b.i)
    .map((x) => x.f);
}

export interface FeedGroups { main: Stream[]; low: Stream[]; down: Stream[] }

/** What the player offers: full pictures, small ones, and the ones that are down. The one playing is never put away. */
export function groupFeeds(sources: Stream[], activeId: string | undefined, heights: Record<string, number> = {}): FeedGroups {
  const g: FeedGroups = { main: [], low: [], down: [] };
  for (const s of sources) {
    if (s.kind !== 'server') continue;
    if (s.id !== activeId && s.status === 'offline') g.down.push(s);
    else if (isLowData(s, heights[s.url || s.embed || ''])) g.low.push(s);
    else g.main.push(s);
  }
  return g;
}

/** The feed to go to next: a full picture if any is left, a small one only then. */
export function nextFeed(sources: Stream[], currentId: string | null, failed: Set<string>, now: number): Stream | null {
  const full = sources.filter((s) => s.id === currentId || !isLowData(s));
  const best = nextStream(full, currentId, failed, now);
  // nextStream goes round again once all have failed: a small copy not tried yet comes before that.
  if (best && !failed.has(best.id)) return best;
  const small = sources.find((s) => s.id !== currentId && isLowData(s) && !failed.has(s.id) && s.status !== 'offline');
  return small || best || nextStream(sources, currentId, failed, now);
}

/** A second feed starts out of sight if the first has shown nothing by then. */
export const RIVAL_AFTER_MS = 2500;
/** With the second ready, the first has until then. */
export const GIVE_FIRST_MS = 6000;

/** Whether to show the feed that is ready instead of the one still loading. A small picture waits longer: the full one is worth a few seconds. */
export function rivalWins(elapsedMs: number, firstPlaying: boolean, rivalReady: boolean, rivalLow: boolean): boolean {
  return !firstPlaying && rivalReady && elapsedMs >= (rivalLow ? GIVE_FIRST_MS + 2000 : GIVE_FIRST_MS);
}

/** "Starts in 25 min" groups for the schedule: what is on, what is about to be, then today and after. */
export type When = 'live' | 'soon' | 'today' | 'tomorrow' | 'later';
export function whenOf(date: number, live: boolean, now: number): When {
  if (live) return 'live';
  if (date && date - now < 3 * 3600_000) return 'soon';
  const day = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const days = Math.round((day(date) - day(now)) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : 'later';
}

// ── What this device has seen ──
const KEY = 'sahrae.sports.sites.v1';
export function siteMarks(): Record<string, SiteMark> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}
export function markSite(site: string, ok: boolean, now = Date.now()): void {
  if (!site || site === 'unknown') return;
  try {
    const all = siteMarks();
    all[site] = { ...all[site], [ok ? 'ok' : 'bad']: now };
    const keep = Object.entries(all).sort((a, b) => Math.max(b[1].ok || 0, b[1].bad || 0) - Math.max(a[1].ok || 0, a[1].bad || 0)).slice(0, 20);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch { /* only a memory */ }
}
