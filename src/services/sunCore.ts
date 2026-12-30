/**
 * The 3D sun of the opening (owner, 2026-12-09: "the opening theme is now 3D
 * and feels lifelike, the actual sun ... Think of it the same way MGM Plus does
 * it", then, choosing "Dawn over the dunes" from three proposals: "ensure that
 * on all devices it is clear ... at least 1080p, 720p ... and this will not
 * cause any lag whatsoever").
 *
 * The pure parts, so they can be tested without a screen (sun-check.mjs):
 *  - renderSize: how many pixels the sun is drawn with. The screen's own
 *    resolution, up to 1080 lines; never fewer than 720 lines (unless the
 *    screen itself has fewer). Never drawn small and stretched.
 *  - sunState: the scene's timeline (arrival, a living hold, the dive).
 *  - makeNoise: the sun's surface and corona, made once as a small texture so
 *    each frame only looks it up (a handful of reads per pixel), which is what
 *    keeps 1080p smooth on a TV box.
 *  - VS / FS: the drawing program, written to run on the weakest graphics
 *    chips (medium precision, no overflow, no undefined smoothstep).
 *
 * The drawing itself happens in services/sunWorker.ts, off the page's thread.
 */

/** Stored per device: which detail the graphics chip keeps up with at full sharpness. */
// v2 (2026-12-10): devices turned off under the old rules (TV boxes with 2 GB, a 0.7 s
// start on a TV) are measured afresh.
// v3 (2026-12-12): a few held-up frames while the home page loaded turned the sun off for a
// week, on nearly every device after two launches. Everyone starts afresh under the new rule.
// v4 (2026-12-29, owner: "at times it fails to open using the 3d sun ... should not be recurring"):
// one slow measurement or a crash anywhere in the app kept it off for days. Nothing is kept
// off now (sunIntro.ts), and everyone starts afresh.
export const SUN_KEY = 'sahrae.introSun.v4';
/**
 * full: every detail, up to 1080 lines. lite: less surface detail, the same pixels.
 * low: lite at 720 lines. calm: low, drawn at a steady 30 a second (the name and the
 * welcome stay at the screen's own rate). off: this device cannot draw it at all.
 */
export type SunTier = 'full' | 'lite' | 'low' | 'calm' | 'off';
/** The tier for a device whose frames really were slow this time: one step down, never off. */
export function stepDown(t: SunTier | undefined): SunTier {
  return t === 'full' ? 'lite' : t === 'lite' ? 'low' : 'calm';
}
/**
 * Whether a launch was slow because of the sun. Not a handful of late frames: the home
 * page is being built during the opening and holds up a few on any device. Slow is one
 * frame in five late, or an ordinary frame taking longer than a 40-a-second one.
 */
export function wasSlow(gaps: number[]): { slow: boolean; median: number; worst: number; missed: number } {
  const g = [...gaps].sort((a, b) => a - b);
  const median = g[Math.floor(g.length / 2)] ?? 0;
  const missed = g.filter((x) => x > median * 1.7 && x > 20).length;
  return { slow: g.length > 12 && (missed / g.length > 0.2 || median > 25), median, worst: g[g.length - 1] ?? 0, missed };
}

/** The sharpest the sun is drawn: 1080 lines (1920 × 1080 pixels at most). */
export const MAX_LINES = 1080;
export const MAX_PIXELS = 1920 * 1080;
/** The least sharp it may ever be: 720 lines (owner: "at least ... 720p"). */
export const MIN_LINES = 720;

/**
 * Pixels to draw for a screen of cssW × cssH at device pixel ratio dpr.
 * The screen's own pixels, capped at 1080 lines and at 1920 × 1080 pixels in
 * all; never below 720 lines unless the screen itself is smaller (drawing
 * more pixels than the screen has only wastes the graphics chip).
 */
