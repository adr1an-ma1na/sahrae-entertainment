/**
 * The Concierge, as a consultation (owner, 2026-12-08: "this concierge function is not
 * premium in decision making ... better probing could be done"). Before, two rows of
 * chips gave a row of posters. Now it asks what a good host would ask, one question at a
 * time, and answers with one pick it can defend, the reasons in words, and two more if
 * that one is not it:
 *
 *   Who's watching?        alone, a date, the family with children, friends round
 *   How long have you got? an episode or a film that fits (discoverCore TIMES)
 *   What's the mood?       the moods that suit the company (no horror with children)
 *   Familiar or a find?    a crowd favourite, a hidden gem, the very best, or new
 *
 * Every answer changes the search itself (TMDB discover), not just the order: children
 * get films certified G or PG in the US and no horror or thrillers; a date leaves out
 * animation and children's titles; a hidden gem is rated highly by few; "something new"
 * is the last eighteen months. Then the results are ranked for the answers given, and
 * titles passed over in a face-off lately go to the back. Pure; concierge-check.mjs.
 */
import { MOODS, TIMES, quickPickQuery, type Mood, type TimeSlot } from './discoverCore.ts';
import type { MediaItem } from './tmdb.ts';

export type Company = 'solo' | 'date' | 'family' | 'friends';
export type Appetite = 'crowd' | 'gem' | 'acclaimed' | 'fresh';
export interface Consult { company: Company; time: TimeSlot; mood: Mood; appetite: Appetite }
export type Step = 'company' | 'time' | 'mood' | 'appetite';
export const STEPS: Step[] = ['company', 'time', 'mood', 'appetite'];

export const QUESTIONS: Record<Step, string> = {
  company: "Who's watching tonight?",
  time: 'How long have you got?',
  mood: "What's the mood?",
  appetite: 'Something familiar, or a find?',
};

export const COMPANY: { id: Company; label: string; hint: string }[] = [
  { id: 'solo', label: 'Just me', hint: 'My pick, my pace' },
  { id: 'date', label: 'Date night', hint: 'Something to share' },
  { id: 'family', label: 'The family', hint: 'Safe for the children' },
  { id: 'friends', label: 'Friends round', hint: 'Good with a crowd' },
];

export const APPETITE: { id: Appetite; label: string; hint: string }[] = [
  { id: 'crowd', label: 'A crowd favourite', hint: 'Loved by millions' },
  { id: 'gem', label: 'A hidden gem', hint: 'Brilliant, barely seen' },
  { id: 'acclaimed', label: 'The very best', hint: 'Top rated of its kind' },
  { id: 'fresh', label: 'Something new', hint: 'The last year and a half' },
];

/** The moods that suit the company: no horror or romance offered for the children. */
export function moodsFor(company: Company): typeof MOODS {
  if (company === 'family') return MOODS.filter((m) => m.id !== 'scary' && m.id !== 'romantic');
  if (company === 'date') return MOODS.filter((m) => m.id !== 'family');
  return MOODS;
}

export const DEFAULT_CONSULT: Consult = { company: 'solo', time: 95, mood: 'light', appetite: 'crowd' };

/** A remembered consultation made sense of: a mood the company no longer allows falls back. */
export function settle(c: Partial<Consult>): Consult {
  const company = COMPANY.some((x) => x.id === c.company) ? c.company! : DEFAULT_CONSULT.company;
  const time = TIMES.some((x) => x.id === c.time) ? c.time! : DEFAULT_CONSULT.time;
  const moods = moodsFor(company);
  const mood = moods.some((x) => x.id === c.mood) ? c.mood! : moods[0].id;
  const appetite = APPETITE.some((x) => x.id === c.appetite) ? c.appetite! : DEFAULT_CONSULT.appetite;
  return { company, time, mood, appetite };
}

const isoDaysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);

/** The TMDB discover search for a consultation. */
export function consultQuery(c: Consult, now = new Date()): { type: 'movie' | 'tv'; params: Record<string, string> } {
  const base = quickPickQuery(c.time, c.mood);
  const p: Record<string, string> = { ...base.params };
  const film = base.type === 'movie';
  if (c.company === 'family') {
    // G or PG exactly: 'certification.lte' lets in unrated (NR) titles, stand-up specials among them.
    if (film) { p.certification_country = 'US'; p.certification = 'G|PG'; p.without_genres = '27,53,80'; }
    else {
      // Series have no G/PG in TMDB's search, so "safe for the children" means made for
      // families or children (QA, 2026-12-10: Archer and Married... with Children came up).
      // The mood's genre must be there too (AND), when it is one family shows have.
      const mood = (p.with_genres || '').split(/[|,]/)[0];
      p.with_genres = mood && mood !== '10751' && mood !== '10762' ? `${mood},10751` : '10751|10762';
      p.without_genres = '80,9648,18,10768';
    }
  }
  if (c.company === 'date') p.without_genres = film ? '16,10751' : '16,10751,10762';
  switch (c.appetite) {
    case 'crowd':
      p['vote_count.gte'] = film ? '2000' : '800'; p.sort_by = 'popularity.desc'; break;
    case 'gem':
      p['vote_average.gte'] = '7.2'; p['vote_count.gte'] = '150'; p['vote_count.lte'] = film ? '2500' : '1200'; p.sort_by = 'vote_average.desc'; break;
    case 'acclaimed':
      p['vote_average.gte'] = '7.6'; p['vote_count.gte'] = film ? '1500' : '600'; p.sort_by = 'vote_average.desc'; break;
    case 'fresh':
      p[film ? 'primary_release_date.gte' : 'first_air_date.gte'] = isoDaysAgo(now, 540);
      p['vote_count.gte'] = '40'; p['vote_average.gte'] = '6.3'; p.sort_by = 'popularity.desc'; break;
  }
  return { type: base.type, params: p };
}

