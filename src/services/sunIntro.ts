/**
 * Starts the opening's 3D sun (services/sunWorker) and talks to it.
 *
 * The sun is used only where it can be both sharp and smooth (owner,
 * 2026-12-09): the browser must be able to hand the canvas to a worker (so the
 * sun never waits for the page), and the device must draw the heaviest frame
 * within budget, measured once and remembered. A weaker device draws a lighter
 * sun (sunCore SunTier: less detail, then 720 lines, then a steady 30 a second);
 * only one with no graphics chip to speak of gets the CSS opening (Horizon).
 * A start that fails is tried again on a fresh canvas within the same opening, and
 * nothing is remembered as "off" (owner, 2026-12-29: it fell back "at times"). Once a device has drawn the sun, nothing that happens in a later launch turns
 * it off (owner, 2026-12-12: "we are not having the 3D [sun] opening").
 */
import { MIN_LINES, SUN_KEY, horizonY, renderSize, stepDown, type SunTier, sunPalette, type RGB, type SunPalette } from './sunCore';
import { gpuReport } from './gpu';

export interface SunHandle {
  /** Starts the scene's clock (an absolute time, performance.timeOrigin + now). */
  go(at?: number): void;
  /** The dive into the sun. */
  out(): void;
  /** Turns the scene toward the pointer, the tilt or the remote: -1..1 each way. */
  tilt(x: number, y: number): void;
  stop(): void;
  /** One still picture of the sun at rest (less motion asked for). */
  still(): void;
  /** Called if the device takes the graphics memory back while the sun is showing. */
  onLost?: () => void;
  tier: SunTier;
  size: { w: number; h: number };
}

interface Stored { tier: SunTier; w: number; h: number; miss?: number; at?: number }

/** Openings the app died in, one after another, before the sun is rested, and for how long. */
export const SUN_CRASHES = 3, SUN_RETRY_MS = 86_400_000;
/** One that draws a lighter sun is measured again after a week (it may only have been busy). */
export const SUN_REMEASURE_MS = 7 * 86_400_000;
/**
 * The longest the opening waits for the sun, both tries together. It starts the moment the
 * sun is ready, so only a slow start waits: 1.5 s (3 s on a TV) was sometimes not enough on
 * a cold start, and that launch opened flat. Past this it opens with the same ball drawn
 * without the graphics chip (services/softSun).
 */
export const SUN_WAIT_MS = 3500, SUN_WAIT_TV_MS = 5000;
/** Launches in a row with no answer before the lightest sun is asked for. */
const MISSES = 2;

/**
 * An opening that was under way when the app died. The app as a whole is flattened after a
 * crash (graphicsTier), but a film page crashing says nothing about the sun, and that kept
 * it off for three days. Only crashes in the opening itself count, and they ask for a
 * lighter sun first.
 */
const LIVE_KEY = 'sahrae.introSun.live';
function crashes(): { n: number; at: number } {
  try { const v = JSON.parse(localStorage.getItem(LIVE_KEY) || 'null'); return v && typeof v.n === 'number' ? v : { n: 0, at: 0 }; } catch { return { n: 0, at: 0 }; }
}
/** The opening begins: noted until it ends, so a crash in between is seen next time. */
export function sunBegins(): void { try { localStorage.setItem(LIVE_KEY, JSON.stringify({ n: crashes().n + 1, at: Date.now() })); } catch { /* not noted */ } }
/** The opening ended, or the app was left in the ordinary way. */
export function sunEnded(): void { try { localStorage.removeItem(LIVE_KEY); } catch { /* ignore */ } }

function readStored(): Stored | null {
  try { const v = JSON.parse(localStorage.getItem(SUN_KEY) || 'null'); return v && typeof v.tier === 'string' ? v : null; } catch { return null; }
}
function store(v: Stored, at = Date.now()): void { try { localStorage.setItem(SUN_KEY, JSON.stringify({ ...v, at })); } catch { /* measured again next time */ } }

const absNow = () => performance.timeOrigin + performance.now();

function screenSize() {
  const w = window.innerWidth || document.documentElement.clientWidth, h = window.innerHeight || document.documentElement.clientHeight;
  const size = renderSize(w, h, window.devicePixelRatio || 1);
  return { size, low: renderSize(w, h, window.devicePixelRatio || 1, MIN_LINES), hz: horizonY(size.w, size.h) };
}

/**
 * Whether to try the sun at all on this device and browser.
 *
 * Not ruled out by little memory or few cores (html.low-gfx): most TV boxes have
 * 2 GB, and that kept the sun off every TV (owner, 2026-12-10). The sun is drawn
 * by the graphics chip in a worker, so what rules it out is no graphics chip (a
 * software renderer), or the app dying in the opening several times running; how much
 * detail this chip keeps up with is measured on the first run, as on any device.
 */
export function sunCandidate(): boolean {
  try {
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return false;
    if (!('transferControlToOffscreen' in HTMLCanvasElement.prototype)) return false;
    if (gpuReport().software) return false;
    const c = crashes();
    if (c.n >= SUN_CRASHES && Date.now() - c.at >= SUN_RETRY_MS) sunEnded();
    return !(c.n >= SUN_CRASHES && Date.now() - c.at < SUN_RETRY_MS);
  } catch { return false; }
}

/**
 * Hands `canvas` to the worker and resolves once the first frame is drawn, or
 * with null (use the CSS opening) if this device cannot draw it sharp and
 * smooth, or has not answered within `waitMs`.
 */
/**
 * The theme's colours as the scene needs them (the same ones the flat opening
 * uses): read once at the start, the theme can't change in four seconds.
 */
