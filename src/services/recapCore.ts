/**
 * "Your month in Sauti" (2026-12-05): a listener's month told back to them, to keep and
 * to share. Built from a log of plays kept on the device (services/recap.ts); pure here,
 * so sauti-check.mjs runs it on made-up months.
 *
 * A play counts when it lasted 30 seconds, or half the song if that is shorter (the
 * same line Spotify draws for a stream). Minutes are the minutes actually listened.
 */

export type Play = { at: number; artist: string; title: string; art?: string; secs: number; dur: number };

export const KEEP_DAYS = 120;
export const KEEP_MAX = 6000;

export const counts = (p: Play) => p.secs >= Math.min(30, (p.dur || 60) / 2);

/** The log with this play added: older than KEEP_DAYS, or past KEEP_MAX, falls away. */
export function addPlay(log: Play[], p: Play, now = Date.now()): Play[] {
  if (!p.artist || !p.title || !(p.secs > 0)) return log;
  const cut = now - KEEP_DAYS * 86_400_000;
  const kept = log.filter((x) => x.at >= cut);
  kept.push({ ...p, secs: Math.round(p.secs), dur: Math.round(p.dur || 0) });
  return kept.length > KEEP_MAX ? kept.slice(kept.length - KEEP_MAX) : kept;
}

export type Recap = {
  year: number; month: number; // month 0-11
  minutes: number; plays: number; songsHeard: number; artistsHeard: number;
  topSongs: { title: string; artist: string; art?: string; plays: number }[];
  topArtists: { artist: string; plays: number; minutes: number; art?: string }[];
  newArtists: number;           // first heard this month (within what the log remembers)
  daysListened: number;
  longestStreak: number;        // days in a row
  partOfDay: 'mornings' | 'afternoons' | 'evenings' | 'late nights';
};

const key = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const dayOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

/** The recap of one month, in the device's own time zone; null when nothing was played in it. */
export function monthRecap(log: Play[], year: number, month: number): Recap | null {
  const from = new Date(year, month, 1).getTime();
  const to = new Date(year, month + 1, 1).getTime();
  const inMonth = log.filter((p) => p.at >= from && p.at < to);
  const counted = inMonth.filter(counts);
  if (!counted.length) return null;

  const songs = new Map<string, { title: string; artist: string; art?: string; plays: number }>();
  const artists = new Map<string, { artist: string; plays: number; secs: number; art?: string }>();
  const hours = [0, 0, 0, 0];
  const days = new Set<string>();
  for (const p of counted) {
    const sk = `${key(p.artist)}|${key(p.title)}`;
    const s = songs.get(sk) || { title: p.title, artist: p.artist, art: p.art, plays: 0 };
    s.plays++; if (!s.art && p.art) s.art = p.art;
    songs.set(sk, s);
    const ak = key(p.artist);
    const a = artists.get(ak) || { artist: p.artist, plays: 0, secs: 0, art: p.art };
    a.plays++; a.secs += p.secs;
    artists.set(ak, a);
    const h = new Date(p.at).getHours();
    hours[h >= 5 && h < 12 ? 0 : h >= 12 && h < 17 ? 1 : h >= 17 && h < 22 ? 2 : 3]++;
    days.add(dayOf(p.at));
  }
  // Every second listened counts towards the minutes, a skipped song's too.
  const minutes = Math.round(inMonth.reduce((n, p) => n + p.secs, 0) / 60);

  const before = new Set(log.filter((p) => p.at < from && counts(p)).map((p) => key(p.artist)));
  const newArtists = [...artists.keys()].filter((k) => !before.has(k)).length;

  // The longest run of days in a row with something played.
  let longest = 0, run = 0;
  for (let d = new Date(year, month, 1); d.getTime() < to; d.setDate(d.getDate() + 1)) {
    if (days.has(dayOf(d.getTime()))) { run++; longest = Math.max(longest, run); } else run = 0;
  }

  const bySongs = [...songs.values()].sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title));
  const byArtists = [...artists.values()].sort((a, b) => b.plays - a.plays || b.secs - a.secs || a.artist.localeCompare(b.artist));
  const parts = ['mornings', 'afternoons', 'evenings', 'late nights'] as const;
  return {
    year, month, minutes, plays: counted.length,
    songsHeard: songs.size, artistsHeard: artists.size,
    topSongs: bySongs.slice(0, 5),
    topArtists: byArtists.slice(0, 5).map((a) => ({ artist: a.artist, plays: a.plays, minutes: Math.round(a.secs / 60), art: a.art })),
    newArtists, daysListened: days.size, longestStreak: longest,
    partOfDay: parts[hours.indexOf(Math.max(...hours))],
  };
}

/**
 * Which month to tell: the month just ended, for its first week (as a recap arrives), and
 * the month so far after that. `ended` says which it is.
 */
export function recapMonthFor(now: Date): { year: number; month: number; ended: boolean } {
  if (now.getDate() <= 7) {
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return { year: d.getFullYear(), month: d.getMonth(), ended: true };
  }
  return { year: now.getFullYear(), month: now.getMonth(), ended: false };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m: number) => MONTHS[m] || '';

/** The words that go to WhatsApp with the picture, or alone where a picture cannot go. */
export function shareText(r: Recap, link: string): string {
  const top = r.topArtists[0]?.artist;
  const song = r.topSongs[0];
  const lines = [
    `My ${monthName(r.month)} in Sauti 🎧`,
    `${r.minutes.toLocaleString('en')} minutes of music${top ? `, mostly ${top}` : ''}.`,
    song ? `On repeat: ${song.title} by ${song.artist}.` : '',
    r.topArtists.length > 1 ? `Top artists: ${r.topArtists.slice(0, 3).map((a) => a.artist).join(', ')}.` : '',
    `Listen on Sahrae: ${link}`,
  ];
  return lines.filter(Boolean).join('\n');
}
