import { nativeEqActive, type EqSettings } from './eq';
import { BAND_HZ, BAND_Q, BASS_HZ, TREBLE_HZ, autoTrim, bassDb, boostGain, trebleDb, widthMatrix } from './eqCore';

/**
 * A real equaliser for web playback.
 *
 * eq.ts pushes settings to Android's native audio effects through /__eq, and its
 * own docstring says "no-op on web" — so on the PWA the sliders did nothing at
 * all. This is the actual signal chain for the browser.
 *
 * WHAT IT CAN AND CANNOT TOUCH — the honest boundary:
 *
 *   <audio> lane (podcasts, downloads, direct files)  →  fully processed.
 *   YouTube iframe lane (most of Music)               →  impossible.
 *
 * The second is not a gap to fill later. YouTube's player runs in a cross-origin
 * iframe; the audio never enters this document, so no amount of Web Audio can
 * reach it. Claiming otherwise would be a slider that lies. `eqCanApply()` tells
 * the UI which case it is in.
 *
 * CORS matters here in a way that is easy to get wrong: a MediaElementSource
 * built from cross-origin media WITHOUT CORS outputs silence rather than
 * failing. So the element is marked crossOrigin='anonymous' before the source is
 * set, which turns that silent failure into a load error we can catch and
 * recover from.
 *
 * The chain, in order, and why each stage is there (the curve's maths: eqCore.ts):
 *
 *   highpass 25Hz   subsonic rumble carries no music and eats headroom that the
 *                   bass shelf then has to fight for
 *   5 × peaking     the 60/230/910/3.6k/14k bands, so saved presets keep their meaning
 *   lowshelf 110Hz  "Bass Boost": weight rather than another mid-bass bump
 *   highshelf 5kHz  "Treble Boost": presence and air together, as a hi-fi tone control
 *   M/S width       "Spatial": the sides lifted, the centre at exactly unity, on two
 *                   real channels (2026-12-06: the old stage fed both channels into
 *                   the merger's one-channel inputs, which played the EQ in mono)
 *   compressor      "Loudness": evens dynamics so quiet passages sit forward
 *   trim + boost    the curve's own peak taken off (so an EQ is never better only by
 *                   being louder), then the listener's Volume Boost put on
 *   limiter         catches the peaks the boost and the bands push up
 *   soft clip       the last safety: a rounded ceiling instead of a hard crack, for
 *                   the few transients a compressor-based limiter lets through
 */

interface Chain {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  bands: BiquadFilterNode[];
  bassShelf: BiquadFilterNode;
  trebleShelf: BiquadFilterNode;
  same: GainNode[];   // L→L, R→R
  cross: GainNode[];  // R→L, L→R
  compressor: DynamicsCompressorNode;
  makeup: GainNode;
  limiter: DynamicsCompressorNode;
  bypass: GainNode;
  wet: GainNode;
}

let chain: Chain | null = null;
let attachedTo: HTMLAudioElement | null = null;

export type EqAvailability = 'active' | 'unsupported-source' | 'not-attached';

/**
 * Whether the EQ can affect what is currently playing.
 * `usingLocalAudio` is false when the YouTube iframe is the source.
 */
export function eqCanApply(usingLocalAudio: boolean): EqAvailability {
  if (!usingLocalAudio) return 'unsupported-source';
  return chain ? 'active' : 'not-attached';
}

/** A rounded ceiling: straight up to -3 dBFS, then bending smoothly towards (never past) full scale. */
function softClipCurve(): Float32Array<ArrayBuffer> {
  const n = 2048, knee = 0.707, room = 1 - knee;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
    c[i] = a <= knee ? x : Math.sign(x) * (knee + room * Math.tanh((a - knee) / room));
  }
  return c;
}

/**
 * Build the graph around an audio element. Idempotent per element — a second
 * createMediaElementSource on the same element throws, and would also detach
 * the first one.
 */