export function themePalette(): SunPalette {
  const root = document.documentElement;
  const probe = document.createElement('i');
  probe.style.display = 'none';
  root.appendChild(probe);
  const cs = getComputedStyle(root);
  const read = (name: string, rgbList = false): RGB | undefined => {
    if (!cs.getPropertyValue(name).trim()) return undefined;
    probe.style.color = '';
    probe.style.color = rgbList ? `rgb(var(${name}))` : `var(${name})`;
    const m = getComputedStyle(probe).color.match(/[\d.]+/g);
    return m && m.length >= 3 ? [+m[0] / 255, +m[1] / 255, +m[2] / 255] : undefined;
  };
  try {
    return sunPalette({
      page: read('--zinc-950'), groundTop: read('--zinc-800'), acc: read('--acc-rgb', true), acc2: read('--acc2-rgb', true),
      logo1: read('--logo-1'), logo2: read('--logo-2'), logoHi: read('--logo-hi'),
    }, root.dataset.mode === 'light');
  } finally { probe.remove(); }
}

export function startSun(canvas: HTMLCanvasElement, waitMs = SUN_WAIT_MS): Promise<SunHandle | null> {
  return new Promise((resolve) => {
    let worker: Worker;
    const { size, low, hz } = screenSize();
    const prev = readStored();
    // A tier measured for this screen size is reused; a new size is measured again.
    const fresh = prev && (prev.tier === 'full' || Date.now() - (prev.at || 0) < SUN_REMEASURE_MS);
    // After a crash in the opening, or two launches with no answer, the lightest one.
    const forced = crashes().n > 1 || (prev?.miss || 0) >= MISSES;
    const known: SunTier | null = forced ? 'calm'
      : prev && fresh && prev.tier !== 'off' && prev.w === size.w && prev.h === size.h ? prev.tier : null;
    let off: OffscreenCanvas;
    try {
      canvas.width = size.w; canvas.height = size.h;
      off = canvas.transferControlToOffscreen();
      worker = new Worker(new URL('./sunWorker.ts', import.meta.url), { type: 'module' });
    } catch { resolve(null); return; }
    let settled = false;
    // A page out of sight barely runs (the app opened and swapped away, a
    // background tab): a slow start or missed frames then say nothing about
    // the device, so nothing is recorded against it.
    let wasHidden = document.visibilityState !== 'visible';
    const onVis = () => { if (document.visibilityState !== 'visible') wasHidden = true; };
    document.addEventListener('visibilitychange', onVis);
    const finish = (h: SunHandle | null) => { if (settled) return; settled = true; clearTimeout(timer); resolve(h); };
    const kill = () => { document.removeEventListener('visibilitychange', onVis); try { worker.postMessage({ type: 'stop' }); } catch { /* gone */ } setTimeout(() => worker.terminate(), 120); };
    let timer = 0;
    const giveUp = () => {
      if (settled) return;
      // Counted, so the next launch asks for a lighter sun. It is never turned off for it.
      if (!wasHidden) {
        const miss = (prev?.miss || 0) + 1;
        // Not measured yet: the size is left out, so the next launch still measures.
        store({ tier: prev?.tier || 'full', w: known ? size.w : 0, h: known ? size.h : 0, miss });
      }
      kill(); finish(null);
    };
    // The page may have been too busy to hear an answer that came in time: let it listen first.
    timer = window.setTimeout(() => window.setTimeout(giveUp, 60), waitMs);
    let handle: SunHandle | null = null;
    worker.onerror = () => { kill(); if (settled) handle?.onLost?.(); finish(null); };
    worker.onmessage = (e: MessageEvent) => {
      const m = e.data || {};
      if (m.type === 'ready') {
        if (settled) return;
        const tier: SunTier = m.tier || 'full';
        // Reused as it was: its date stays, so a lighter sun is measured again after its week.
        // One asked for after a bad launch is for this launch: the next is measured or as before.
        if (forced) store({ tier: prev?.tier || 'full', w: prev?.w || 0, h: prev?.h || 0, miss: 0 }, prev?.at);
        else store({ tier, w: size.w, h: size.h, miss: 0 }, known ? prev?.at : undefined);
        const onResize = () => { const s = screenSize(); try { const px = tier === 'low' || tier === 'calm' ? s.low : s.size; worker.postMessage({ type: 'size', w: px.w, h: px.h, hz: s.hz }); } catch { /* gone */ } };
        window.addEventListener('resize', onResize);
        handle = {
          tier, size,
          still: () => worker.postMessage({ type: 'still' }),
          go: (at = absNow()) => worker.postMessage({ type: 'go', at }),
          out: () => worker.postMessage({ type: 'out', at: absNow() }),
          tilt: (x, y) => worker.postMessage({ type: 'tilt', x, y }),
          stop: () => { window.removeEventListener('resize', onResize); if (handle) handle.onLost = undefined; kill(); },
        };
        finish(handle);
      } else if (m.type === 'lost') {
        kill(); handle?.onLost?.(); finish(null);
      } else if (m.type === 'fail') {
        // Nothing is kept against the device: the opening tries again on a fresh canvas.
        kill(); finish(null);
      } else if (m.type === 'frames') {
        // How smoothly it drew this time (kept for this visit, for checking on a device).
        try { sessionStorage.setItem('sahrae.introSun.frames', JSON.stringify({ tier: readStored()?.tier, size, ...m })); } catch { /* not kept */ }
      } else if (m.type === 'slow') {
        // Really slow this time: a lighter sun next time, never none.
        if (wasHidden) return;
        store({ tier: stepDown(readStored()?.tier), w: size.w, h: size.h, miss: 0 });
      }
    };
    let pal: SunPalette | undefined;
    try { pal = themePalette(); } catch { /* the default colours */ }
    worker.postMessage({ type: 'init', canvas: off, w: size.w, h: size.h, low, hz, tier: known, pal }, [off]);
  });
}