export function renderSize(cssW: number, cssH: number, dpr: number, maxLines = MAX_LINES): { w: number; h: number } {
  const r = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  const pw = Math.max(1, Math.round(cssW * r)), ph = Math.max(1, Math.round(cssH * r));
  const short = Math.min(pw, ph);
  let k = Math.min(1, maxLines / short);
  if (pw * ph * k * k > MAX_PIXELS) k = Math.sqrt(MAX_PIXELS / (pw * ph));
  k = Math.max(k, Math.min(1, MIN_LINES / short));
  return { w: Math.round(pw * k), h: Math.round(ph * k) };
}

/** The horizon line (index.css --hz: 55% down, 54% on a screen held upright) in the scene's units. */
export function horizonY(w: number, h: number): number {
  const frac = h > w ? 0.54 : 0.55;
  return (0.5 - frac) * (h / Math.min(w, h));
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeInOut = (x: number) => x * x * (3 - 2 * x);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** The scene's times, in seconds (introSound HIT = 1.25 s, when SAHRAE lands). */
export const SUN_TIMES = { riseFrom: 0.1, riseTo: 1.9, name: 1.25, dive: 0.75 } as const;
/** Where the sun rests, above the horizon, and how far below it starts (scene units). */
export const SUN_REST = 0.14, SUN_START = -0.3;

export interface SunState {
  /** Centre and radius, in units of the screen's shorter side (0,0 the middle). */
  x: number; y: number; r: number;
  corona: number; stars: number; spin: number;
  /** The dunes: shown (1) or gone (0), and how far they have dropped away. */
  dune: number; drop: number;
  /** The light the dive ends in, and the slow push of the camera. */
  white: number; zoom: number;
}

/**
 * The scene at `t` seconds, `o` seconds after the dive began (-1 before it).
 * Arrival: the sun rises from behind the dunes (nearly up when the name lands
 * at 1.25 s, at rest by 1.9 s) while the stars fade. Then it holds, alive: it
 * keeps turning and its surface keeps moving for as long as the app needs to
 * build the home page. The ending: the camera steps a little closer while the
 * scene dissolves into the app.
 */
export function sunState(t: number, o: number, hzY: number): SunState {
  const rise = easeOut(seg(t, SUN_TIMES.riseFrom, SUN_TIMES.riseTo));
  let y = hzY + mix(SUN_START, SUN_REST, rise);
  let r = mix(0.17, 0.19, seg(t, 0, 3));
  const zoom = Math.min(1.06, 1 + 0.03 * seg(t, 0, 3.15) + 0.004 * Math.max(0, t - 3.15));
  let corona = seg(t, 0.3, 1.4), stars = 1 - 0.75 * seg(t, 0.6, 2.2);
  const x = 0, dune = 1;
  let drop = 0, white = 0;
  if (o >= 0) {
    // A slow step closer (owner, 2026-12-30: "like Apple's"), while the page dissolves over it.
    const dv = easeInOut(seg(o, 0, SUN_TIMES.dive));
    y += 0.03 * dv; r *= 1 + 0.16 * dv;
    drop = dv * 0.05; white = 0.06 * dv;
    corona = Math.max(corona, dv); stars *= 1 - dv;
  }
  return { x, y, r, corona, stars, spin: 0.6 + t * 0.22, dune, drop, white, zoom };
}

/** The heaviest moment to draw (the sun filling the screen), used to measure a device once. */
export const HEAVY: SunState = { x: 0, y: 0, r: 1.2, corona: 1, stars: 1, spin: 1, dune: 1, drop: 0, white: 0, zoom: 1 };

/**
 * The surface, made once: a size × size RGBA texture that repeats seamlessly
 * on every side. R: fine granulation; G: middle-sized cells and corona
 * streamers; B: large structures; A: one random value per texel (stars, dither).
 * Each channel uses the full 0..255 range.
 */
export function makeNoise(size = 256, seed = 7): Uint8Array {
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  const lattice = (cells: number) => { const g = new Float32Array(cells * cells); for (let i = 0; i < g.length; i++) g[i] = rnd(); return g; };
  // Tileable value noise: a lattice of `cells` × `cells` that wraps.
  const value = (g: Float32Array, cells: number, x: number, y: number) => {
    const fx = (x / size) * cells, fy = (y / size) * cells;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let ux = fx - ix, uy = fy - iy;
    ux = ux * ux * (3 - 2 * ux); uy = uy * uy * (3 - 2 * uy);
    const x0 = ix % cells, y0 = iy % cells, x1 = (ix + 1) % cells, y1 = (iy + 1) % cells;
    const a = g[y0 * cells + x0], b = g[y0 * cells + x1], c = g[y1 * cells + x0], d = g[y1 * cells + x1];
    return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
  };
  const octaves: [number, number][][] = [[[32, 0.65], [64, 0.35]], [[16, 0.65], [32, 0.35]], [[8, 0.65], [16, 0.35]]];
  const grids = octaves.map((o) => o.map(([cells]) => lattice(cells)));
  const n = size * size;
  const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let c = 0; c < 3; c++) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let v = 0;
      octaves[c].forEach(([cells, wgt], k) => { v += wgt * value(grids[c][k], cells, x, y); });
      ch[c][y * size + x] = v;
    }
  }
  const out = new Uint8Array(n * 4);
  for (let c = 0; c < 3; c++) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { const v = ch[c][i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    const span = hi - lo || 1;
    for (let i = 0; i < n; i++) out[i * 4 + c] = Math.round(((ch[c][i] - lo) / span) * 255);
  }
  for (let i = 0; i < n; i++) out[i * 4 + 3] = Math.floor(rnd() * 256);
  return out;
}

