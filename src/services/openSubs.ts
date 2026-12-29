/**
 * Sahrae's own subtitles, for a server whose player offers none (owner,
 * 2026-12-09: "each server across board, not some"). One file per language from
 * the public OpenSubtitles catalogue (the keyless add-on Stremio uses; answers
 * any origin), found by the title's IMDb id. The apps hand the list to the
 * server's frame (frame-options.js, {sahrae:'sub-files'}), which shows the file
 * picked on the film itself. The website cannot reach into a server's frame.
 *
 * The files are matched to the episode, not to the exact copy a server plays,
 * so a few may run a little early or late.
 */
export interface SubFile {
  label: string;
  url: string;
  /** Anime: every file in this language for the episode; the player keeps the one as long as its video. */
  alts?: string[];
}

const API = 'https://opensubtitles-v3.strem.io/subtitles';
const HOSTS = /^https:\/\/([a-z0-9-]+\.)*strem\.io\//i;
// OpenSubtitles' own codes that the language-name table does not know.
const ODD: Record<string, string> = { pob: 'Portuguese (Brazil)', scc: 'Serbian', chi: 'Chinese', ze: 'Chinese (bilingual)', pom: 'Portuguese (Mozambique)' };
const names = (() => { try { return new Intl.DisplayNames(['en'], { type: 'language' }); } catch { return null; } })();

export function subLabel(code: string): string {
  const c = String(code || '').toLowerCase();
  if (ODD[c]) return ODD[c];
  try { const n = names?.of(c); if (n && n.toLowerCase() !== c) return n; } catch { /* unknown code */ }
  return c.toUpperCase();
}

/** The address of the list for a film or an episode. Null without an IMDb id. */
export function subsUrl(imdb: string | null | undefined, type: 'movie' | 'tv', season?: number, episode?: number): string | null {
  if (!imdb || !/^tt\d{5,10}$/.test(imdb)) return null;
  return type === 'tv' ? `${API}/series/${imdb}:${season || 1}:${episode || 1}.json` : `${API}/movie/${imdb}.json`;
}

/**
 * The answer, made into one file per language (the catalogue lists the most
 * downloaded first, so the first of each language is kept). English first, then
 * `prefer` (a language name the viewer chose before), then A to Z.
 */
export function pickSubs(answer: unknown, prefer?: string | null): SubFile[] {
  const list = (answer as { subtitles?: unknown })?.subtitles;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>(), out: SubFile[] = [];
  for (const x of list) {
    const s = x as { url?: unknown; lang?: unknown };
    if (typeof s?.url !== 'string' || typeof s.lang !== 'string' || !HOSTS.test(s.url)) continue;
    const label = subLabel(s.lang);
    if (seen.has(label)) continue;
    seen.add(label);
    out.push({ label, url: s.url });
  }
  const p = (prefer || '').toLowerCase();
  const rank = (f: SubFile) => (f.label === 'English' ? 0 : p && f.label.toLowerCase().startsWith(p) ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label)).slice(0, 40);
}

const cache = new Map<string, Promise<SubFile[]>>();
export function fetchSubFiles(url: string | null, prefer?: string | null): Promise<SubFile[]> {
  if (!url) return Promise.resolve([]);
  const hit = cache.get(url);
  if (hit) return hit;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = setTimeout(() => ctl?.abort(), 9000);
  const p: Promise<SubFile[]> = fetch(url, { signal: ctl?.signal })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((j) => { clearTimeout(t); const l = pickSubs(j, prefer); if (!l.length) cache.delete(url); return l; });
  cache.set(url, p);
  return p;
}

export type Cue = [start: number, end: number, text: string];
const secs = (s: string) => {
  const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/.exec(s);
  return m ? +(m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + +m[4] / 10 ** m[4].length : NaN;
};
/** SRT or WebVTT text to cues (as public/frame-options.js reads them in a server's player). */
export function parseCues(text: string): Cue[] {
  const out: Cue[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n'), i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, z] = lines[i].split('-->').map(secs);
    const t = lines.slice(i + 1).join('\n').replace(/\{[^}]*\}|<\/?font[^>]*>/gi, '').trim();
    if (a >= 0 && z > a && t) out.push([a, z, t]);
  }
  return out;
}
/** How far a file is from this cut: it should end as the video does. */
export function fitOf(cues: Cue[], duration: number): number {
  const last = cues.length ? cues[cues.length - 1][1] : 0;
  return !last ? 1e6 : last > duration + 3 ? 500 + last - duration : duration - last;
}
/** The file made for this cut; the first is kept unless another is clearly nearer. */
export function bestCues(all: Cue[][], duration: number): Cue[] {
  let b = 0;
  for (let i = 1; i < all.length; i++) if (fitOf(all[i], duration) < fitOf(all[b], duration) - 4) b = i;
  return all[b] || [];
}
export function loadCues(f: SubFile, duration: number): Promise<Cue[]> {
  return Promise.all((f.alts?.length ? f.alts : [f.url]).map((u) => fetch(u).then((r) => (r.ok ? r.text() : '')).then(parseCues, () => [])))
    .then((all) => bestCues(all, duration));
}
