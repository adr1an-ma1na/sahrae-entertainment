/**
 * Audiobooks, fetched and remembered. What the books are and how a place in
 * one is kept is in audiobooksCore.ts; this is the network and the storage.
 *
 * Internet Archive (LibriVox collection): advancedsearch for shelves and
 * search, metadata/<id> for a book's chapters. Both answer any website.
 * Results are kept for a while (shelves 6 hours, books a week) so browsing
 * costs little data the second time.
 */
import { httpFetch } from './http';
import { Capacitor } from '@capacitor/core';
import { getEpisodesById, searchEpisodes } from './itunesPodcasts';
import {
  bigCoverFrom, bookFromDoc, chaptersFrom, inProgress, placeFrom, readersFrom, archiveQuery, oneEach, sameWork, LIBRARIES,
  bookFromPick, bookFromOpenLibrary, isInterview, OWN_SHOWS, libraryOf, bookFromWork, openLibraryQuery, recordingsOf, fewEach,
  type Book, type LibraryId, type BookDetail, type BookPlace, type Shelf,
} from './audiobooksCore';
import type { Track } from './ytmusic';

const PLACES_KEY = 'sahrae.audiobooks.places.v1';
const SAVED_KEY = 'sahrae.audiobooks.saved.v1';
const LANG_KEY = 'sahrae.audiobooks.lang.v1';
export const BOOKS_CHANGED = 'sahrae:audiobooks';

const read = <T,>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } window.dispatchEvent(new Event(BOOKS_CHANGED)); };

// ── Small cache, in memory and in session storage ──
const mem = new Map<string, { at: number; v: unknown }>();
async function cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.v as T;
  try {
    const s = JSON.parse(sessionStorage.getItem('ab:' + key) || 'null');
    if (s && Date.now() - s.at < ttl) { mem.set(key, s); return s.v as T; }
  } catch { /* none */ }
  const v = await load();
  const entry = { at: Date.now(), v };
  mem.set(key, entry);
  try { sessionStorage.setItem('ab:' + key, JSON.stringify(entry)); } catch { /* full */ }
  return v;
}

const FIELDS = ['identifier', 'title', 'creator', 'runtime', 'language', 'subject', 'publicdate', 'downloads', 'collection'];

/** Which library a search result belongs to, from the collections it is in. */
function libraryFromDoc(d: Record<string, unknown>, fallback?: LibraryId): LibraryId | undefined {
  const c = ([] as unknown[]).concat(d.collection ?? []).map(String);
  if (c.includes('gutenberg-audiobooks')) return 'gutenberg';
  if (c.includes('oldtimeradio')) return 'radio';
  if (c.includes('librivoxaudio')) return 'librivox';
  if (fallback) return fallback;
  return c.includes('audio_bookspoetry') || c.includes('naropa') ? 'archive' : undefined;
}

