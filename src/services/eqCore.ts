/**
 * The sound of Sauti, as numbers (2026-12-06, owner: "volume boost, treble and bass boost,
 * curated like the great hi-fi houses, done like a sound engineer"). Pure, so the same
 * maths drives the browser's chain (eqWeb.ts), the phone's effects (AudioFx.java mirrors
 * the treble shelf) and the tests (sound-check.mjs).
 *
 * The curve is modelled with the exact filters Web Audio runs (the Audio EQ Cookbook's
 * biquads, which the Web Audio spec uses), so the automatic gain trim answers to the curve
 * as it really is, not to the tallest slider: five bells and two shelves overlap, and their
 * sum can stand well above any one of them.
 */

export interface SoundShape {
  bands: number[];  // 5 bells, millibels (60 Hz, 230 Hz, 910 Hz, 3.6 kHz, 14 kHz)
  bass: number;     // 0..1000: low shelf at 110 Hz, up to +9 dB
  treble: number;   // 0..1000: high shelf at 5 kHz, up to +8 dB
}

/** The five bells (the sliders' labels, and Android's stock five-band equaliser). */
export const BAND_HZ = [60, 230, 910, 3600, 14000];
/** Wider at the extremes: a narrow 60 Hz bell sounds like a boom, a narrow 14 kHz one brittle. */
export const BAND_Q = [0.7, 1.1, 1.1, 1.1, 0.7];
export const BASS_HZ = 110;
export const BASS_MAX_DB = 9;
/** Treble as a shelf from the presence region up: brightness and air together, as a hi-fi tone control does. */
export const TREBLE_HZ = 5000;
export const TREBLE_MAX_DB = 8;
/** Volume boost: up to +6 dB, twice the level, behind a limiter. */
export const BOOST_MAX_MB = 600;
/** Stereo width at Spatial 100%: the sides lifted 60%, the centre (voice, kick, bass) untouched. */
export const WIDTH_MAX = 0.6;

const FS = 48_000;

type Biquad = [number, number, number, number, number, number]; // b0 b1 b2 a0 a1 a2

