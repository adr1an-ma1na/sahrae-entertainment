/**
 * Draws the opening's 3D sun (services/sunCore) on its own thread.
 *
 * Why a worker: while the opening plays, the app is building the home page on
 * the page's thread, and anything drawn there waits for it (the cause of the
 * old opening's lag, owner 2026-11-19). Here the sun has a thread to itself
 * and draws every frame whatever the page is doing. The name, the rule and the
 * welcome are page layers moved by the graphics chip alone, so they never wait
 * either.
 *
 * Messages in:  init {canvas, w, h, low, hz, tier}, go {at}, out {at}, tilt {x, y},
 *               size {w, h, hz}, stop.
 * Messages out: ready {tier}, fail {why, tier?}, frames {median, worst, missed, count}, slow, lost.
 */
import { DEFAULT_PALETTE, FS, HEAVY, VS, makeNoise, sunState, wasSlow, type SunPalette, type SunState, type SunTier } from './sunCore';

type Scope = {
  postMessage(m: unknown): void;
  onmessage: ((e: MessageEvent) => void) | null;
  requestAnimationFrame?: (cb: (t: number) => void) => number;
};
const scope = self as unknown as Scope;

/** Milliseconds a frame of the heaviest moment may take: room to spare within a 60 Hz frame (16.7 ms). */
const FULL_MS = 8, LITE_MS = 10, LOW_MS = 12;
/** Slower than this at 720 lines and it would be a slide show. */
const HOPELESS_MS = 120;

let cv: OffscreenCanvas | null = null;
let gl: WebGLRenderingContext | null = null;
let prog: WebGLProgram | null = null;
let U: Record<string, WebGLUniformLocation | null> = {};
let tex: WebGLTexture | null = null;
let hzY = -0.05, minSide = 1;
/** The theme's colours for the scene (services/sunCore sunPalette). */
let pal: SunPalette = DEFAULT_PALETTE;
let startAt = 0, outAt = -1, running = false;
const aim = [0, 0], tilt = [0, 0];
const gaps: number[] = [];
let lastFrame = 0, judged = false;
/** The calm tier draws every second frame: a steady 30, not an uneven 40. */
let calm = false, odd = false;

const clock = () => performance.timeOrigin + performance.now();
const nextFrame = (cb: () => void) => (scope.requestAnimationFrame ? scope.requestAnimationFrame(() => cb()) : setTimeout(cb, 16));

function compile(lite: boolean): void {
  const g = gl!;
  const sh = (type: number, src: string) => {
    const o = g.createShader(type)!;
    g.shaderSource(o, src); g.compileShader(o);
    if (!g.getShaderParameter(o, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(o) || 'shader');
    return o;
  };
  if (prog) g.deleteProgram(prog);
  const p = g.createProgram()!;
  g.attachShader(p, sh(g.VERTEX_SHADER, VS));
  g.attachShader(p, sh(g.FRAGMENT_SHADER, (lite ? '#define LITE\n' : '') + FS));
  g.bindAttribLocation(p, 0, 'p');
  g.linkProgram(p);
  if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p) || 'link');
  g.useProgram(p);
  prog = p;
  U = {};
  for (const n of ['uAsp', 'uN', 'uT', 'uCorona', 'uStars', 'uWhite', 'uSpin', 'uDune', 'uDrop', 'uHz', 'uZoom', 'uSun', 'uTilt', 'uSky', 'uSkyGlow', 'uGround', 'uGroundDeep', 'uSunLo', 'uSunMid', 'uSunHi', 'uGlow', 'uGlow2', 'uLine', 'uFlash', 'uLight']) U[n] = g.getUniformLocation(p, n);
  g.uniform1i(U.uN, 0);
  colours();
  aspect();
}

/** The theme's colours into the program (they stay set for every frame it draws). */
function colours(): void {
  const g = gl!;
  for (const k of ['sky', 'skyGlow', 'ground', 'groundDeep', 'sunLo', 'sunMid', 'sunHi', 'glow', 'glow2', 'line', 'flash'] as const) {
    const c = pal[k];
    g.uniform3f(U['u' + k[0].toUpperCase() + k.slice(1)], c[0], c[1], c[2]);
  }
  g.uniform1f(U.uLight, pal.light ? 1 : 0);
}

function aspect(): void {
  if (!gl || !cv) return;
  minSide = Math.min(cv.width, cv.height);
  gl.viewport(0, 0, cv.width, cv.height);
  if (prog) gl.uniform2f(U.uAsp, cv.width / minSide / 2, cv.height / minSide / 2);
}

function setup(): void {
  const g = gl!;
  const b = g.createBuffer();
  g.bindBuffer(g.ARRAY_BUFFER, b);
  // Two triangles covering the screen exactly.
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), g.STATIC_DRAW);
  g.enableVertexAttribArray(0);
  g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
  tex = g.createTexture();
  g.activeTexture(g.TEXTURE0);
  g.bindTexture(g.TEXTURE_2D, tex);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, 256, 256, 0, g.RGBA, g.UNSIGNED_BYTE, makeNoise(256, 7));
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.REPEAT);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.REPEAT);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
  g.disable(g.DEPTH_TEST); g.disable(g.BLEND);
}

