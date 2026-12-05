/**
 * The tempo of a piece of music from its sound, and how strongly a picture should pulse at
 * a moment in it. Pure, so beat-check.mjs runs it on rhythms of known speed.
 *
 * Why it is measured here: Now Playing's colours move with the music (owner, 2026-12-05),
 * and the speed of a song is not to be had otherwise. Deezer's catalogue gives a tempo for
 * some songs and 0 for most African ones (Sauti Sol, Burna Boy, Bien, Wakadinali: all 0 on
 * 2026-12-05), and YouTube's player cannot be listened to from outside it. Deezer's
 * 30-second preview of a song can be, so its tempo is measured from that.
 */

/** Frames of this many samples, this far apart, make the loudness curve the tempo is read from. */
export const FRAME = 1024;
export const HOP = 512;

/**
 * How much new sound starts in each frame (spectral flux on loudness, enough for tempo):
 * the rises in energy, which is where drums and plucks land.
 */
export function onsetEnvelope(samples: Float32Array, frame = FRAME, hop = HOP): Float32Array {
  const n = Math.max(0, Math.floor((samples.length - frame) / hop) + 1);
  const energy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0;
    const at = i * hop;
    for (let j = 0; j < frame; j++) { const v = samples[at + j]; e += v * v; }
    energy[i] = Math.log1p(e);
  }
  const out = new Float32Array(n);
  for (let i = 1; i < n; i++) out[i] = Math.max(0, energy[i] - energy[i - 1]);
  // Take away the slow drift, so a crescendo is not read as a beat.
  const w = 48;
  const mean = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) { sum += out[i]; if (i >= w) sum -= out[i - w]; mean[i] = sum / Math.min(i + 1, w); }
  for (let i = 0; i < n; i++) out[i] = Math.max(0, out[i] - mean[i]);
  return out;
}

/**
 * The tempo, in beats a minute, of a loudness curve with one value every `hopSec` seconds:
 * the lag at which the curve best matches itself, between 70 and 180 beats a minute, with
 * a gentle preference for the speeds most songs have so half and double tempo lose ties.
 * 0 when nothing repeats (speech, silence).
 */
export function tempoFrom(env: Float32Array, hopSec: number, lo = 70, hi = 180): number {
  const minLag = Math.max(1, Math.floor(60 / hi / hopSec));
  const maxLag = Math.ceil(60 / lo / hopSec);
  // Up to four beats ahead: a beat that is real repeats at two, three and four beats too.
  if (env.length < maxLag * 6) return 0;
  let mean = 0;
  for (const v of env) mean += v;
  mean /= env.length;
  const x = Array.from(env, (v) => v - mean);
  let zero = 0;
  for (const v of x) zero += v * v;
  if (zero <= 1e-9) return 0;
  const r: number[] = [];
  const at = (lag: number) => {
    if (r[lag] === undefined) { let s = 0; for (let i = lag; i < x.length; i++) s += x[i] * x[i - lag]; r[lag] = s / zero; }
    return r[lag];
  };
  // A lag between two frames, read from the frames either side.
  const atF = (lag: number) => { const i = Math.floor(lag), f = lag - i; return at(i) * (1 - f) + at(i + 1) * f; };
  let best = 0, bestScore = -Infinity;
  const scores: number[] = [];
  for (let q = minLag * 4; q <= maxLag * 4; q++) {
    const lag = q / 4;
    // The beat, and two, three and four beats on: a swung or busy rhythm blurs the first
    // and keeps the rest (Afrobeats read 8% fast on the first alone).
    const comb = atF(lag) + 0.8 * atF(lag * 2) + 0.55 * atF(lag * 3) + 0.45 * atF(lag * 4);
    const bpm = 60 / (lag * hopSec);
    // A gentle preference for the speeds most songs have, so half and double tempo lose ties.
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115) / 0.9, 2));
    const score = comb * (0.6 + 0.4 * prior);
    scores.push(comb);
    if (score > bestScore) { bestScore = score; best = lag; }
  }
  // Something has to repeat well above the run of the curve, or there is no beat to show.
  const sorted = [...scores].sort((p, q) => p - q);
  const median = sorted[sorted.length >> 1];
  const peak = atF(best) + 0.8 * atF(best * 2) + 0.55 * atF(best * 3) + 0.45 * atF(best * 4);
  if (!best || peak < 0.6 || peak - median < 0.5) return 0;
  return Math.round((60 / (best * hopSec)) * 10) / 10;
}

/** How strong the pulse is `t` seconds in, for `bpm`: full on the beat, falling away before the next. */
export function pulseAt(t: number, bpm: number): number {
  if (!(bpm > 0)) return 0;
  const phase = ((t * bpm) / 60) % 1;
  return Math.exp(-phase * 4.5);
}

/** Loudness of the low end from an analyser's frequency bins (0..255 each), 0 to 1: the kick and the bass. */
export function lowEnergy(bins: Uint8Array, sampleRate: number, fftSize: number, upToHz = 160): number {
  const last = Math.max(1, Math.min(bins.length - 1, Math.round((upToHz * fftSize) / sampleRate)));
  let s = 0;
  for (let i = 1; i <= last; i++) s += bins[i];
  return s / (last * 255);
}

/**
 * A beat in live sound: the low end jumps well above its recent average. `avg` is carried
 * from frame to frame by the caller. Returns the pulse (0..1) and the average to keep.
 */
export function liveBeat(level: number, avg: number, sinceLastMs: number, minGapMs = 240): { pulse: number; avg: number; hit: boolean } {
  const next = avg * 0.92 + level * 0.08;
  const hit = level > avg * 1.35 && level > 0.12 && sinceLastMs >= minGapMs;
  return { pulse: hit ? 1 : 0, avg: next, hit };
}
