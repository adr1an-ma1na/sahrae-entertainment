import type { DzAlbum } from './deezer';

/**
 * The soundtrack of a film or series, from the catalogue Sauti plays (2026-12-05): a film's
 * page offers its music, and Sauti shows the soundtracks of what was watched. Only the
 * soundtrack of THAT title: "Dune" is not "Dune: Part Two", and a karaoke, piano or
 * tribute album of its songs is not its soundtrack. Pure, for sauti-check.mjs.
 */

const fold = (s: string) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/** Says the album is a film's or a series' music. */
const MARK = /\b(soundtrack|original motion picture|motion picture|original score|score from|music from|original series|ost|from the (netflix|amazon|apple|hbo|disney|series|film|movie)|the album)\b/i;
/**
 * The words the studios' own releases use. A bare "<Title> Soundtrack" is, in the
 * catalogue, as often someone else's upload ("Gladiator II Soundtrack" by a DJ, measured
 * 2026-12-05), so it does not count.
 */
const OFFICIAL = /\b(original (motion picture |television |series |film |broadway |cast )?(soundtrack|score|recording)|music from (and inspired by )?(the )?|soundtrack from the|the (original )?soundtrack|the album|motion picture soundtrack|original score|from the (netflix|amazon|apple|hbo|disney\+?|hulu|prime video)\b|(netflix|amazon|apple tv\+?|hbo|disney\+?) (original )?(series|film|movie))/i;
/** Music about the title, not its own. */
const NOT_IT = /\b(karaoke|tribute|piano|lullab(y|ies)|cover(s|ed)?|instrumental versions?|8[ -]?bit|workout|best of|highlights|inspirations?|comic book|unofficial|guitar|cello|orchestral versions?|ringtones?|remixes|music box|lofi|lo-fi|chill)\b/i;
/** "Inspired" is someone else's album, except the studio's own "Music From And Inspired By". */
const inspiredOnly = (t: string) => /\binspired\b/i.test(t) && !/music from and inspired by/i.test(t);

/** The title an album is the soundtrack of: brackets and the words that say "soundtrack" taken away. */
export function soundtrackOf(albumTitle: string): string | null {
  if (!OFFICIAL.test(albumTitle) || NOT_IT.test(albumTitle) || inspiredOnly(albumTitle)) return null;
  let t = albumTitle;
  // "Music From The Motion Picture Top Gun" puts the title last.
  const lead = t.match(/^\s*(?:original\s+)?(?:music|songs|soundtrack)\s+from\s+(?:the\s+)?(?:original\s+)?(?:motion picture|film|movie|series|netflix series)\s*[:\-–]?\s*(.+)$/i);
  if (lead) t = lead[1];
  t = t.replace(/\(.*?\)|\[.*?\]/g, ' ');
  // Cut where the soundtrack words start: "Stranger Things: Soundtrack from the Netflix Series".
  const at = t.search(new RegExp(`(\\s[:\\-–]\\s?|:\\s*|\\s)(${MARK.source})`, 'i'));
  if (at > 0) t = t.slice(0, at);
  t = t.replace(/\s[-–:]\s*$/, '').replace(/[\s:]+the\s*$/i, '');
  const core = fold(t);
  return core || null;
}

/** The title's own words, the way soundtrackOf gives them ("Spider-Man: No Way Home" → "spider man no way home"). */
export const titleCore = (title: string) => fold(title);

/** Every soundtrack album of this title among search results: albums before singles, then the catalogue's order. */
export function soundtrackCandidates(title: string, list: DzAlbum[]): DzAlbum[] {
  const want = titleCore(title);
  if (!want) return [];
  const same = list.filter((a) => soundtrackOf(a.title) === want);
  const full = (a: DzAlbum) => a.type === 'album' || a.type === 'compile';
  return [...same.filter(full), ...same.filter((a) => !full(a))];
}

/** The soundtrack album for this title among search results, or null. */
export function pickSoundtrack(title: string, list: DzAlbum[]): DzAlbum | null {
  return soundtrackCandidates(title, list)[0] || null;
}

/**
 * Of soundtracks with the same name, the one from the title's year: a remake shares its
 * name (The Lion King, 1994 and 2019). Within a year either side; otherwise the nearest.
 */
export function byYear<T extends { year: number }>(list: T[], year: number): T | null {
  if (!list.length) return null;
  if (!year) return list[0];
  const known = list.filter((a) => a.year > 0);
  if (!known.length) return list[0];
  return [...known].sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year))[0];
}
