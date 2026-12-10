import type { Track } from './ytmusic';

const fold = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b(official|music|lyric|lyrics|audio|video|visualizer|hd|4k)\b/g, ' ')
  .replace(/[^a-z0-9]+/g, ' ').trim();
/** Lead artist and title, spelling, featured artists and "(Official Video)" aside. */
const songKey = (artist: string, title: string) => fold((artist || '').split(/,|&| feat\.? | ft\.? | x /i)[0]) + '|' + fold(title);

/**
 * The same song, whichever id it carries: a catalogue song is `dz:<id>` until it is
 * matched to its YouTube upload, then that upload's id (resolveYt.ts). Same id, same
 * catalogue song, or the same lead artist and title.
 */
export function sameTrack(a: Track | null | undefined, b: Track | null | undefined): boolean {
  if (!a || !b) return false;
  if (a.id === b.id) return true;
  if (a.dz && b.dz && a.dz.id === b.dz.id) return true;
  if (a.isPodcast || b.isPodcast || !a.title || !b.title) return false;
  return songKey(a.artist, a.title) === songKey(b.artist, b.title);
}

/** The list with later copies of a song left out (cleans up lists saved before sameTrack). */
export function uniqueTracks(list: Track[]): Track[] {
  const out: Track[] = [];
  for (const t of list) if (!out.some((o) => sameTrack(o, t))) out.push(t);
  return out;
}
