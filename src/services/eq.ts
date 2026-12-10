import { Capacitor } from '@capacitor/core';
import { SIGNATURES } from './eqCore.ts';

/**
 * Equalizer settings → Android's audio effects (AudioFx.java), which shape
 * everything Sahrae plays, songs in YouTube's player included.
 *
 * The 5 sliders are gains in millibels (-1500..+1500), low→high. `bass` and
 * `spatial` (virtualizer) are 0..1000. Settings persist in localStorage and are
 * pushed to the native layer via the /__eq intercept (no-op on web).
 */

export interface EqSettings {
  on: boolean;
  bands: number[]; // 5 values, millibels
  bass: number;    // 0..1000
  spatial: number; // 0..1000 (virtualizer)
  loud: number;    // 0..2000 (loudness enhancer target gain, mB)
  treble: number;  // 0..1000: a high shelf, up to +8 dB (eqCore.ts)
  boost: number;   // 0..600 mB: volume boost, up to twice the level, behind a limiter
  preset: string;
  /** While a quick Bass + / Treble + is on: the level it replaced, to go back to. */
  qb?: number | null;
  qt?: number | null;
}

export const EQ_FREQS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'];

export const EQ_PRESETS: Record<string, number[]> = {
  // The signatures (eqCore.ts) first: whole voicings, each with its own weight, air and stage.
  ...Object.fromEntries(SIGNATURES.map((s) => [s.name, s.bands])),
  Premium:       [500, 150, -50, 250, 550],
  Flat:          [0, 0, 0, 0, 0],
  Afrobeats:     [800, 450, -100, 300, 450],
  Amapiano:      [1200, 500, -200, 150, 350],
  'Bongo Flava': [650, 350, 150, 400, 400],
  'Hip-Hop':     [900, 550, -150, 200, 300],
  'R&B':         [700, 400, -100, 200, 600],
  Pop:           [-100, 300, 500, 300, -100],
  Rock:          [600, 300, -200, 300, 700],
  Gospel:        [300, 200, 350, 450, 300],
  Jazz:          [400, 200, -100, 200, 400],
  Vocal:         [-300, -100, 500, 400, -100],
  'Bass Boost':  [1100, 650, 150, 0, 200],
  'Super Bass':  [1500, 1000, 300, -100, 0],
  Treble:        [0, 0, 100, 600, 1100],
  Earbuds:       [350, 100, -150, 200, 500],
  'Small Speaker': [-200, 450, 400, 300, 150],
  'Spoken Word': [-400, -100, 450, 500, 0],
  Live:          [-200, 200, 350, 350, 250],
  Cinema:        [600, 250, 0, 300, 700],
};

// Presets that also dial in bass / spatial / loudness for a fuller, "mastered"
// sound (the rest leave those controls untouched).
export const PRESET_EXTRAS: Record<string, { bass: number; spatial: number; loud: number; treble?: number }> = {
  ...Object.fromEntries(SIGNATURES.map((s) => [s.name, { bass: s.bass, spatial: s.spatial, loud: s.loud, treble: s.treble }])),
  Premium:      { bass: 480, spatial: 700, loud: 700 },
  Cinema:       { bass: 550, spatial: 850, loud: 450 },
  'Bass Boost': { bass: 750, spatial: 250, loud: 250, treble: 0 },
  'Super Bass': { bass: 1000, spatial: 250, loud: 350, treble: 0 },
  Afrobeats:    { bass: 450, spatial: 450, loud: 450 },
  Amapiano:     { bass: 800, spatial: 400, loud: 350 },
  'Hip-Hop':    { bass: 650, spatial: 300, loud: 450 },
  Earbuds:      { bass: 250, spatial: 600, loud: 300 },
};

const KEY = 'sahrae.eq.v1';
const DEFAULT: EqSettings = { on: false, bands: [0, 0, 0, 0, 0], bass: 0, spatial: 0, loud: 0, treble: 0, boost: 0, preset: 'Flat' };

