import { Capacitor } from '@capacitor/core';

/**
 * Sections in the address, so the browser's Back, Forward and reload work (QA,
 * 2026-12-10: the address never changed, Back left the site, and a reload or a link
 * always opened Home). On the website each section is its own entry (#/movies), and
 * an open film is one more, so Back closes it. In the Android app nothing is pushed:
 * its own Back button already walks layers and sections (spatialNavigation.closeTopLayer),
 * and extra entries would make the last Back step through old sections instead of leaving.
 */
export const SECTIONS = [
  'home', 'movies', 'series', 'tv', 'sports', 'channels', 'music', 'podcasts', 'audiobooks', 'radio', 'audio',
  'mylist', 'continue', 'downloads', 'search', 'settings', 'me',
] as const;

/** The section an address names, or null for an address that is not one (legal pages, empty). */
export function tabFromHash(hash: string): string | null {
  const m = /^#\/([a-z]*)$/.exec(hash || '');
  if (!m) return null;
  const tab = m[1] || 'home';
  return (SECTIONS as readonly string[]).includes(tab) ? tab : null;
}

export const hashFor = (tab: string): string => (tab === 'home' ? '#/' : `#/${tab}`);

/** The section on screen, kept by App, for pages that hand the address back (legal). */
let shown = 'home';
export const setShownSection = (tab: string): void => { shown = tab; };
export const shownSectionHash = (): string => hashFor(shown);

/** Push entries on the website only (see above). */
export const pushesHistory = (): boolean => { try { return !Capacitor.isNativePlatform(); } catch { return true; } };

export interface HistoryState { sahrae: true; tab: string; layer?: 'player' }
export const isOurs = (s: unknown): s is HistoryState => !!s && typeof s === 'object' && (s as HistoryState).sahrae === true;