/** A colour, each channel 0..1. */
export type RGB = [number, number, number];
/**
 * The scene's colours. They follow the theme set (owner, 2026-11-17 for the
 * opening, "match the selected theme"; again 2026-12-09, "the opening should
 * match the theme set"), as the flat opening does: the page colour for the sky,
 * the theme's glow at the horizon, its logo shades for the sun, its accents for
 * the corona and the line, its ground tones for the dunes.
 */
export interface SunPalette {
  sky: RGB; skyGlow: RGB; ground: RGB; groundDeep: RGB;
  sunLo: RGB; sunMid: RGB; sunHi: RGB; glow: RGB; glow2: RGB; line: RGB; flash: RGB;
  /** A light theme: a light sky and no stars. */
  light: boolean;
}
/** The night-and-gold scene, used when a theme colour can't be read. */
export const DEFAULT_PALETTE: SunPalette = {
  sky: [0.004, 0.003, 0.006], skyGlow: [0.03, 0.016, 0.01], ground: [0.02, 0.012, 0.008], groundDeep: [0.006, 0.004, 0.004],
  sunLo: [1, 0.3, 0.035], sunMid: [1, 0.53, 0.2], sunHi: [1, 0.76, 0.36], glow: [1, 0.52, 0.16], glow2: [1, 0.38, 0.1],
  line: [1, 0.68, 0.34], flash: [1, 0.93, 0.81], light: false,
};
const mixC = (a: RGB, b: RGB, k: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k) as RGB;
/** A colour that gives light: the theme's hue at full strength, so a dark accent still glows. */
export const emissive = (c: RGB): RGB => { const m = Math.max(c[0], c[1], c[2], 0.001); return c.map((v) => v / m) as RGB; };
/** The scene's colours from the theme's (any missing one keeps the default). */
export function sunPalette(t: Partial<Record<'page' | 'groundTop' | 'acc' | 'acc2' | 'logo1' | 'logo2' | 'logoHi', RGB>>, light: boolean): SunPalette {
  const d = DEFAULT_PALETTE;
  const page = t.page || d.sky, acc2 = t.acc2;
  return {
    sky: page,
    skyGlow: acc2 ? mixC(page, acc2, light ? 0.28 : 0.2) : d.skyGlow,
    ground: t.groundTop ? (acc2 ? mixC(t.groundTop, acc2, 0.3) : t.groundTop) : d.ground,
    groundDeep: t.page || d.groundDeep,
    sunLo: t.logo2 ? emissive(t.logo2) : d.sunLo,
    sunMid: t.logo1 ? emissive(t.logo1) : d.sunMid,
    sunHi: t.logoHi ? emissive(t.logoHi) : d.sunHi,
    glow: t.acc ? emissive(t.acc) : d.glow,
    glow2: acc2 ? emissive(acc2) : d.glow2,
    line: t.logo1 && t.logoHi ? emissive(mixC(t.logo1, t.logoHi, 0.5)) : d.line,
    flash: t.logoHi ? mixC(t.logoHi, [1, 1, 1], 0.6) : d.flash,
    light,
  };
}

