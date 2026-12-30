import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Capacitor } from '@capacitor/core';
import { isTelevision } from '../tv/spatialNavigation';
import { diveSound, playIntro, releaseIntro, stopIntro, wakeIntro } from '../services/introSound';
import { SUN_WAIT_MS, SUN_WAIT_TV_MS, startSun, sunBegins, sunCandidate, sunEnded, themePalette, type SunHandle } from '../services/sunIntro';
import { duneClip, startSoftSun } from '../services/softSun';

/**
 * The launch: Horizon (owner's choice, 2026-11-16, from three proposals; the
 * desert dawn and its sun kept). Darkness and the last stars; a spark on the
 * horizon opens into a line of gold; the sky warms from the horizon up while
 * the sun crests behind it with a long light streak; then SAHRAE lands in
 * gold over ENTERTAINMENT, and the viewer is welcomed.
 *
 * Quieter (owner, 2026-12-30: "replicate how Apple does theirs"): the name comes into
 * focus rather than dropping in, one soft light passes over it, and the ending is a
 * slow step closer that dissolves into the app, not a dive and a burst.
 *
 * Every moving part is its own layer, moved by transform or opacity only, so
 * the graphics chip does the work (one SVG with moving shapes stuttered on a
 * TV, owner 2026-11-02). On a TV and on weak phones (html.tv-mode / low-gfx)
 * the light sweeping over the letters is left out. Anyone who asked for less
 * motion gets the finished scene, no sound, and a quick fade.
 * Colours follow the theme (--logo-*, --acc-*).
 *
 * In depth (owner, 2026-11-17: "3D motion graphics that is interactive"):
 * the layers sit at real distances (stars far, the name near) and the scene
 * turns toward the mouse, a finger, the phone's tilt or the remote's arrows.
 * A tap or OK enters the app.
 * Every layer is a flat plane turned by the graphics chip; the planes are
 * scaled so that, facing straight on, the scene is exactly as before.
 *
 * Smooth, at Netflix's pace, with sound (owner, 2026-11-19: "very laggy …
 * giving off cheap"). The lag was work redrawn every frame on the page's own
 * thread while the home page was being built under it: the name's spacing and
 * reveal mask, the light sweeping over the letters, the sand, the moving grain
 * and the closing circle mask. Now every moving part only moves, grows or
 * fades, which the graphics chip does alone, so nothing the page is doing can
 * hold it up; the sweep is a window moving over a still copy of the name, the
 * ending a burst of light from the sun. Four seconds in all, as Netflix's is,
 * and its sound (services/introSound) starts with the first frame on the same
 * clock: the warp rises as the light opens, lands as SAHRAE does (HIT), and
 * rushes as the camera dives into the sun. Then the viewer is welcomed by name.
 *
 * A real 3D sun (owner, 2026-12-09, "Dawn over the dunes", chosen from three
 * proposals: "lifelike, the actual sun ... clear ... at least 1080p, 720p ...
 * not cause any lag whatsoever"). Where the device can, the sky, the turning
 * sun with its moving surface and corona, and the dunes are drawn by the
 * graphics chip in a worker (services/sunWorker), off this page's thread, at
 * the screen's own resolution: up to 1080 lines and never fewer than 720. The
 * name, the welcome and the ending stay the layers above, on the same clock.
 * A device that cannot draw it sharp and smooth (measured once, remembered)
 * keeps the scene above, which is sharp at any size.
 */
const WORD = 'SAHRAE';

/**
 * The intro plays once per visit. A reload (a newer library from the cloud, a
 * language change, recovering from an error) does not play it again; opening
 * the app afresh does. A browser that brings back yesterday's tabs brings back
 * their notes too, so this one carries the time the page was last left, and a
 * page left half an hour ago is a new visit.
 */