/** A page of books from one library: a shelf, a search, or both, in a language. */
export async function findBooks(opts: { shelf?: Shelf; search?: string; language?: string; library?: LibraryId; rows?: number; page?: number }): Promise<{ books: Book[]; total: number }> {
  // A hand-picked shelf (the bestsellers) needs no search.
  if (opts.shelf?.picks) return { books: opts.shelf.picks.map(bookFromPick), total: opts.shelf.picks.length };
  if (libraryOf(opts.library).openLibrary) return findOpenLibrary(opts);
  if (libraryOf(opts.library).shop) return opts.search ? { books: await findBestsellers(opts.search, opts.rows ?? 12), total: 0 } : { books: [], total: 0 };
  const q = archiveQuery(opts);
  const sort = opts.search ? 'downloads desc' : opts.shelf?.sort || 'downloads desc';
  // The Internet Archive's shelves: a few per author, so fetch more to fill the shelf.
  const varied = opts.library === 'archive' && !opts.search;
  const want = opts.rows ?? 24, page = opts.page ?? 1;
  const rows = varied ? want * 3 : want;
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&${FIELDS.map((f) => `fl[]=${f}`).join('&')}&sort[]=${encodeURIComponent(sort)}&rows=${rows}&page=${page}&output=json`;
  return cached(`find:${url}`, 6 * 3_600_000, async () => {
    const res = await httpFetch(url);
    if (!res.ok) throw new Error(`Archive search ${res.status}`);
    const j = await res.json();
    const docs: Record<string, unknown>[] = j?.response?.docs || [];
    const books = oneEach(docs.map((d) => bookFromDoc(d, libraryFromDoc(d, opts.library))).filter((b): b is Book => !!b));
    return { books: varied ? fewEach(books).slice(0, want) : books, total: Number(j?.response?.numFound) || 0 };
  });
}

/** Every library at once, for a search: the same words in each. */
export async function findEverywhere(search: string, language?: string): Promise<{ library: LibraryId; books: Book[] }[]> {
  const rows: Record<LibraryId, number> = { librivox: 30, openlibrary: 0, shop: 12, archive: 12, gutenberg: 18, radio: 12 };
  // Open Library's books are LibriVox recordings: LibriVox's results already have them.
  const all = await Promise.all(LIBRARIES.filter((l) => !l.openLibrary).map((l) =>
    l.shop ? findBestsellers(search, rows.shop).then((books) => ({ library: l.id, books })).catch(() => ({ library: l.id, books: [] as Book[] })) : findBooks({ library: l.id, search, language: l.languages ? language : undefined, rows: rows[l.id] }).then((r) => ({ library: l.id, books: r.books })).catch(() => ({ library: l.id, books: [] as Book[] })),
  ));
  // A bestseller that a free library has too is shown only there: free first.
  const free = all.filter((x) => !libraryOf(x.library).shop).flatMap((x) => x.books);
  return all
    .map((x) => (libraryOf(x.library).shop ? { ...x, books: x.books.filter((b) => !free.some((f) => sameWork(f, b))) } : x))
    .filter((x) => x.books.length);
}

/**
 * Open Library's shelves and search: works that link to a LibriVox recording,
 * as Open Library sorts them (trending, most read, highest rated), each
 * played from its most-listened recording in the language.
 */
export async function findOpenLibrary(opts: { shelf?: Shelf; search?: string; language?: string; rows?: number }): Promise<{ books: Book[]; total: number }> {
  const rows = opts.rows ?? 24;
  const sort = opts.search ? '' : opts.shelf?.sort || 'readinglog';
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(openLibraryQuery(opts))}${sort ? `&sort=${sort}` : ''}&fields=key,title,author_name,cover_i,ia&limit=${Math.round(rows * 2.5)}`;
  return cached(`olib:${opts.language || 'eng'}:${url}`, 6 * 3_600_000, async () => {
    const res = await httpFetch(url);
    if (!res.ok) throw new Error(`Open Library ${res.status}`);
    const j = await res.json();
    const docs: Record<string, unknown>[] = j?.docs || [];
    const recordings = await archiveItems([...new Set(docs.flatMap(recordingsOf))]);
    const books = oneEach(docs.map((d) => bookFromWork(d, recordings, opts.language || 'eng')).filter((b): b is Book => !!b));
    return { books: books.slice(0, rows), total: Number(j?.numFound) || 0 };
  });
}

