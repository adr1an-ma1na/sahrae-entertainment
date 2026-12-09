/**
 * Picture sharpening, TV only (owner, 2026-12-09: "go ahead with the sharpening
 * filter on TV").
 *
 * These servers send standard-range 720p or 1080p, which a 4K TV stretches and
 * softens. A light unsharp mask on the film (a 3x3 SVG convolution, run by the
 * graphics chip) brings back some edge detail. It is not HDR and adds no
 * resolution: it makes the edges that are there crisper.
 *
 * Only the film is touched, never a player's buttons or subtitles drawn beside
 * it. Only pictures of 720p or lower are sharpened (owner, 2026-12-09: "let it kick in
 * for 720p pictures and lower"); a sharper picture is left as it is, and when a
 * server's player changes quality mid-film it follows. If the TV box starts
 * dropping frames (over 8% in ten seconds of playing), it turns itself off and
 * says so, and Sahrae steps the setting down for next time.
 *
 * The same filter runs inside servers' frames in the apps
 * (android-overlay/.../frame-options.js, {sahrae:'sharpen'}); keep the numbers equal.
 */
export type SharpLevel = 0 | 1 | 2;
export type SharpWhy = 'slow' | 'hd';
/** Strength of the mask for Off, Sharp and Sharper. */
export const SHARP = [0, 0.2, 0.45] as const;
export const SHARP_LABELS = ['Off', 'Sharp', 'Sharper'] as const;
/** Frames dropped, of those shown, that switch it off. */
export const SHARP_DROP_LIMIT = 0.08;
/**
 * The tallest picture sharpened, in 16:9 rows: 720p, with room for odd encodes
 * (1280x704). Measured by height or by width, whichever says more, so a wide film
 * at 1080p (1920x800) counts as 1080p, and a wide one at 720p (1280x536) as 720p.
 */
export const SHARP_MAX_ROWS = 760;
export function sharpRows(w: number, h: number): number { return Math.round(Math.max(h || 0, ((w || 0) * 9) / 16)); }
export const sharpWanted = (w: number, h: number): boolean => h > 0 && sharpRows(w, h) <= SHARP_MAX_ROWS;
export const SHARP_KEY = 'sahrae.player.sharpen.v1';

/** The 3x3 unsharp mask for strength `a`: the pixel lifted, its four neighbours taken away. */
export function sharpKernel(a: number): string {
  const n = -a, c = 1 + 4 * a;
  return [0, n, 0, n, c, n, 0, n, 0].map((x) => +x.toFixed(3)).join(' ');
}

export function readSharp(tv: boolean): SharpLevel {
  try {
    const v = localStorage.getItem(SHARP_KEY);
    if (v === '0' || v === '1' || v === '2') return Number(v) as SharpLevel;
  } catch { /* private mode */ }
  return tv ? 1 : 0;
}
export function saveSharp(level: SharpLevel): void { try { localStorage.setItem(SHARP_KEY, String(level)); } catch { /* this film only */ } }

/** After a box could not keep up: one step down, kept for next time. */
export function stepDown(level: SharpLevel): SharpLevel { return (level > 0 ? level - 1 : 0) as SharpLevel; }

function filterUrl(doc: Document, a: number): string {
  const id = 'sahrae-sharp';
  let m: Element | null = doc.getElementById(id + '-m');
  if (!m) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none');
    const f = doc.createElementNS(NS, 'filter');
    for (const [k, v] of [['id', id], ['x', '0'], ['y', '0'], ['width', '1'], ['height', '1'], ['color-interpolation-filters', 'sRGB']]) f.setAttribute(k, v);
    m = doc.createElementNS(NS, 'feConvolveMatrix');
    for (const [k, v] of [['id', id + '-m'], ['order', '3'], ['divisor', '1'], ['edgeMode', 'duplicate'], ['preserveAlpha', 'true']]) m.setAttribute(k, v);
    f.appendChild(m);
    svg.appendChild(f);
    (doc.body || doc.documentElement).appendChild(svg);
  }
  m.setAttribute('kernelMatrix', sharpKernel(a));
  return `url(#${id})`;
}

/**
 * Sharpen a video Sahrae plays itself. `onState(ok, why)` reports whether it is on.
 * Returns the undo.
 */
export function sharpenVideo(v: HTMLVideoElement, level: SharpLevel, onState?: (ok: boolean, why?: SharpWhy) => void): () => void {
  const was = v.style.filter;
  let watch = 0, on = false;
  const off = () => { if (on) { v.style.filter = was; on = false; } window.clearInterval(watch); };
  const apply = () => {
    if (on || !level) return;
    if (!sharpWanted(v.videoWidth, v.videoHeight)) { onState?.(false, 'hd'); return; }
    v.style.filter = filterUrl(v.ownerDocument, SHARP[level]);
    on = true;
    onState?.(true);
    if (!v.getVideoPlaybackQuality) return;
    let q0 = v.getVideoPlaybackQuality(), played = 0;
    watch = window.setInterval(() => {
      if (v.paused || document.hidden) return;
      played += 2;
      if (played < 10) return;
      const q = v.getVideoPlaybackQuality();
      const total = q.totalVideoFrames - q0.totalVideoFrames, lost = q.droppedVideoFrames - q0.droppedVideoFrames;
      q0 = q; played = 0;
      if (total > 60 && lost / total > SHARP_DROP_LIMIT) { off(); onState?.(false, 'slow'); }
    }, 2000);
  };
  if (!level) { onState?.(true); return off; }
  // The picture's size changes when the player changes quality: on at 720p and below, off above.
  const follow = () => {
    if (!v.videoHeight) return;
    const want = sharpWanted(v.videoWidth, v.videoHeight);
    if (want && !on) apply();
    else if (!want && on) { off(); onState?.(false, 'hd'); }
  };
  if (v.videoHeight > 0) apply(); else v.addEventListener('loadedmetadata', apply, { once: true });
  v.addEventListener('resize', follow);
  return () => { v.removeEventListener('loadedmetadata', apply); v.removeEventListener('resize', follow); off(); };
}