const PLAYED_KEY = 'sahrae.introPlayed';
const VISIT_MS = 30 * 60_000;
const markPlayed = () => { try { sessionStorage.setItem(PLAYED_KEY, String(Date.now())); } catch { /* plays again next reload */ } };
const playedBefore = (() => {
  try {
    const on = Date.now() - Number(sessionStorage.getItem(PLAYED_KEY) || 0) < VISIT_MS;
    window.addEventListener('pagehide', () => { if (sessionStorage.getItem(PLAYED_KEY)) markPlayed(); });
    return on;
  } catch { return false; }
})();
let playedNow = false;
/** Not under the update screen either: it plays on the new version. */
const updating = () => typeof document !== 'undefined' && document.documentElement.classList.contains('update-open');
const playedThisVisit = () => playedBefore || playedNow || updating();

/** One scene unit: a hundredth of the largest 16:9 frame that fits the screen's width. */
const sceneUnit = () => {
  const el = document.documentElement;
  const w = el.clientWidth || window.innerWidth, h = el.clientHeight || window.innerHeight;
  return Math.min(w, (h * 16) / 9) / 100;
};

/** The last stars: one dot with many shadows, placed once. */
function starShadows(): string {
  const w = window.innerWidth, h = window.innerHeight;
  const out: string[] = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < 64; i++) {
    const x = Math.round(rnd() * w), y = Math.round(rnd() * h * 0.55), a = (0.2 + rnd() * 0.55).toFixed(2);
    out.push(`${x}px ${y}px 0 ${rnd() < 0.15 ? 1 : 0}px rgba(255,240,220,${a})`);
  }
  return out.join(',');
}

/** When the scene has finished arriving: the name is lit, the sun is up, the viewer welcomed (index.css .hz-*). */
const SETTLED_MS = 2900;
/** When the dive into the app starts on the website. */
const OUT_MS = 3150;
/** The dive into the sun that opens onto the app: four seconds in all. */
const FADE_MS = 850;

/**
 * `onShown` is called once the opening is really on screen. The app builds the
 * home page under it only then: on a TV, building it first held the screen
 * for longer than the whole intro (owner, TCL, 2026-11-01). In the apps and on
 * a TV even building it during the opening stalls the opening, so there it is
 * built once the scene has settled, under its still frame, and the opening
 * fades only after the home page has been drawn.
 */
/** A layer at depth `z` (px; negative is further away), scaled to look the same size head-on. */
const PERSPECTIVE = 900;
const plane = (z: number): CSSProperties => ({ transform: `translateZ(${z}px) scale(${((PERSPECTIVE - z) / PERSPECTIVE).toFixed(4)})` });

/** "Good evening, Amina. Welcome back." Or, the first time on this device, "Welcome to Sahrae, Amina." */
const WELCOMED_KEY = 'sahrae.welcomed.v1';
function welcomeLine(name?: string, profileId?: string): string {
  const first = name?.trim().split(/\s+/)[0];
  if (!first) return '';
  let seen: string[] = [];
  try { seen = JSON.parse(localStorage.getItem(WELCOMED_KEY) || '[]'); } catch { /* none */ }
  const id = profileId || first;
  if (!seen.includes(id)) {
    try { localStorage.setItem(WELCOMED_KEY, JSON.stringify([...seen, id].slice(-20))); } catch { /* asked again next time */ }
    return `${'Welcome to Sahrae'}, ${first}.`;
  }
  const h = new Date().getHours();
  const part = h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : h >= 17 && h < 22 ? 'Good evening' : 'Hello';
  return `${part}, ${first}. ${'Welcome back.'}`;
}