function peaking(f0: number, q: number, db: number): Biquad {
  const A = Math.pow(10, db / 40), w = (2 * Math.PI * f0) / FS, c = Math.cos(w), al = Math.sin(w) / (2 * q);
  return [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A];
}
// Web Audio's shelves have a fixed slope (S = 1): alpha = sin(w)/2 * sqrt(2).
function lowShelf(f0: number, db: number): Biquad {
  const A = Math.pow(10, db / 40), w = (2 * Math.PI * f0) / FS, c = Math.cos(w), al = (Math.sin(w) / 2) * Math.SQRT2, r = 2 * Math.sqrt(A) * al;
  return [A * ((A + 1) - (A - 1) * c + r), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - r),
    (A + 1) + (A - 1) * c + r, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - r];
}
function highShelf(f0: number, db: number): Biquad {
  const A = Math.pow(10, db / 40), w = (2 * Math.PI * f0) / FS, c = Math.cos(w), al = (Math.sin(w) / 2) * Math.SQRT2, r = 2 * Math.sqrt(A) * al;
  return [A * ((A + 1) + (A - 1) * c + r), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - r),
    (A + 1) - (A - 1) * c + r, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - r];
}
function magDb([b0, b1, b2, a0, a1, a2]: Biquad, hz: number): number {
  const w = (2 * Math.PI * hz) / FS, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = b0 + b1 * c1 + b2 * c2, ni = b1 * s1 + b2 * s2;
  const dr = a0 + a1 * c1 + a2 * c2, di = a1 * s1 + a2 * s2;
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

export const bassDb = (bass: number) => (Math.max(0, Math.min(1000, bass || 0)) / 1000) * BASS_MAX_DB;
export const trebleDb = (treble: number) => (Math.max(0, Math.min(1000, treble || 0)) / 1000) * TREBLE_MAX_DB;

/** The whole curve's gain at `hz`, in dB: what a listener hears added or taken away there. */
export function responseAt(s: SoundShape, hz: number): number {
  let db = 0;
  BAND_HZ.forEach((f, i) => { const g = (s.bands[i] || 0) / 100; if (g) db += magDb(peaking(f, BAND_Q[i], g), hz); });
  const b = bassDb(s.bass); if (b) db += magDb(lowShelf(BASS_HZ, b), hz);
  const t = trebleDb(s.treble); if (t) db += magDb(highShelf(TREBLE_HZ, t), hz);
  return db;
}

/** Where music lives and a speaker can play: below 35 Hz the chain's rumble filter has the say. */
const PROBE = Array.from({ length: 96 }, (_, i) => 35 * Math.pow(18_000 / 35, i / 95));

/** The highest point of the curve, in dB (0 when it only cuts). */
export function curvePeakDb(s: SoundShape): number {
  return Math.max(0, ...PROBE.map((hz) => responseAt(s, hz)));
}

/**
 * The level trim that keeps a boosted curve from clipping: the curve's peak taken off.
 * Without it, an equaliser "sounds better" only because it is louder, and then distorts.
 */
export const autoTrim = (s: SoundShape): number => Math.pow(10, -curvePeakDb(s) / 20);

/** Volume boost as an amplitude factor (600 mB = x2.0) and as the percent the slider shows. */
export const boostGain = (mb: number) => Math.pow(10, Math.max(0, Math.min(BOOST_MAX_MB, mb || 0)) / 2000);
export const boostPercent = (mb: number) => Math.round(boostGain(mb) * 100);

/**
 * Stereo width as a mid/side matrix on the two channels: L' = (1+k/2)L - (k/2)R and the
 * mirror for R. The centre (L = R) passes at exactly unity, the sides rise by 1+k, and a
 * mono recording is left alone. Returns [same-side gain, cross-feed gain].
 */
export function widthMatrix(spatial: number): [number, number] {
  const k = (Math.max(0, Math.min(1000, spatial || 0)) / 1000) * WIDTH_MAX;
  return [1 + k / 2, -k / 2];
}

/**
 * The treble shelf as Android's equaliser can carry it: added to each of the phone's
 * bands at its centre (AudioFx.java uses the same first-order shape).
 */
export const trebleAtMb = (treble: number, hz: number) => Math.round(trebleDb(treble) * 100 * (hz * hz) / (hz * hz + TREBLE_HZ * TREBLE_HZ));
/** The bass shelf the same way, for the phone's bands (AudioFx.bassAt): full below 110 Hz, fading above. */
export const bassAtMb = (bass: number, hz: number) => Math.round(bassDb(bass) * 100 * (BASS_HZ * BASS_HZ) / (hz * hz + BASS_HZ * BASS_HZ));

// ── Signatures ──────────────────────────────────────────────────────────────
/**
 * Tunings in the manner of high-end hi-fi, each a whole voicing (curve, weight, air,
 * stage, density), not a slider position. Their own names: they are inspired by the
 * character such systems are known for, not copied from or endorsed by any maker, whose
 * tunings are their own and not published.
 *
 * Voiced as a speaker engineer does: small moves (a hi-fi voicing rarely strays more than
 * 3 dB), a gentle tilt rather than peaks, the lower mids kept clean so voices stay in
 * front, and the presence region (2-5 kHz) handled with care, because a decibel too many
 * there is what makes long listening tiring.
 */
export interface Signature {
  name: string;
  line: string;
  bands: number[];
  bass: number;
  treble: number;
  spatial: number;
  loud: number;
}

export const SIGNATURES: Signature[] = [
  {
    // Warm, wide and effortless: the Scandinavian living-room character.
    name: 'Living Room', line: 'Warm, wide and effortless. Silky highs you can play all evening.',
    bands: [250, 100, -50, -100, 150], bass: 250, treble: 150, spatial: 500, loud: 150,
  },
  {
    // Neutral and revealing: the British studio-monitor character.
    name: 'Reference', line: 'Neutral and detailed. Tight bass, open treble, nothing added.',
    bands: [100, -50, 0, 50, 200], bass: 120, treble: 250, spatial: 200, loud: 0,
  },
  {
    // Depth and air: the hall rather than the room.
    name: 'Concert Hall', line: 'Depth and air. Instruments with space between them.',
    bands: [200, 0, -100, 100, 250], bass: 150, treble: 200, spatial: 750, loud: 0,
  },
  {
    // Weight below 80 Hz, a clean mid, a crisp top: the system at a good club. The 60 Hz bell
    // and the shelf overlap, so each is moderate (+7.6 dB together, +1 dB at 230 Hz: no mud).
    name: 'Deep Club', line: 'Sub weight and punch, with the vocal still clear on top.',
    bands: [300, 50, -150, 100, 200], bass: 550, treble: 200, spatial: 300, loud: 500,
  },
  {
    // Rich lower mids, a gentle top: a turntable through valves.
    name: 'Warm Vinyl', line: 'Rich and smooth, the top end rounded like a record.',
    bands: [250, 250, 50, -150, -200], bass: 200, treble: 0, spatial: 300, loud: 100,
  },
  {
    // The ear hears less bass and treble when quiet (equal-loudness): put them back.
    name: 'Late Night', line: 'Full sound at low volume: bass and treble kept where quiet loses them.',
    bands: [400, 150, 0, 100, 300], bass: 300, treble: 250, spatial: 300, loud: 900,
  },
];