function draw(s: SunState, t: number): void {
  const g = gl!;
  g.uniform1f(U.uT, t); g.uniform1f(U.uCorona, s.corona); g.uniform1f(U.uStars, s.stars);
  g.uniform1f(U.uWhite, s.white); g.uniform1f(U.uSpin, s.spin); g.uniform1f(U.uDune, s.dune);
  g.uniform1f(U.uDrop, s.drop); g.uniform1f(U.uHz, hzY); g.uniform1f(U.uZoom, s.zoom);
  g.uniform3f(U.uSun, s.x, s.y, s.r); g.uniform2f(U.uTilt, tilt[0], tilt[1]);
  g.drawArrays(g.TRIANGLES, 0, 6);
}

/**
 * Average milliseconds per frame of the heaviest moment, the graphics chip waited for.
 * One frame settles it when it is far past `budget`: five of them at each level took a slow
 * chip so long that the opening stopped waiting for the sun (2026-12-29).
 */
function measure(budget: number): number {
  const g = gl!, px = new Uint8Array(4);
  const sync = () => g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px);
  draw(HEAVY, 1); sync(); // the first draw also finishes preparing the program
  const a = performance.now();
  draw(HEAVY, 1); sync();
  const one = performance.now() - a;
  if (one > budget * 3) return one;
  const b = performance.now();
  for (let i = 1; i < 5; i++) draw(HEAVY, 1 + i / 60);
  sync();
  return (performance.now() - b) / 4;
}

function frame(): void {
  if (!running || !gl) return;
  const now = clock();
  const t = Math.max(0, (now - startAt) / 1000);
  const o = outAt < 0 ? -1 : Math.max(0, (now - outAt) / 1000);
  tilt[0] += (aim[0] - tilt[0]) * 0.08; tilt[1] += (aim[1] - tilt[1]) * 0.08;
  odd = !odd;
  if (!calm || odd || o >= 0.7) draw(sunState(t, o, hzY), t);
  // Watching how it keeps up while the scene arrives: a device that is really slow
  // draws a lighter sun next time (sunCore wasSlow, stepDown); it is never turned off.
  if (lastFrame && t < 3) gaps.push(now - lastFrame);
  lastFrame = now;
  if (!judged && t >= 3 && gaps.length > 12) {
    judged = true;
    const g = gaps.slice(3), r = wasSlow(g);
    scope.postMessage({ type: 'frames', median: Math.round(r.median * 10) / 10, worst: Math.round(r.worst), missed: r.missed, count: g.length });
    if (r.slow) scope.postMessage({ type: 'slow' });
  }
  if (o > 1.2) { running = false; return; }
  nextFrame(frame);
}

scope.onmessage = (e: MessageEvent) => {
  const m = e.data || {};
  switch (m.type) {
    case 'init': {
      try {
        cv = m.canvas as OffscreenCanvas;
        cv.width = m.w; cv.height = m.h; hzY = m.hz;
        if (m.pal) pal = m.pal as SunPalette;
        gl = cv.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }) as WebGLRenderingContext | null;
        if (!gl) { scope.postMessage({ type: 'fail', why: 'no webgl' }); return; }
        (cv as unknown as EventTarget).addEventListener('webglcontextlost', () => { running = false; scope.postMessage({ type: 'lost' }); });
        setup();
        let tier: SunTier = m.tier && m.tier !== 'off' ? m.tier : 'full';
        const small = () => { if (cv && m.low) { cv.width = m.low.w; cv.height = m.low.h; aspect(); } };
        compile(tier !== 'full');
        if (tier === 'low' || tier === 'calm') small();
        if (!m.tier) {
          // First time on this device: measure the heaviest frame at full sharpness.
          const full = measure(FULL_MS);
          if (full > FULL_MS) {
            tier = 'lite'; compile(true);
            // Nowhere near it: less detail alone will not do, so that step is not timed.
            if (full > FULL_MS * 6 || measure(LITE_MS) > LITE_MS) {
              // 720 lines, then 720 lines at a steady 30. Only a chip that cannot do that goes without.
              tier = 'low'; small();
              const ms = measure(LOW_MS);
              // Measured while the app is starting, so a high figure is as often a busy moment as a
              // weak chip: the calm sun, not none (2026-12-29). Only past any use is it given up.
              if (ms > HOPELESS_MS) { scope.postMessage({ type: 'fail', why: 'slow' }); return; }
              if (ms > LOW_MS) tier = 'calm';
            }
          }
        }
        calm = tier === 'calm';
        draw(sunState(0, -1, hzY), 0); // the first frame: the night before the dawn
        scope.postMessage({ type: 'ready', tier });
      } catch (err) {
        scope.postMessage({ type: 'fail', why: String((err as Error)?.message || err) });
      }
      break;
    }
    case 'go':
      startAt = typeof m.at === 'number' ? m.at : clock();
      if (!running) { running = true; nextFrame(frame); }
      break;
    case 'still':
      // Less motion asked for: the sun at rest, one picture of it.
      if (gl) draw(sunState(3, -1, hzY), 3);
      break;
    case 'out':
      if (outAt < 0) outAt = typeof m.at === 'number' ? m.at : clock();
      if (!running && gl) { running = true; nextFrame(frame); }
      break;
    case 'tilt':
      aim[0] = m.x; aim[1] = m.y;
      break;
    case 'size':
      if (cv && gl) { cv.width = m.w; cv.height = m.h; hzY = m.hz; aspect(); }
      break;
    case 'stop':
      running = false;
      try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* gone already */ }
      gl = null;
      break;
  }
};