/** Archive items by identifier, in a few look-ups (each id list kept short enough for a web address). Only playable ones. */
async function archiveItems(ids: string[]): Promise<Map<string, Book>> {
  const out = new Map<string, Book>();
  const groups: string[][] = [];
  // The Archive refuses a look-up of more than about 55 (400, 2026-11-19): 40 at a time.
  for (let i = 0; i < ids.length; i += 40) groups.push(ids.slice(i, i + 40));
  await Promise.all(groups.map(async (g) => {
    const q = `identifier:(${g.join(' OR ')}) AND format:(MP3)`;
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&${FIELDS.map((f) => `fl[]=${f}`).join('&')}&rows=${g.length}&output=json`;
    try {
      const res = await httpFetch(url);
      if (!res.ok) return;
      const j = await res.json();
      for (const d of (j?.response?.docs || []) as Record<string, unknown>[]) { const b = bookFromDoc(d, 'librivox'); if (b) out.set(b.id, b); }
    } catch { /* that group is left out */ }
  }));
  return out;
}

/** Books in print, from Open Library's catalogue: what the free libraries cannot have. */
export async function findBestsellers(search: string, rows = 12): Promise<Book[]> {
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(search)}&fields=key,title,author_name,cover_i,edition_count,first_publish_year&limit=${rows * 2}`;
  return cached(`ol:${url}`, 6 * 3_600_000, async () => {
    const res = await httpFetch(url);
    if (!res.ok) throw new Error(`Open Library ${res.status}`);
    const j = await res.json();
    return oneEach(((j?.docs || []) as Record<string, unknown>[]).map(bookFromOpenLibrary).filter((b): b is Book => !!b)).slice(0, rows);
  });
}

/** What a bestseller is about, from Open Library. */
export async function aboutBestseller(book: Book): Promise<string> {
  const work = book.id.replace(/^ol:/, '');
  return cached(`olw:${work}`, 7 * 86_400_000, async () => {
    const res = await httpFetch(`https://openlibrary.org/works/${encodeURIComponent(work)}.json`);
    if (!res.ok) return '';
    const j = await res.json();
    const d = typeof j?.description === 'string' ? j.description : j?.description?.value || '';
    // Open Library descriptions often end with source notes and links.
    return String(d).replace(/\(\[source\]\[\d+\]\)/g, '').replace(/\n-{3,}[\s\S]*$/, '').replace(/\[(\d+)\]:\s*\S+/g, '').trim();
  });
}

/** Free audio from a bestseller's author: their own show, and interviews with them on other shows. */
export async function authorAudio(book: Book): Promise<{ show?: { name: string; episodes: Track[] }; talks: Track[] }> {
  return cached(`aa:${book.id}`, 86_400_000, async () => {
    const own = OWN_SHOWS[book.author];
    const [episodes, found] = await Promise.all([
      own ? getEpisodesById(own.id, 12).catch(() => [] as Track[]) : Promise.resolve([] as Track[]),
      searchEpisodes(book.author, 50).catch(() => [] as Track[]),
    ]);
    const talks = found.filter((t) => isInterview({ title: t.title, artist: t.artist, duration: t.duration || 0, description: t.description }, book)
      && !episodes.some((e) => e.id === t.id) && !(own && t.artist === own.name)).slice(0, 12);
    // Spoken word: the player's skip back and ahead, and not counted as music taste.
    const pod = (t: Track): Track => ({ ...t, isPodcast: true });
    return { show: own && episodes.length ? { name: own.name, episodes: episodes.slice(0, 10).map(pod) } : undefined, talks: talks.map(pod) };
  });
}

/** Open a library or store page: in the browser on the website, through the app's checked handover on a phone. */
export function openOutside(url: string): void {
  if (Capacitor.isNativePlatform()) {
    try { fetch(`https://localhost/__openext?url=${encodeURIComponent(url)}`, { cache: 'no-store' }).catch(() => {}); } catch { /* ignore */ }
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

/** Other recordings of the same book (other readers, a computer voice), in LibriVox and Gutenberg, most listened first. */
export async function otherRecordings(book: Book): Promise<Book[]> {
  const surname = book.author.split(/\s+/).pop()?.replace(/[()":\\]/g, ' ') || '';
  const title = book.title.replace(/[()":\\]/g, ' ').trim();
  const q = `(collection:librivoxaudio OR collection:gutenberg-audiobooks) AND format:(MP3) AND title:(${title}) AND creator:(${surname})`;
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&${FIELDS.map((f) => `fl[]=${f}`).join('&')}&sort[]=downloads+desc&rows=12&output=json`;
  return cached(`others:${book.id}`, 7 * 86_400_000, async () => {
    const res = await httpFetch(url);
    if (!res.ok) return [];
    const j = await res.json();
    return (j?.response?.docs || []).map((d: Record<string, unknown>) => bookFromDoc(d, libraryFromDoc(d))).filter((b: Book | null): b is Book => !!b && b.id !== book.id && sameWork(b, book));
  });
}

/** A book's chapters, readers, description and cover. */
export async function getBook(book: Book): Promise<BookDetail> {
  return cached(`book:${book.id}`, 7 * 86_400_000, async () => {
    const res = await httpFetch(`https://archive.org/metadata/${encodeURIComponent(book.id)}`);
    if (!res.ok) throw new Error(`Archive item ${res.status}`);
    const j = await res.json();
    const files: Record<string, unknown>[] = Array.isArray(j?.files) ? j.files : [];
    const md = j?.metadata || {};
    const description = String(Array.isArray(md.description) ? md.description.join('\n') : md.description || '');
    const merged = bookFromDoc({ ...md, identifier: book.id, downloads: book.downloads }, book.library) || book;
    return {
      ...book, ...merged,
      runtime: merged.runtime || book.runtime,
      description,
      chapters: chaptersFrom(book.id, files),
      readers: readersFrom(description),
      // The recording's own art: Open Library's cover is any edition's (a library scan of a stage
      // adaptation for A Christmas Carol, 2026-11-19), fine small on a card, not large over what is heard.
      cover: bigCoverFrom(book.id, files),
    };
  });
}

/** The chapters as the player's queue: each a direct audio file, with podcast transport (skip back and ahead). */
export function chapterTracks(d: BookDetail, artwork: string): Track[] {
  return d.chapters.map((c) => ({
    id: `ab:${d.id}:${c.index}`,
    title: c.title,
    artist: `${d.title} · ${d.author}`,
    artwork,
    artworkLarge: artwork,
    duration: c.duration,
    audioUrl: c.url,
    isPodcast: true,
  }));
}

/** The queue source naming a book, so the tracker knows whose place to keep. */
export const sourceFor = (id: string) => `Audiobook:${id}`;
export const bookIdFromSource = (src: string | null | undefined) => (src && src.startsWith('Audiobook:') ? src.slice(10) : null);

// ── Places and the library ──
export const places = (): Record<string, BookPlace> => read<Record<string, BookPlace>>(PLACES_KEY, {});
export const placeOf = (id: string): BookPlace | undefined => places()[id];
export const listening = (): BookPlace[] => inProgress(places(), Date.now());

/** Keep where the listener is in a book. */
export function keepPlace(book: Book, chapterCount: number, chapter: number, position: number, duration: number): void {
  const all = places();
  const was = all[book.id];
  const next = placeFrom(book, chapterCount, chapter, position, duration, Date.now());
  // Marked finished stays finished while the listening carries on at or past that place;
  // going back to an earlier chapter starts it again (QA: undone within ten seconds).
  if (was?.finished && !next.finished && chapter >= was.chapter) next.finished = true;
  all[book.id] = next;
  // At most 200 books remembered, the most recent.
  const keep = Object.values(all).sort((a, b) => b.updated - a.updated).slice(0, 200);
  write(PLACES_KEY, Object.fromEntries(keep.map((p) => [p.id, p])));
}
export function markFinished(book: Book, finished: boolean): void {
  const all = places();
  const p = all[book.id] || placeFrom(book, 1, 0, 0, 0, Date.now());
  all[book.id] = { ...p, finished, chapter: finished ? p.chapter : 0, position: finished ? p.position : 0, updated: Date.now() };
  write(PLACES_KEY, all);
}

export const saved = (): Book[] => read<Book[]>(SAVED_KEY, []);
export const isSaved = (id: string) => saved().some((b) => b.id === id);
export function toggleSaved(book: Book): void {
  const list = saved();
  write(SAVED_KEY, list.some((b) => b.id === book.id) ? list.filter((b) => b.id !== book.id) : [book, ...list].slice(0, 300));
}

/** The book now in the player, so the tracker can keep its place. */
let active: { book: Book; chapters: number } | null = null;
export function setActiveBook(d: BookDetail): void { active = { book: { id: d.id, title: d.title, author: d.author, runtime: d.runtime, language: d.language, subjects: d.subjects.slice(0, 6), added: d.added, downloads: d.downloads, library: d.library }, chapters: d.chapters.length }; }
export const activeBook = () => active;

const RATE_KEY = 'sahrae.audiobooks.rate.v1';
export const bookRate = (): number => read<number>(RATE_KEY, 1);
export const keepBookRate = (r: number) => write(RATE_KEY, r);

const LIBRARY_KEY = 'sahrae.audiobooks.library.v1';
export const chosenLibrary = (): LibraryId => { const v = read<string>(LIBRARY_KEY, 'librivox'); return LIBRARIES.some((l) => l.id === v) ? (v as LibraryId) : 'librivox'; };
export const chooseLibrary = (id: LibraryId) => write(LIBRARY_KEY, id);

export const chosenLanguage = (): string => read<string>(LANG_KEY, 'eng');
export const chooseLanguage = (code: string) => write(LANG_KEY, code);
