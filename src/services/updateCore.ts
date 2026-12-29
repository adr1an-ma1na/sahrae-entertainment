/**
 * The rules of updating, kept apart so they can be tested (update-check.mjs).
 * The work is done by services/updates.ts (website) and Updater.java (apps).
 */

/** An update is offered as Sahrae opens, not in the middle of something. Later ones wait for the next opening. */
export const PROMPT_WINDOW_MS = 25_000;
/** Away this long and coming back counts as opening Sahrae again. */
export const AWAY_MS = 60_000;
/** Coming back asks again for news only this often. */
export const RECHECK_MS = 10 * 60_000;
/** The website stops offering a build that will not take, for this long. */
export const GIVE_UP_MS = 30 * 60_000;

export interface Tried { build: string; times: number; at: number }

/**
 * Should the website offer the published build, and how? 'soft' lets the new
 * service worker take over; 'hard', after one try that changed nothing, clears
 * the old copy first; null offers nothing (up to date, or it would go round).
 */
export function webStep(running: string, published: unknown, tried: Tried | null, now: number): 'soft' | 'hard' | null {
  if (typeof published !== 'string' || !published || published === 'dev' || running === 'dev' || published === running) return null;
  if (!tried || tried.build !== published || now - tried.at > GIVE_UP_MS) return 'soft';
  return tried.times < 2 ? 'hard' : null;
}

/**
 * A new app the viewer fetches themselves is mentioned once a day, not at every opening. Each
 * build has its own day: the mention of one hid the next (owner's TV, 2026-12-29).
 */
export const LATER_MS = 24 * 60 * 60_000;
export interface Mentioned { build: number; at: number }
export const mayMention = (last: Mentioned | null, build: number, now: number) => !last || last.build !== build || now - last.at > LATER_MS;

export const mayPrompt = (openedAt: number, now: number, busy: boolean) => !busy && now - openedAt <= PROMPT_WINDOW_MS;

export const sizeLabel = (bytes?: number) => (!bytes || bytes <= 0 ? '' : bytes < 1e6 ? 'Less than 1 MB' : `About ${Math.round(bytes / 1e6)} MB`);

/** What went wrong, in the viewer's words. */
export function problemText(problem: string, tv: boolean): string {
  const device = tv ? 'TV' : 'device';
  if (problem === 'space') return `There is not enough free space on this ${device}. Free some up, then try again.`;
  if (problem === 'install') return `This ${device} could not open the download. You can keep using Sahrae as it is.`;
  if (problem === 'stuck') return 'The update is ready. Close Sahrae and open it again to finish.';
  if (problem === 'cancelled') return 'The update was not installed yet. Nothing has changed.';
  if (problem === 'bad') return 'The update did not arrive in one piece. Please try again.';
  return 'The update could not be downloaded. Check your connection and try again.';
}