export function attachEq(el: HTMLAudioElement): boolean {
  if (attachedTo === el && chain) return true;
  if (typeof window === 'undefined') return false;

  const Ctor: typeof AudioContext | undefined =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return false;

  try {
    const ctx = new Ctor();
    const source = ctx.createMediaElementSource(el);

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 25;

    const bands = BAND_HZ.map((hz, i) => {
      const f = ctx.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = hz;
      f.Q.value = BAND_Q[i];
      f.gain.value = 0;
      return f;
    });

    const bassShelf = ctx.createBiquadFilter();
    bassShelf.type = 'lowshelf';
    bassShelf.frequency.value = BASS_HZ;
    bassShelf.gain.value = 0;

    const trebleShelf = ctx.createBiquadFilter();
    trebleShelf.type = 'highshelf';
    trebleShelf.frequency.value = TREBLE_HZ;
    trebleShelf.gain.value = 0;

    // Width on two real channels: each output is its own side plus a little of the other,
    // inverted (eqCore.widthMatrix). Every merger input is one channel, so each gets
    // mono connections only, which sum there as they should.
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    const same = [ctx.createGain(), ctx.createGain()];
    const cross = [ctx.createGain(), ctx.createGain()];
    same.forEach((g) => { g.gain.value = 1; });
    cross.forEach((g) => { g.gain.value = 0; });
    splitter.connect(same[0], 0); same[0].connect(merger, 0, 0);   // L → L
    splitter.connect(cross[0], 1); cross[0].connect(merger, 0, 0); // R → L
    splitter.connect(same[1], 1); same[1].connect(merger, 0, 1);   // R → R
    splitter.connect(cross[1], 0); cross[1].connect(merger, 0, 1); // L → R

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 30;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.25;

    const makeup = ctx.createGain();
    makeup.gain.value = 1;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.08;

    const clip = ctx.createWaveShaper();
    clip.curve = softClipCurve();
    clip.oversample = '4x'; // the bend makes harmonics; oversampling keeps them from folding back as grit

    const wet = ctx.createGain();
    const bypass = ctx.createGain();
    wet.gain.value = 0;    // start bypassed; applyWebEq turns it on
    bypass.gain.value = 1;

    // Dry path — untouched audio, so switching the EQ off is truly transparent.
    source.connect(bypass);
    bypass.connect(ctx.destination);

    // Wet path.
    source.connect(highpass);
    let node: AudioNode = highpass;
    for (const b of bands) { node.connect(b); node = b; }
    node.connect(bassShelf);
    bassShelf.connect(trebleShelf);
    trebleShelf.connect(splitter);
    merger.connect(compressor);
    compressor.connect(makeup);
    makeup.connect(limiter);
    limiter.connect(clip);
    clip.connect(wet);
    wet.connect(ctx.destination);

    chain = { ctx, source, bands, bassShelf, trebleShelf, same, cross, compressor, makeup, limiter, bypass, wet };
    attachedTo = el;
    return true;
  } catch {
    // Already-attached element, or no Web Audio. Playback continues unprocessed.
    return false;
  }
}

/** millibels (the stored unit) → decibels (what Web Audio wants). */
const mb = (v: number) => (v || 0) / 100;

/** Push settings into the live graph. Ramped, because stepping a filter gain
 *  mid-playback is audible as a click. */
export function applyWebEq(s: EqSettings): void {
  if (!chain) return;
  const { ctx } = chain;
  const t = ctx.currentTime;
  const ramp = (p: AudioParam, v: number) => {
    try { p.cancelScheduledValues(t); p.setTargetAtTime(v, t, 0.03); } catch { /* older impls */ }
  };

  // A suspended context is the usual reason "the EQ does nothing": browsers
  // start it suspended until a user gesture.
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});

  // Android's effects are already shaping this; twice would double every boost.
  if (!s.on || nativeEqActive()) {
    ramp(chain.wet.gain, 0);
    ramp(chain.bypass.gain, 1);
    return;
  }
  ramp(chain.wet.gain, 1);
  ramp(chain.bypass.gain, 0);

  s.bands.slice(0, chain.bands.length).forEach((v, i) => ramp(chain!.bands[i].gain, mb(v)));
  ramp(chain.bassShelf.gain, bassDb(s.bass));
  ramp(chain.trebleShelf.gain, trebleDb(s.treble));

  const [same, cross] = widthMatrix(s.spatial);
  chain.same.forEach((g) => ramp(g.gain, same));
  chain.cross.forEach((g) => ramp(g.gain, cross));

  // loud 0..2000 → harder compression, and the level it took back (about +4 dB at most).
  const loud = Math.min(1, (s.loud || 0) / 2000);
  ramp(chain.compressor.threshold, -18 - 18 * loud);
  ramp(chain.compressor.ratio, 2 + 4 * loud);

  ramp(chain.makeup.gain, autoTrim(s) * (1 + 0.6 * loud) * boostGain(s.boost));
}

/** Browsers start an AudioContext suspended; call this from a user gesture. */
export function resumeEq(): void {
  if (chain?.ctx.state === 'suspended') chain.ctx.resume().catch(() => {});
}

export function eqAttached(): boolean { return !!chain; }

/**
 * A listener on what Sahrae's own engine is playing, for the colours that move with the
 * beat in Now Playing (services/beat.ts). It hears the source before any equaliser, and
 * sends nothing on: listening costs nothing and changes nothing. Null where the engine is
 * not in use (YouTube's player cannot be heard from outside it).
 */
let analyser: AnalyserNode | null = null;
export function musicAnalyser(): AnalyserNode | null {
  if (!chain) return null;
  if (!analyser) {
    try {
      analyser = chain.ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.55;
      chain.source.connect(analyser);
    } catch { analyser = null; }
  }
  return analyser;
}