export default function SplashIntro({ onShown, name, profileId }: { onShown?: () => void; name?: string; profileId?: string } = {}) {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [phase, setPhase] = useState<'in' | 'out' | 'done'>(() => (playedThisVisit() ? 'done' : 'in'));
  const [unit] = useState(() => (typeof window === 'undefined' ? 10 : sceneUnit()));
  const [stars] = useState(() => (typeof window === 'undefined' ? '' : starShadows()));
  const native = Capacitor.isNativePlatform();
  // A TV gets the website's opening, every part of it (owner, 2026-11-20: "the opening
  // on the TV is lagging … make it so I can tell no difference"), drawn FLAT: the depth
  // (six tilted planes, some enlarged half again) is what a TV's graphics chip could not
  // keep up with, and on a TV it only answered the remote's arrows. Only weak graphics
  // (a renderer that crashed) still get the plain scene.
  const plain = typeof document !== 'undefined' && document.documentElement.classList.contains('low-gfx');
  const flat = !plain && typeof document !== 'undefined' && isTelevision();
  const at = (z: number) => (flat ? undefined : plane(z));
  const [hello] = useState(() => (typeof window === 'undefined' || playedThisVisit() ? '' : welcomeLine(name, profileId)));
  const rootRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef(false);
  const showOnce = () => { if (shownRef.current) return; shownRef.current = true; onShown?.(); };
  const skipRef = useRef<() => void>(() => {});
  // The 3D sun: tried where the browser can draw it off the page's thread; 'wait' until its first frame is ready.
  // Not ruled out by `plain`: that is set for 2 GB of memory, which most TV boxes have (sunCandidate).
  const [sunWanted] = useState(() => typeof window !== 'undefined' && !playedThisVisit() && sunCandidate());
  const [sun, setSun] = useState<'wait' | 'on' | 'off'>(sunWanted ? 'wait' : 'off');
  const [go, setGo] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // A canvas can be handed to a worker once: a second try needs a new one.
  const [canvasNo, setCanvasNo] = useState(0);
  const sunRef = useRef<SunHandle | null>(null);
  // Where the worker's sun cannot be had, the same ball drawn without the graphics chip: never a flat disc.
  const ballRef = useRef<HTMLCanvasElement>(null);
  const [dunes] = useState(() => (typeof window === 'undefined' ? '' : duneClip(window.innerWidth / Math.min(window.innerWidth, window.innerHeight) / 2)));
  useEffect(() => {
    if (sun !== 'off' || phase === 'done' || !ballRef.current) return;
    return startSoftSun(ballRef.current, themePalette(), !!reduce);
  }, [sun, phase === 'done', reduce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (playedThisVisit()) { showOnce(); return; }
    const out = () => { setPhase('out'); diveSound(); if (!reduce) sunRef.current?.out(); releaseIntro(); };
    let clockAt = 0;
    let t1 = 0, t2 = 0, raf2 = 0, raf = 0, safety = 0, started = false, gone = false;
    const twoFrames = (fn: () => void) => { raf2 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(fn); }); };
    const start = () => {
      if (started) return;
      started = true;
      playedNow = true; markPlayed();
      // The scene's clock starts here, the sound's with it.
      rootRef.current?.classList.add('hz-go');
      setGo(true);
      clockAt = performance.timeOrigin + performance.now();
      if (reduce) sunRef.current?.still(); else sunRef.current?.go(clockAt);
      if (!reduce) playIntro(performance.now());
      if ((isTelevision() || native) && !reduce) {
        t1 = window.setTimeout(() => {
          showOnce();
          twoFrames(() => {
            out();
            t2 = window.setTimeout(() => setPhase('done'), FADE_MS);
          });
        }, SETTLED_MS);
        return;
      }
      showOnce();
      const still = sunRef.current ? 1500 : 500;
      t1 = window.setTimeout(out, reduce ? still : OUT_MS);
      t2 = window.setTimeout(() => setPhase('done'), reduce ? still + 350 : OUT_MS + FADE_MS);
    };
    // A tap or OK enters the app at once.
    skipRef.current = () => {
      start();
      clearTimeout(t1); clearTimeout(t2);
      showOnce();
      stopIntro(0.35);
      sunRef.current?.out();
      twoFrames(() => {
        setPhase('out');
        t2 = window.setTimeout(() => setPhase('done'), FADE_MS);
      });
    };
    // Two frames: the first is drawn by the time the second is asked for.
    const begin = () => {
      raf = requestAnimationFrame(() => requestAnimationFrame(start));
      safety = window.setTimeout(start, 400); // a page in the background draws no frames
    };
    // The 3D sun first draws its opening frame in its worker; the clock starts once it has,
    // or, if this device cannot draw it sharp and smooth, the scene above starts instead.
    if (!reduce) wakeIntro();
    if (sunWanted && canvasRef.current) {
      const until = performance.now() + (isTelevision() ? SUN_WAIT_TV_MS : SUN_WAIT_MS);
      sunBegins();
      // Left or closed during the opening: not a crash.
      window.addEventListener('pagehide', sunEnded);
      document.addEventListener('visibilitychange', () => { if (document.hidden) sunEnded(); }, { once: true });
      const freshCanvas = () => new Promise<void>((r) => { setCanvasNo((n) => n + 1); window.setTimeout(r, 40); });
      // Tried up to three times within the wait: a start that fails at once (graphics memory
      // still held by what ran before, a worker that did not load) usually works the next time.
      const attempt = async (n: number): Promise<SunHandle | null> => {
        const left = until - performance.now();
        if (gone || started || !canvasRef.current || left < 300) return null;
        const h = await startSun(canvasRef.current, left);
        if (h || n >= 3) return h;
        await new Promise((r) => window.setTimeout(r, 150 * n));
        await freshCanvas();
        return attempt(n + 1);
      };
      // The device took the graphics memory back while the sun was up: drawn again, on the same clock.
      let again = 0;
      const watch = (h: SunHandle) => {
        h.onLost = () => {
          if (gone || again++ > 0) return;
          void freshCanvas().then(() => (canvasRef.current && !gone ? startSun(canvasRef.current, 2500) : null)).then((h2) => {
            if (!h2) return;
            if (gone) { h2.stop(); return; }
            sunRef.current = h2;
            if (reduce) h2.still(); else h2.go(clockAt || undefined);
          });
        };
      };
      void attempt(1).then((h) => {
        if (gone || started) { h?.stop(); return; }
        sunRef.current = h;
        if (h) watch(h);
        setSun(h ? 'on' : 'off');
        begin();
      });
    } else begin();
    return () => { gone = true; cancelAnimationFrame(raf); cancelAnimationFrame(raf2); clearTimeout(safety); clearTimeout(t1); clearTimeout(t2); stopIntro(0.2); sunRef.current?.stop(); sunRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);

  // The scene turns toward the mouse, a finger, the phone's tilt or the remote.
  useEffect(() => {
    if (phase === 'done' || reduce || flat) return;
    const world = worldRef.current;
    if (!world) return;
    // Up and down a little less than side to side: the name sits low, near the bottom of the frame.
    const maxY = plain ? 5 : 9, maxX = plain ? 2 : 3;
    let tx = 0, ty = 0, back = 0;
    const aim = (nx: number, ny: number) => {
      tx = Math.max(-1, Math.min(1, nx)); ty = Math.max(-1, Math.min(1, ny));
      world.style.setProperty('--ry', `${(tx * maxY).toFixed(2)}deg`);
      world.style.setProperty('--rx', `${(-ty * maxX).toFixed(2)}deg`);
      sunRef.current?.tilt(tx, ty);
    };
    const onMove = (e: PointerEvent) => aim(e.clientX / window.innerWidth * 2 - 1, e.clientY / window.innerHeight * 2 - 1);
    const onTilt = (e: DeviceOrientationEvent) => { if (e.gamma == null || e.beta == null) return; aim(e.gamma / 30, (e.beta - 45) / 30); };
    const onKey = (e: KeyboardEvent) => {
      if (updating()) return; // the update screen is in front
      const k = e.key;
      if (k === 'Enter' || k === ' ' || k === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); skipRef.current(); return; }
      const d: Record<string, [number, number]> = { ArrowLeft: [-0.6, 0], ArrowRight: [0.6, 0], ArrowUp: [0, -0.6], ArrowDown: [0, 0.6] };
      if (!d[k]) return;
      e.preventDefault(); e.stopImmediatePropagation();
      aim(tx + d[k][0], ty + d[k][1]);
      window.clearTimeout(back);
      back = window.setTimeout(() => aim(0, 0), 1400);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('deviceorientation', onTilt);
    window.addEventListener('keydown', onKey, true);
    // An update is offered first; the opening plays on the new version (UpdateGate).
    const onUpdate = () => skipRef.current();
    window.addEventListener('sahrae:update-open', onUpdate);
    return () => {
      window.removeEventListener('sahrae:update-open', onUpdate);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('deviceorientation', onTilt);
      window.removeEventListener('keydown', onKey, true);
      window.clearTimeout(back);
    };
  }, [phase === 'done', reduce, plain, flat]); // eslint-disable-line react-hooks/exhaustive-deps

  // Once the app is showing, the sun's worker and its graphics memory are let go.
  useEffect(() => { if (phase === 'done') { sunRef.current?.stop(); sunRef.current = null; if (sunWanted) sunEnded(); } }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // The page is now in front: a TV gives the remote its start (spatialNavigation listens).
  // eslint-disable-next-line react-hooks/rules-of-hooks
  useEffect(() => { if (phase === 'done') window.dispatchEvent(new Event('sahrae:screen-ready')); }, [phase]);
  if (phase === 'done') return null;

  const cls = ['hz fixed inset-0 z-[200] overflow-hidden', go ? 'hz-go' : '', sun !== 'off' ? 'hz-sun3d' : '', plain ? 'hz-plain' : '', flat ? 'hz-flat' : '', phase === 'out' ? 'hz-out' : '', reduce ? 'hz-still' : ''].filter(Boolean).join(' ');
  return (
    <div ref={rootRef} className={cls} style={{ '--s': `${unit}px` } as CSSProperties} aria-hidden onClick={() => skipRef.current()}>
      {/* The 3D sun, drawn by its worker at the screen's own sharpness (services/sunWorker). */}
      {sunWanted && sun !== 'off' && <canvas key={canvasNo} ref={canvasRef} className="hz-canvas" />}
      <div className="hz-scene">
        <div className="hz-world" ref={worldRef}>
          <div className="hz-plane" style={at(-420)}><div className="hz-stars" style={{ boxShadow: stars }} /></div>
          <div className="hz-plane" style={at(-260)}><div className="hz-dawn" /></div>
          <div className="hz-plane" style={at(-200)}><div className="hz-sunmask"><div className="hz-halo" /><div className="hz-sun">{sun === 'off' && <canvas ref={ballRef} className="hz-ball" />}</div></div></div>
          <div className="hz-plane" style={at(-120)}>
            <div className="hz-bloom" />
            <div className="hz-line" />
            <div className="hz-rim" style={{ clipPath: dunes }} />
            <div className="hz-ground" style={{ clipPath: dunes }}><div className="hz-spill" /></div>
            <div className="hz-streak" />
            <div className="hz-spark" />
          </div>
          <div className="hz-plane" style={at(140)}>
            <div className="hz-title">
              {/* The sweep of light: a window moving over a still, brighter copy of the name. */}
              <h1 className="hz-word">{WORD}{!plain && <span className="hz-soft">{WORD}</span>}{!plain && <span className="hz-sheenwin"><span className="hz-sheen">{WORD}</span></span>}</h1>
              <span className="hz-sub">Entertainment</span>
              {hello && <p className="hz-hello">{hello}</p>}
            </div>
          </div>
        </div>
      </div>
      <div className="hz-vignette" />
      {/* The ending: a breath of light from the sun as the scene dissolves. */}
      <div className="hz-flash" />
    </div>
  );
}
