/**
 * The opening's sun without the graphics chip (owner, 2026-12-29: the 3D sun "at times"
 * gave way to the 2D one, "this should not be recurring").
 *
 * When the worker's sun (services/sunWorker) cannot start in time, the opening used to show a
 * flat disc. This draws the same turning, granulated ball in the same colours with plain
 * arithmetic: every pixel's place on the ball is worked out once, so a frame is a few table
 * lookups. A device too slow even for that shows the ball standing still.
 */
import { makeNoise, type RGB, type SunPalette } from './sunCore';

/** Pixels across the ball. Shown at 250 to 330, and its surface is soft. */
export const SOFT_SIZE = 240;
const FRAME_MS = 42, TOO_SLOW_MS = 16;

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The surface's colour for each heat 0..1.45 in 256 steps, before the shading toward the rim. */
export function heatColours(pal: SunPalette): Float32Array {
  const out = new Float32Array(256 * 3);
  const mix = (a: RGB, b: RGB, k: number, c: number) => a[c] + (b[c] - a[c]) * k;
  for (let i = 0; i < 256; i++) {
    const f = (i / 255) * 1.45, fc = clamp(f), lo = clamp(fc * 2), hi = clamp(fc * 2 - 1);
    for (let c = 0; c < 3; c++) {
      const a = mix(pal.sunLo, pal.sunMid, lo, c);
      out[i * 3 + c] = a + (pal.sunHi[c] - a) * hi + (pal.sunHi[c] * 0.3 + 0.7) * f * f * f * 0.55;
    }
  }
  return out;
}

/** The ball, ready to draw at any turn: `draw(t)` fills `px` (RGBA) for `t` seconds in. */
export function softBall(pal: SunPalette, size = SOFT_SIZE): { px: Uint8ClampedArray; draw: (t: number) => void } {
  const noise = makeNoise(256, 7), heat = heatColours(pal), px = new Uint8ClampedArray(size * size * 4);
  const at: number[] = [], lon: number[] = [], row: number[] = [], mu: number[] = [];
  const half = size / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (x + 0.5 - half) / half, ny = -(y + 0.5 - half) / half, d = Math.sqrt(nx * nx + ny * ny);
    if (d >= 1) continue;
    const z = Math.sqrt(1 - d * d), i = y * size + x;
    // Leaned a little toward the viewer, as the worker's is, so it turns about a tilted axis.
    const ty = 0.96 * ny - 0.28 * z, tz = 0.28 * ny + 0.96 * z;
    at.push(i); lon.push(Math.atan2(nx, tz) / (2 * Math.PI)); row.push(ty); mu.push(z);
    px[i * 4 + 3] = Math.round(255 * clamp((1 - d) * half));
  }
  const n = at.length;
  const big = new Int32Array(n), med = new Int32Array(n), gran = new Int32Array(n), xs = new Float32Array(n), shade = new Float32Array(n), where = Int32Array.from(at);
  const line = (v: number) => (Math.floor(v * 256) & 255) << 8;
  for (let k = 0; k < n; k++) {
    xs[k] = lon[k] * 256;
    big[k] = line(row[k] * 0.6 + 0.5); med[k] = line(row[k] * 1.3); gran[k] = line(row[k] * 2.5);
    shade[k] = (0.34 + 0.66 * Math.pow(mu[k], 0.55)) * 2.3;
  }
  // The light, softened: 1 - exp(-light), as the worker's last step. Looked up, not worked out.
  const soft = new Uint8ClampedArray(1024);
  for (let i = 0; i < 1024; i++) soft[i] = Math.round(255 * (1 - Math.exp(-(i / 1023) * 8 * 1.25)));
  const draw = (t: number) => {
    const turn = ((0.6 + t * 0.22) / (2 * Math.PI)) * 256;
    for (let k = 0; k < n; k++) {
      const u = xs[k] + turn;
      const f = (noise[(big[k] + ((u * 2) & 255)) * 4 + 2] * 0.8 + noise[(med[k] + ((u * 4) & 255)) * 4 + 1] * 0.4 + noise[(gran[k] + ((u * 8) & 255)) * 4] * 0.5) / 255 - 0.25;
      const h = (f <= 0 ? 0 : f >= 1.45 ? 255 : (f * 175.86) | 0) * 3, s = shade[k] * 127.875, i = where[k] * 4;
      px[i] = soft[Math.min(1023, (heat[h] * s) | 0)];
      px[i + 1] = soft[Math.min(1023, (heat[h + 1] * s * 0.97) | 0)];
      px[i + 2] = soft[Math.min(1023, (heat[h + 2] * s * 0.97) | 0)];
    }
  };
  return { px, draw };
}

/** Turns the ball on `canvas` until stopped; `still` draws it once. */
export function startSoftSun(canvas: HTMLCanvasElement, pal: SunPalette, still = false): () => void {
  let raf = 0, off = false;
  try {
    canvas.width = canvas.height = SOFT_SIZE;
    const g = canvas.getContext('2d');
    if (!g) return () => {};
    const ball = softBall(pal), img = new ImageData(ball.px as Uint8ClampedArray<ArrayBuffer>, SOFT_SIZE, SOFT_SIZE);
    let from = 0, last = -1e9, slow = 0;
    const put = (t: number) => { ball.draw(t); g.putImageData(img, 0, 0); };
    put(0);
    if (still) return () => {};
    const tick = (now: number) => {
      if (off) return;
      from ||= now;
      if (now - last >= FRAME_MS) {
        last = now;
        const a = performance.now();
        put((now - from) / 1000);
        // Too slow to turn: it stands still, and the page keeps its time.
        slow = performance.now() - a > TOO_SLOW_MS ? slow + 1 : 0;
        if (slow >= 3) return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  } catch { /* the plain disc behind it shows */ }
  return () => { off = true; cancelAnimationFrame(raf); };
}

/**
 * The dunes' ridge as a clip for the ground, the same curve the worker draws
 * (sunCore FS): `asp` is half the screen's width over its shorter side.
 */
export const DUNE_LIFT = 9;
export function duneClip(asp: number): string {
  const pts: string[] = [];
  for (let i = 0; i <= 60; i++) {
    const x = (i / 60 * 2 - 1) * asp, e = clamp((Math.abs(x - 0.32) - 0.25) / 1.05);
    const rid = 0.034 * Math.sin(x * 3.1 + 0.6) + 0.021 * Math.sin(x * 7.3 + 1.2) + 0.009 * Math.sin(x * 17 + 0.3) + 0.045 * e * e * (3 - 2 * e);
    pts.push(`${(i / 60 * 100).toFixed(2)}% ${(DUNE_LIFT - rid * 100).toFixed(2)}vmin`);
  }
  return `polygon(${pts.join(',')},100% 100%,0 100%)`;
}
