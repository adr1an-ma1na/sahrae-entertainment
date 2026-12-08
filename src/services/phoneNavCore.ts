/**
 * The phone's own navigation (owner, 2026-12-08: "it should feel as if it is an app meant
 * for the mobile phone ... less steps, less scrolling to get what you need"). Everything
 * Sahrae does, in four thumb-sized tabs, each a family of pages with its own switcher at
 * the top, as the phone apps people know best are arranged:
 *
 *   Home        films and series: Movies · Series · Flow Channels as chips under the header
 *   Live        Sports · TV channels
 *   Listen      Music · Podcasts · Audiobooks · Radio
 *   My Sahrae   the viewer's own: My List, Continue watching, Downloads, Settings
 *
 * Search sits in the header, where a phone's thumb expects it. A tab remembers where its
 * family was left (Listen goes back to Podcasts if that is where the listener was); tapping
 * the tab already open goes back to the top of its family. Before, the bar had Home,
 * Search, Sports and Listen, and everything else was two taps away behind "More".
 * Pure; phonenav-check.mjs.
 */

export type PhoneTab = 'home' | 'live' | 'listen' | 'me';

export const PHONE_TABS: { id: PhoneTab; label: string; root: string }[] = [
  { id: 'home', label: 'Home', root: 'home' },
  { id: 'live', label: 'Live', root: 'sports' },
  { id: 'listen', label: 'Listen', root: 'music' },
  { id: 'me', label: 'My Sahrae', root: 'me' },
];

export const FAMILY: Record<PhoneTab, string[]> = {
  home: ['home', 'movies', 'series', 'channels', 'search'],
  live: ['sports', 'tv'],
  listen: ['music', 'podcasts', 'audiobooks', 'audio'],
  me: ['me', 'mylist', 'continue', 'downloads', 'settings'],
};

export const CHIPS: Record<PhoneTab, { id: string; label: string }[]> = {
  home: [{ id: 'movies', label: 'Movies' }, { id: 'series', label: 'Series' }, { id: 'channels', label: 'Flow Channels' }],
  live: [{ id: 'sports', label: 'Sports' }, { id: 'tv', label: 'TV channels' }],
  listen: [{ id: 'music', label: 'Music' }, { id: 'podcasts', label: 'Podcasts' }, { id: 'audiobooks', label: 'Audiobooks' }, { id: 'audio', label: 'Radio' }],
  me: [{ id: 'mylist', label: 'My List' }, { id: 'continue', label: 'Continue watching' }, { id: 'downloads', label: 'Downloads' }, { id: 'settings', label: 'Settings' }],
};

export function familyOf(tab: string): PhoneTab {
  return (Object.keys(FAMILY) as PhoneTab[]).find((f) => FAMILY[f].includes(tab)) || 'home';
}

/**
 * The switcher under the header for a page: its family's chips, which one is on, and
 * where the close chip goes. Home itself shows the chips with none on; a Home chip that
 * is on gets a close chip back to Home. Search shows none, and nor does My Sahrae itself,
 * whose tiles are its switcher.
 */
export function chipsFor(tab: string): { family: PhoneTab; chips: { id: string; label: string }[]; on: string | null; close: string | null } {
  const family = familyOf(tab);
  if (tab === 'search' || tab === 'me') return { family, chips: [], on: null, close: null };
  const chips = CHIPS[family];
  const on = chips.some((c) => c.id === tab) ? tab : null;
  const close = (family === 'home' && on) ? 'home' : (family === 'me' && on) ? 'me' : null;
  return { family, chips, on, close };
}

/** Where a tab goes when tapped: back where its family was left, or its top if already there. */
export function tabTarget(tabId: PhoneTab, current: string, last: Partial<Record<PhoneTab, string>>): string {
  const root = PHONE_TABS.find((t) => t.id === tabId)!.root;
  if (familyOf(current) === tabId) return root;           // tapped again: back to the top
  const was = last[tabId];
  return was && FAMILY[tabId].includes(was) && was !== 'search' ? was : root;
}

/** Pages where the header chips sit over the page's own opening picture, so the page needs no room for them. */
export const UNDER_HERO = new Set(['home', 'movies', 'series', 'channels']);

/**
 * Ask Music to open on one of its lists (My Sahrae's "Liked songs"). Read on Music's first
 * render, or, when Music is already open in the background (App keeps recent pages), on the
 * MUSIC_OPEN_EVENT.
 */
const MUSIC_OPEN = 'sahrae.music.open';
export const MUSIC_OPEN_EVENT = 'sahrae:music-open';
export function openMusicAt(list: string): void {
  try { sessionStorage.setItem(MUSIC_OPEN, list); } catch { /* private mode */ }
  try { window.dispatchEvent(new Event(MUSIC_OPEN_EVENT)); } catch { /* not in a browser */ }
}
export function takeMusicOpen(): string | null {
  try { const v = sessionStorage.getItem(MUSIC_OPEN); sessionStorage.removeItem(MUSIC_OPEN); return v; } catch { return null; }
}
