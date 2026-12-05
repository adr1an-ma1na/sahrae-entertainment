import { bestMatch, type CTrack } from './curate.ts';

/**
 * Move from Spotify (2026-12-05): bring playlists across by pasting their links, many at
 * once, with no Spotify sign-in (Connect was removed; owner). Each song is found in the
 * catalogue Sauti plays from (Deezer, then YouTube when it comes up to play), by its
 * artist, title and length; a song that cannot be found is counted and named, not guessed.
 *
 * Where the songs of a link come from:
 *  - the phone and TV apps read Spotify's public embed page for the playlist or album
 *    (its first 100 songs: the most the page lists, measured 2026-12-05);
 *  - a web browser is not allowed to read Spotify's pages (they send no CORS header), so
 *    on the website a playlist comes as a CSV file exported from Spotify by a tool such
 *    as Exportify, which has every song.
 * Pure parsing here; spotify-check runs it on saved pages (sauti-check.mjs).
 */

export type SpotifyRef = { kind: 'playlist' | 'album'; id: string };
export type SourceSong = { title: string; artist: string; durationMs: number };
export type SourceList = { name: string; songs: SourceSong[] };

/** Every playlist and album link in pasted text, once each, in order. Track and artist links are not lists. */
export function parseSpotifyLinks(text: string): SpotifyRef[] {
  const out: SpotifyRef[] = [];
  const seen = new Set<string>();
  const re = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?|spotify:)(playlist|album)[/:]([A-Za-z0-9]{22})/g;
  for (const m of text.matchAll(re)) {
    const key = `${m[1]}:${m[2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: m[1] as SpotifyRef['kind'], id: m[2] });
  }
  return out;
}

/** The songs on a Spotify embed page (the JSON it carries for its own player). */
export function parseEmbed(html: string): SourceList | null {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const e = JSON.parse(m[1])?.props?.pageProps?.state?.data?.entity;
    if (!e || !Array.isArray(e.trackList)) return null;
    const songs: SourceSong[] = e.trackList
      .filter((t: { title?: unknown; subtitle?: unknown }) => typeof t?.title === 'string' && typeof t?.subtitle === 'string')
      .map((t: { title: string; subtitle: string; duration?: number }) => ({
        title: t.title.trim(),
        artist: t.subtitle.replace(/ /g, ' ').trim(),
        durationMs: Number(t.duration) || 0,
      }));
    return { name: String(e.name || e.title || 'Spotify playlist').trim(), songs };
  } catch { return null; }
}

/** One CSV row into cells, quotes and doubled quotes understood. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** Split CSV text into rows, keeping line breaks that sit inside quotes. */
function rows(text: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (const ch of text.replace(/^﻿/, '')) {
    if (ch === '"') q = !q;
    if ((ch === '\n' || ch === '\r') && !q) { if (cur.trim()) out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/**
 * The songs in a playlist exported as CSV: Exportify's columns ("Track Name",
 * "Artist Name(s)", "Duration (ms)") or the plainer "Title"/"Artist"/"Duration" others use.
 */
export function parseCsv(text: string, name = 'Imported from Spotify'): SourceList | null {
  const r = rows(text);
  if (r.length < 2) return null;
  const head = cells(r[0]).map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const ti = col('track name', 'title', 'song', 'track', 'song name', 'name');
  const ai = col('artist name(s)', 'artist names', 'artist', 'artists', 'artist name');
  const di = col('duration (ms)', 'duration_ms', 'duration');
  if (ti < 0 || ai < 0) return null;
  const songs: SourceSong[] = [];
  for (const line of r.slice(1)) {
    const c = cells(line);
    const title = (c[ti] || '').trim(), artist = (c[ai] || '').replace(/;/g, ', ').trim();
    if (!title || !artist) continue;
    let d = Number(c[di] ?? 0) || 0;
    if (d && d < 10_000) d *= 1000; // seconds, not milliseconds
    if (di >= 0 && /^\d+:\d{2}$/.test((c[di] || '').trim())) { const [mm, ss] = c[di].trim().split(':').map(Number); d = (mm * 60 + ss) * 1000; }
    songs.push({ title, artist, durationMs: d });
  }
  return songs.length ? { name, songs } : null;
}

/** The first credited artist ("Burna Boy, Ed Sheeran" → "Burna Boy"). */
export const leadArtist = (a: string) => a.split(/,|&| x | feat\.? | ft\.? /i)[0].trim();

/** What to search the catalogue for: the lead artist and the title without its "(feat. …)" or " - Remastered". */
export function searchFor(s: SourceSong): string {
  const title = s.title.replace(/\s*[([](feat|ft|with)\.?[^)\]]*[)\]]/gi, '').replace(/\s+-\s+(\d{4}\s+)?remaster(ed)?.*$/i, '').trim();
  return `${leadArtist(s.artist)} ${title}`.slice(0, 100);
}

/** The catalogue song that is this song, or null: same title words, same artist, close in length. */
export function pickCatalogue(s: SourceSong, hits: CTrack[]): CTrack | null {
  const song = { title: s.title.replace(/\s+-\s+(\d{4}\s+)?remaster(ed)?.*$/i, ''), artist: leadArtist(s.artist), duration: Math.round(s.durationMs / 1000) };
  const best = bestMatch(song, hits.map((h) => ({ id: String(h.id), title: h.title, artist: h.artist, duration: h.duration })), 0.7);
  return best ? hits.find((h) => String(h.id) === best.id) || null : null;
}
