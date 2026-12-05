import { addPlay, type Play } from './recapCore.ts';

/**
 * The device's own log of plays, for "Your month in Sauti" (recapCore.ts). Kept on the
 * device only, for 120 days; cleared with the rest of Sahrae's data.
 */
export const LOG_KEY = 'sahrae.music.log.v1';
export const RECAP_CHANGE = 'sahrae:recap-change';

export function readLog(): Play[] {
  try { const v = JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

export function logPlay(p: Play): void {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(addPlay(readLog(), p)));
    window.dispatchEvent(new Event(RECAP_CHANGE));
  } catch { /* storage full: this play is not kept */ }
}
