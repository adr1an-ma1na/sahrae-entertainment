import { Capacitor } from '@capacitor/core';
import { deezer } from './deezer';
import type { CTrack } from './curate';
import { parseEmbed, pickCatalogue, searchFor, type SourceList, type SourceSong, type SpotifyRef } from './spotifyImport.ts';

/** Whether this device can read a Spotify link itself (the apps can; a browser cannot). */
export const canReadLinks = (): boolean => { try { return Capacitor.isNativePlatform(); } catch { return false; } };

/** The songs of a public Spotify playlist or album, through the app's own fetch (no CORS there). */
export async function readSpotify(ref: SpotifyRef): Promise<SourceList> {
  if (!canReadLinks()) throw new Error('web');
  const page = `https://open.spotify.com/embed/${ref.kind}/${ref.id}`;
  const ctrl = new AbortController();
  const t = window.setTimeout(() => ctrl.abort(), 20_000);
  try {
    const r = await fetch(`https://localhost/__ddfetch?u=${encodeURIComponent(page)}`, { signal: ctrl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error('Spotify did not answer. Is the playlist public?');
    const list = parseEmbed(await r.text());
    if (!list || !list.songs.length) throw new Error('No songs on that link. A private playlist cannot be read; make it public in Spotify first.');
    return list;
  } finally { window.clearTimeout(t); }
}

/**
 * Each song found in the catalogue, four at a time (the catalogue's own pace holds the
 * rate). `progress` hears how many are done. Returns the songs found, in order, and the
 * ones not found.
 */
export async function matchSongs(songs: SourceSong[], progress: (done: number) => void): Promise<{ found: CTrack[]; missing: SourceSong[] }> {
  const out: (CTrack | null)[] = new Array(songs.length).fill(null);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < songs.length) {
      const i = next++;
      const s = songs[i];
      try {
        let hit = pickCatalogue(s, await deezer.searchTracks(searchFor(s), 8));
        // A second try on the title alone, for a song credited differently in the catalogue.
        if (!hit) hit = pickCatalogue(s, await deezer.searchTracks(s.title.slice(0, 90), 12));
        out[i] = hit;
      } catch { out[i] = null; }
      progress(++done);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const seen = new Set<number>();
  const found: CTrack[] = [];
  const missing: SourceSong[] = [];
  out.forEach((c, i) => {
    if (!c) { missing.push(songs[i]); return; }
    if (!seen.has(c.id)) { seen.add(c.id); found.push(c); }
  });
  return { found, missing };
}