/** The vertex program: the scene's coordinates are worked out here, at full precision. */
export const VS = `attribute vec2 p;
uniform vec2 uAsp;
varying vec2 vP;
void main(){ vP = p * uAsp; gl_Position = vec4(p, 0.0, 1.0); }`;

/**
 * The pixel program. Rules that keep it smooth and correct on weak chips:
 * medium precision where high is missing; every exp() has a non-positive
 * argument (no overflow to infinity, which turned whole areas black);
 * smoothstep always with edge0 < edge1; texture coordinates that wrap by whole
 * turns (seamless round the sun). LITE (decided per device) drops the finest
 * granulation and the prominences: less detail, never fewer pixels.
 */
export const FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uN;
uniform float uT, uCorona, uStars, uWhite, uSpin, uDune, uDrop, uHz, uZoom;
uniform vec3 uSun;
uniform vec2 uTilt;
uniform vec3 uSky, uSkyGlow, uGround, uGroundDeep, uSunLo, uSunMid, uSunHi, uGlow, uGlow2, uLine, uFlash;
uniform float uLight;
varying vec2 vP;
const float TAU = 6.2831853;
vec4 N(vec2 q){ return texture2D(uN, q); }
void main(){
  vec2 uv = vP / uZoom;
  // Two layers: the light (sun, corona, rims, line), added up then softened,
  // laid over the theme's sky and ground, so a light theme keeps a light sky.
  vec3 col = vec3(0.0);
  if (uStars > 0.01 && uLight < 0.5) {
    vec2 g = (uv + uTilt * 0.01) * 70.0;
    vec2 c = floor(g);
    vec2 f = fract(g) - 0.5;
    float a = N((c + 0.5) / 256.0).a;
    if (a > 0.965) {
      float tw = 0.55 + 0.45 * sin(uT * 2.6 + a * 20.0);
      col += vec3(1.0, 0.96, 0.88) * (1.0 - smoothstep(0.0, 0.16, length(f))) * tw * (a - 0.965) * 26.0 * uStars;
    }
  }
  vec2 sp = uSun.xy + uTilt * vec2(0.02, 0.012);
  vec2 d = uv - sp;
  float r = uSun.z;
  float L = length(d);
  float h = max(L - r, 0.0) / r;
  float ang = atan(d.y, d.x);
  if (h < 3.0) {
    float str = N(vec2(ang / TAU * 3.0, h * 0.35 - uT * 0.03)).g;
    col += uGlow * (exp(-h * 7.5) * 1.15 + exp(-h * 2.1) * 0.36 * (0.72 + 0.45 * str)) * uCorona;
  }
  col += uGlow2 * 0.1 * exp(-L * 1.3) * uCorona;
#ifndef LITE
  if (L > r && h < 0.2) {
    // A thin, uneven glow at the edge. (Cut-out flames read as clip-art, 2026-12-30.)
    float pr = N(vec2(ang / TAU * 8.0, h * 0.5 - uT * 0.03)).b;
    col += mix(uGlow2, uSunLo, 0.5) * smoothstep(0.1, 1.0, pr) * exp(-h * 24.0) * (1.0 - h / 0.2) * 0.9 * uCorona;
  }
#endif
  if (L < r * 1.01) {
    float z = sqrt(max(r * r - L * L, 0.0));
    vec3 n = vec3(d, z) / r;
    float cs = cos(uSpin), sn = sin(uSpin);
    n.xz = vec2(cs * n.x - sn * n.z, sn * n.x + cs * n.z);
    n.yz = vec2(0.96 * n.y - 0.28 * n.z, 0.28 * n.y + 0.96 * n.z);
    float lon = atan(n.x, n.z) / TAU;
    float lat = n.y;
    float big = N(vec2(lon * 2.0, lat * 0.6 + 0.5)).b;
    float med = N(vec2(lon * 4.0 + uT * 0.006, lat * 1.3)).g;
    float gran = N(vec2(lon * 16.0, lat * 8.0 + uT * 0.015)).r;
#ifndef LITE
    gran = gran * 0.65 + N(vec2(lon * 32.0 - uT * 0.02, lat * 16.0)).r * 0.35;
#endif
    // Fine grain over broad, faint light: a surface, not clouds.
    float f = clamp(0.55 + (big - 0.5) * 0.42 + (med - 0.5) * 0.3 + (gran - 0.5) * 0.5, 0.0, 1.2);
    float fc = clamp(f, 0.0, 1.0);
    vec3 s = mix(mix(uSunLo, uSunMid, clamp(fc * 2.0, 0.0, 1.0)), uSunHi, clamp(fc * 2.0 - 1.0, 0.0, 1.0)) + mix(uSunHi, vec3(1.0), 0.7) * f * f * f * 0.22;
    float mu = z / r;
    // A white-gold heart, deepening to the theme's own gold at the edge, as a low sun does.
    // Squared, so the colour survives the softening below instead of washing out like a moon.
    float k = pow(mu, 0.75);
    vec3 disc = mix(uSunLo * uSunLo * uSunLo * 1.6, s * s * s * 1.9, 0.1 + 0.9 * k) + mix(uSunHi, vec3(1.0), 0.3) * k * k * k * 0.4;
    col = mix(col, disc, 1.0 - smoothstep(r * 0.993, r, L));
  }
  // The theme's sky, warmed toward its glow round the horizon.
  vec3 bg = mix(uSkyGlow, uSky, smoothstep(0.0, 0.9, length((uv - vec2(0.0, uHz)) * vec2(0.55, 1.0))));
  if (uDune > 0.0) {
    float x = uv.x + uTilt.x * 0.05;
    float rid = uHz - uDrop + 0.034 * sin(x * 3.1 + 0.6) + 0.021 * sin(x * 7.3 + 1.2) + 0.009 * sin(x * 17.0 + 0.3) + 0.045 * smoothstep(0.25, 1.3, abs(x - 0.32));
    float dn = rid - (uv.y + uTilt.y * 0.03);
    float dp = max(dn, 0.0);
    float below = smoothstep(-0.0015, 0.0015, dn) * uDune;
    float sx = exp(-abs(x - sp.x) * 1.9);
    float up = clamp((sp.y + r - rid) / (r * 2.2), 0.0, 1.0);
    vec3 rim = uGlow * exp(-dp * 70.0) * sx * 1.3 * up + uGlow2 * 0.4 * exp(-dp * 7.0) * sx * 0.35 * up;
    col = mix(col, rim, below);
    bg = mix(bg, mix(uGround, uGroundDeep, smoothstep(0.0, 0.35, dp)), below);
    col += uGlow * exp(-max(-dn, 0.0) * 13.0) * sx * 0.38 * uDune * up * (1.0 - below);
  }
  col += uLine * exp(-abs(uv.y - sp.y) * 95.0) * exp(-abs(d.x) * 1.5) * 0.42 * uCorona;
  // The light, softened (never past white), over the sky: 1 - (1 - sky)(1 - light).
  // On a light sky it is gentler, or the sun washes out to white and loses the theme's colour.
  col = 1.0 - (1.0 - bg) * exp(-col * (1.25 - 0.55 * uLight));
  col = mix(col, uFlash, uWhite);
  col += (N(gl_FragCoord.xy / 256.0).a - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}`;
