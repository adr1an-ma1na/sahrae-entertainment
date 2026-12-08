/**
 * Sauti DJ, the parts that reach out (djCore.ts decides the set): the new songs it can
 * offer, and its voice.
 *
 * New songs come from the stations of the listener's own artists (upNext.artistStation,
 * the same scoring as Up next), so "new for you" is close to what they play, never a
 * chart. The voice is the phone's own text-to-speech in the Android app (MainActivity,
 * /__tts) and the browser's speech synthesis on the web; where neither speaks, the line
 * is still shown in Now Playing.
 */
import { Capacitor } from '@capacitor/core';
import { artistNamed } from './sautiMixes';
import { artistStation, type StationContext } from './upNext';
import { asTrack } from './resolveYt';
import type { DjFresh, DjStyle } from './djCore';
import { GENRES, GENRE_GROUPS } from './genres';
import { artistKey } from './taste';

const FRESH_TTL = 30 * 60_000;
let fresh: { key: string; at: number; list: DjFresh[] } | null = null;

/** Songs to offer as new, from up to four of the listener's artists, taken in turn. */
export async function djDiscoveries(artists: string[], ctx: StationContext = {}): Promise<DjFresh[]> {
  const names = artists.slice(0, 4);
  const key = names.join('|');
  if (!names.length) return [];
  if (fresh && fresh.key === key && Date.now() - fresh.at < FRESH_TTL) return fresh.list;
  const per = await Promise.all(names.map(async (name) => {
    const artist = await artistNamed(name).catch(() => null);
    if (!artist) return [] as DjFresh[];
    const list = await artistStation(artist, 16, ctx).catch(() => []);
    return list.map((t) => ({ t: asTrack(t), because: artist.name }));
  }));
  const list: DjFresh[] = [];
  for (let i = 0; i < 16; i++) for (const l of per) if (l[i]) list.push(l[i]);
  if (list.length) fresh = { key, at: Date.now(), list };
  return list;
}

// ── The voice ─────────────────────────────────────────────────────────────────
const VOICE_KEY = 'sahrae.dj.voice';
export const DJ_VOICE_CHANGE = 'sahrae:djvoice';
export const djVoiceOn = (): boolean => { try { return localStorage.getItem(VOICE_KEY) !== '0'; } catch { return true; } };
export function setDjVoice(on: boolean): void {
  try { localStorage.setItem(VOICE_KEY, on ? '1' : '0'); } catch { /* this session only */ }
  if (!on) djQuiet();
  try { window.dispatchEvent(new Event(DJ_VOICE_CHANGE)); } catch { /* no window */ }
}

/** About how long a line takes to say, for the native voice, which does not report its end. */
export const sayMs = (text: string) => Math.min(12_000, 900 + text.trim().split(/\s+/).length * 360);

/** A voice on this device, English, and its own rather than a network one where there is a choice. */
function voice(): SpeechSynthesisVoice | null {
  const all = window.speechSynthesis?.getVoices() || [];
  const en = all.filter((v) => /^en[-_]/i.test(v.lang));
  return en.find((v) => v.localService && /GB|UK/i.test(v.lang + v.name)) || en.find((v) => v.localService) || en[0] || null;
}

/** Say a line. Resolves when it is said (or should have been), never rejects. */
export function djSay(text: string): Promise<void> {
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  if (Capacitor.isNativePlatform()) {
    return fetch(`https://localhost/__tts?text=${encodeURIComponent(text)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { ok?: boolean } | null) => (j?.ok ? wait(sayMs(text)) : undefined))
      .catch(() => undefined);
  }
  const ss = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!ss) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let done = false;
    const end = () => { if (!done) { done = true; resolve(); } };
    try {
      const u = new SpeechSynthesisUtterance(text);
      const v = voice();
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-GB';
      u.rate = 1.03;
      u.onend = end; u.onerror = end;
      ss.cancel();
      ss.speak(u);
    } catch { end(); }
    setTimeout(end, sayMs(text) + 4000);
  });
}

/** Stop talking (the DJ was turned off, or the voice was). */
export function djQuiet(): void {
  if (Capacitor.isNativePlatform()) { void fetch('https://localhost/__tts?stop=1').catch(() => {}); return; }
  try { window.speechSynthesis?.cancel(); } catch { /* none */ }
}

// ── Styles ────────────────────────────────────────────────────────────────────
const STYLE_KEY = 'sahrae.dj.style';
const STYLE_IDS: DjStyle[] = ['mix', 'comfort', 'discover', 'rewind', 'world'];
export const djStyleNow = (): DjStyle => {
  try { const v = localStorage.getItem(STYLE_KEY) as DjStyle | null; return v && STYLE_IDS.includes(v) ? v : 'mix'; } catch { return 'mix'; }
};
export const saveDjStyle = (s: DjStyle): void => { try { localStorage.setItem(STYLE_KEY, s); } catch { /* this session only */ } };

let worldFresh: { key: string; at: number; list: DjFresh[] } | null = null;
/**
 * Around the world: four scenes the listener does not play, from four different corners
 * of the catalogue (genres.ts groups), each heard through one of its own artists'
 * stations. Artist-led, as every Sauti mix is: never a search for a genre's name. A
 * different set of scenes each day.
 */
export async function djWorldDiscoveries(mine: string[], ctx: StationContext = {}, day = Math.floor(Date.now() / 86_400_000)): Promise<DjFresh[]> {
  const known = new Set(mine.map(artistKey));
  const groups = [...GENRE_GROUPS].sort((a, b) => ((a.length * 7 + day) % 11) - ((b.length * 7 + day) % 11));
  const scenes: { genre: string; artist: string }[] = [];
  for (const grp of groups) {
    if (scenes.length >= 4) break;
    const pool = GENRES.filter((x) => x.group === grp && x.seeds?.length && !x.seeds.some((a) => known.has(artistKey(a))));
    if (!pool.length) continue;
    const genre = pool[day % pool.length];
    const seeds = genre.seeds!;
    scenes.push({ genre: genre.name, artist: seeds[day % seeds.length] });
  }
  const key = scenes.map((x) => x.artist).join('|');
  if (worldFresh && worldFresh.key === key && Date.now() - worldFresh.at < FRESH_TTL) return worldFresh.list;
  const per = await Promise.all(scenes.map(async ({ genre, artist: name }) => {
    const artist = await artistNamed(name).catch(() => null);
    if (!artist) return [] as DjFresh[];
    const list = await artistStation(artist, 10, ctx).catch(() => []);
    return list.map((t) => ({ t: asTrack(t), because: genre, scene: genre }));
  }));
  const list: DjFresh[] = [];
  // A scene at a time, so a run stays somewhere long enough to land.
  for (const l of per) list.push(...l);
  if (list.length) worldFresh = { key, at: Date.now(), list };
  return list;
}
