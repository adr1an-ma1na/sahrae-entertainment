import type { Track } from './ytmusic';

/**
 * Playback speed belongs to the kind of listening (QA, 2026-12-10): a podcast at 1.5x
 * left every later song at 1.5x, with no speed control in the music player to undo it,
 * and the book page and the podcast player each kept their own speed and fought over a
 * chapter. One rule now, applied by the player itself whenever something starts:
 * songs always 1x, podcasts at the podcast speed, books at the book speed.
 */
export type RateKind = 'song' | 'podcast' | 'book';

const KEYS: Record<Exclude<RateKind, 'song'>, string> = {
  podcast: 'sahrae.podcast.rate.v1',
  book: 'sahrae.audiobooks.rate.v1',
};
export const RATES = [1, 1.25, 1.5, 1.75, 2, 0.75];

export function rateKind(t: Pick<Track, 'id' | 'isPodcast' | 'feedUrl'> | null | undefined, source = ''): RateKind {
  if (!t) return 'song';
  if (t.id.startsWith('ab:') || source.startsWith('Audiobook:')) return 'book';
  if (t.isPodcast || t.id.startsWith('pod:') || t.feedUrl) return 'podcast';
  return 'song';
}

export function rateFor(kind: RateKind): number {
  if (kind === 'song') return 1;
  try {
    const n = Number(JSON.parse(localStorage.getItem(KEYS[kind]) || '1'));
    return RATES.includes(n) ? n : 1;
  } catch { return 1; }
}

export function keepRate(kind: RateKind, n: number): void {
  if (kind === 'song') return;
  try { localStorage.setItem(KEYS[kind], JSON.stringify(n)); } catch { /* storage full or off */ }
}