/** A looser search for when the strict one finds too little: same company and length, any standing. */
export function widerQuery(c: Consult, now = new Date()): { type: 'movie' | 'tv'; params: Record<string, string> } {
  const q = consultQuery({ ...c, appetite: 'crowd' }, now);
  q.params['vote_count.gte'] = '150';
  return q;
}

export interface Ranked { item: MediaItem & { vote_count?: number; popularity?: number }; score: number; reasons: string[] }

const MOOD_GENRES: Record<Mood, number[]> = {
  light: [35], thrilling: [53, 28, 80, 10759], feelgood: [10751, 10749, 35], mindbending: [878, 9648, 10765],
  scary: [27, 9648], romantic: [10749, 18], family: [10751, 16, 10762],
};
const year = (m: MediaItem) => Number((m.release_date || m.first_air_date || '').slice(0, 4)) || 0;
const fmtVotes = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}k` : String(n));

/**
 * The results, best for these answers first, each with the reasons it was chosen.
 * `seen`: titles passed over lately (faceoff.ts), sent to the back, not dropped.
 */
export function rankConsult(items: (MediaItem & { vote_count?: number; popularity?: number })[], c: Consult, seen: Record<string, number> = {}, now = new Date()): Ranked[] {
  const thisYear = now.getFullYear();
  const n = Math.max(1, items.length);
  const moodLabel = MOODS.find((m) => m.id === c.mood)?.label || '';
  const timeLabel = TIMES.find((t) => t.id === c.time)?.label || '';
  const out = items.filter((m) => m && (m.title || m.name)).map((m, i) => {
    const rating = m.vote_average ?? 0;
    const votes = m.vote_count ?? 0;
    const order = (n - i) / n; // TMDB's own order for the sort asked for
    let score = rating + order * 1.5;
    if (c.appetite === 'gem') score += rating * 0.25 - Math.min(1, votes / 5000);
    if (c.appetite === 'acclaimed') score += rating * 0.4;
    if (c.appetite === 'fresh') score += Math.max(0, 2 - (thisYear - year(m))) * 0.6;
    if (c.appetite === 'crowd') score += Math.min(1.5, Math.log10(1 + votes) / 3);
    const moodHit = (m.genre_ids || []).some((g) => MOOD_GENRES[c.mood].includes(g));
    if (moodHit) score += 0.6;
    if (!m.backdrop_path) score -= 1.5; // a pick needs a picture to make its case
    if (seen[String(m.id)]) score -= 6;

    const reasons: string[] = [];
    reasons.push(c.time <= 60 ? `Episodes fit your ${timeLabel}` : c.time === 999 ? 'A long one, for a long night' : `Fits your ${timeLabel}`);
    if (moodHit && moodLabel) reasons.push(`${moodLabel}, as you asked`);
    if (c.company === 'family') reasons.push(m.media_type === 'tv' ? 'Kept clear of crime and dark mysteries' : 'Rated G or PG: fine for the children');
    if (c.company === 'date' && (m.genre_ids || []).some((g) => g === 10749 || g === 35)) reasons.push('Easy to share on a date');
    if (c.company === 'friends' && (m.genre_ids || []).some((g) => [35, 28, 27, 53, 10759].includes(g))) reasons.push('Plays well with a crowd');
    if (c.appetite === 'gem' && votes) reasons.push(`Rated ${rating.toFixed(1)}, yet only ${fmtVotes(votes)} have rated it`);
    else if (c.appetite === 'fresh' && year(m)) reasons.push(year(m) >= thisYear ? 'Out this year' : `New, from ${year(m)}`);
    else if (votes) reasons.push(`Rated ${rating.toFixed(1)} by ${fmtVotes(votes)} viewers`);
    return { item: m, score, reasons };
  });
  return out.sort((a, b) => b.score - a.score);
}

/** The answers in a line: "Just me · 1½ hours · Thrilling · A hidden gem". */
export function summary(c: Consult): string[] {
  return [
    COMPANY.find((x) => x.id === c.company)?.label || '',
    TIMES.find((x) => x.id === c.time)?.label || '',
    MOODS.find((x) => x.id === c.mood)?.label || '',
    APPETITE.find((x) => x.id === c.appetite)?.label || '',
  ].filter(Boolean);
}