/** A preset's whole voicing over the current settings. Volume boost is the listener's own level and stays. */
export function withPreset(s: EqSettings, name: string): EqSettings {
  const ex = PRESET_EXTRAS[name];
  return { ...s, bands: (EQ_PRESETS[name] || EQ_PRESETS.Flat).slice(), preset: name, on: true, qb: null, qt: null,
    ...(ex ? { bass: ex.bass, spatial: ex.spatial, loud: ex.loud, treble: ex.treble ?? s.treble } : {}) };
}

// ── Quick Bass + / Treble + (owner, 2026-12-06: one tap each, on their own) ──
/**
 * What one tap adds: +6 dB of bass shelf (felt in the chest, short of boom) and +5 dB of
 * treble shelf (clear and airy, short of hiss). Strong enough to hear at once on a phone
 * speaker or earbuds, which is where a quick button gets pressed.
 */
export const QUICK_BASS = 670;
export const QUICK_TREBLE = 620;

export const quickOn = (s: EqSettings, which: 'bass' | 'treble'): boolean =>
  s.on && (which === 'bass' ? s.qb != null : s.qt != null);

/**
 * One tap: on lifts it (never lowers a higher setting), off puts back what was there. With
 * the equaliser off, it starts from a flat sound, so an old preset does not come back with
 * it; with both off and nothing else shaped, the equaliser goes off again.
 */
export function toggleQuick(s: EqSettings, which: 'bass' | 'treble'): EqSettings {
  const key = which === 'bass' ? 'bass' : 'treble', prev = which === 'bass' ? 'qb' : 'qt';
  const amount = which === 'bass' ? QUICK_BASS : QUICK_TREBLE;
  if (quickOn(s, which)) {
    const n: EqSettings = { ...s, [key]: s[prev] ?? 0, [prev]: null };
    const plain = n.bass === 0 && n.treble === 0 && n.spatial === 0 && n.loud === 0 && n.boost === 0 && n.bands.every((b) => b === 0) && n.qb == null && n.qt == null;
    return plain ? { ...n, on: false } : n;
  }
  const base: EqSettings = s.on ? s : { ...s, on: true, bands: [0, 0, 0, 0, 0], bass: 0, treble: 0, spatial: 0, loud: 0, preset: 'Flat', qb: null, qt: null };
  return { ...base, [prev]: base[key], [key]: Math.max(base[key], amount) };
}

export function loadEq(): EqSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && Array.isArray(s.bands)) return { ...DEFAULT, ...s, bands: s.bands.slice(0, 5) };
  } catch { /* ignore */ }
  return { ...DEFAULT };
}

/** Android's effects are working on this phone, so they, not the page, do the shaping. */
let nativeFx = false;
export const nativeEqActive = (): boolean => nativeFx;

export function applyEq(s: EqSettings): void {
  const b = s.bands;
  const q =
    `on=${s.on ? 1 : 0}` +
    `&b0=${b[0] | 0}&b1=${b[1] | 0}&b2=${b[2] | 0}&b3=${b[3] | 0}&b4=${b[4] | 0}` +
    `&bass=${s.bass | 0}&virt=${s.spatial | 0}&loud=${s.loud | 0}&treble=${s.treble | 0}&boost=${s.boost | 0}`;
  // The app's own sound engine only: a website has none, and the request went to whatever
  // answers on the visitor's own computer (QA, 2026-12-10).
  if (!Capacitor.isNativePlatform()) return;
  fetch(`https://localhost/__eq?${q}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { fx?: boolean } | null) => { nativeFx = !!j?.fx; })
    .catch(() => { /* the web: no such bridge */ });
}

export const EQ_CHANGE = 'sahrae:eqchange';
/** Every save, so the quick buttons and the panel always agree. */
export const EQ_SAVED = 'sahrae:eqsaved';

export function saveEq(s: EqSettings): void {
  const wasOn = loadEq().on;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
  applyEq(s);
  try { window.dispatchEvent(new Event(EQ_SAVED)); } catch { /* no window */ }
  // Switching it on or off changes which engine a song plays through (hifiAudio.ts).
  if (wasOn !== s.on && !nativeFx) { try { window.dispatchEvent(new Event(EQ_CHANGE)); } catch { /* no window */ } }
}
