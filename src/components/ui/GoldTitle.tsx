import { useEffect, useState, useSyncExternalStore, type CSSProperties } from 'react';
import decoFont from '@fontsource-variable/imbue/files/imbue-latin-opsz-normal.woff2?inline';
import { goldSvg, metalPalette, titleParts, type Palette } from '../../services/goldCore';

/**
 * A title in Sahrae's raised gold (services/goldCore): the wordmark, section
 * and chapter titles, the opening's name.
 *
 * Each title is drawn once into an image and kept, so scrolling, a TV's
 * remote and the opening only move a finished picture: the light on the metal
 * is never recalculated while anything moves. The lettering ships inside the
 * app (Imbue, open licence, with its weight and optical-size axes: fine hairlines
 * at title size, sturdier strokes on a button), so it looks the same offline and on a TV.
 */

export const DECO_FAMILY = 'SahraeTitle';

let fontReady: Promise<void> | null = null;
/** Registers the bundled lettering for the page (buttons, measuring) once. */
export function loadDeco(): Promise<void> {
  if (fontReady) return fontReady;
  fontReady = (async () => {
    try {
      const face = new FontFace(DECO_FAMILY, `url(${decoFont}) format('woff2')`, { weight: '100 900' });
      await face.load();
      document.fonts.add(face);
    } catch { /* the plain gold text stays */ }
  })();
  return fontReady;
}

const cv = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
function measure(text: string, size: number, ls = 0) {
  if (!cv) return { w: text.length * size * 0.6, cap: size * 0.7 };
  cv.font = `900 ${size}px "${DECO_FAMILY}"`;
  try { (cv as unknown as { letterSpacing: string }).letterSpacing = `${ls}px`; } catch { /* older engines: spacing added below */ }
  const m = cv.measureText(text);
  const spaced = (cv as unknown as { letterSpacing?: string }).letterSpacing === `${ls}px`;
  return { w: m.width + (spaced ? 0 : ls * text.length), cap: m.actualBoundingBoxAscent || size * 0.7 };
}

// The theme's metal, read from its colours; titles are redrawn when the theme changes.
let palette: Palette | null = null, light = false, version = 0;
const listeners = new Set<() => void>();
function readTheme(): void {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  const next = metalPalette({ hi: v('--logo-hi'), g1: v('--logo-1'), g2: v('--logo-2'), deep: v('--logo-deep') });
  const nextLight = document.documentElement.dataset.mode === 'light';
  if (JSON.stringify(next) !== JSON.stringify(palette) || nextLight !== light) {
    palette = next; light = nextLight; version++;
    applyMetalVars(next);
    listeners.forEach((f) => f());
  }
}
/** The same metal for the buttons and other gold parts drawn by CSS (--gm-*). */
function applyMetalVars(p: Palette): void {
  const s = document.documentElement.style;
  p.face.forEach((c, i) => s.setProperty(`--gm-${i}`, c));
  p.side.forEach((c, i) => s.setProperty(`--gm-side-${i}`, c));
  s.setProperty('--gm-rim', p.rim);
}
let watching = false;
function watchTheme(): void {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  readTheme();
  new MutationObserver(readTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-mode'] });
}
const subscribe = (f: () => void) => { watchTheme(); listeners.add(f); return () => { listeners.delete(f); }; };
const snapshot = () => version;

const cache = new Map<string, { src: string; ratio: number; glints: [number, number][] }>();
function draw(text: string, sub: string | undefined, plain: boolean) {
  const key = `${version}|${plain ? 1 : 0}|${sub || ''}|${text}`;
  let hit = cache.get(key);
  if (!hit) {
    const out = goldSvg(titleParts(text, 100, plain), { measure, fontData: decoFont, palette: palette || undefined, sub, light });
    const src = URL.createObjectURL(new Blob([out.svg], { type: 'image/svg+xml' }));
    hit = { src, ratio: out.w / out.h, glints: out.glints };
    cache.set(key, hit);
  }
  return hit;
}

/** Call once at start-up: the lettering and the theme's metal are ready before the first title. */
export function primeGold(): Promise<void> { watchTheme(); return loadDeco(); }

export default function GoldTitle({ text, sub, plain = false, sparkle = false, className = '', style, alt }: {
  text: string; sub?: string; plain?: boolean; sparkle?: boolean; className?: string; style?: CSSProperties; alt?: string;
}) {
  const v = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [ready, setReady] = useState(false);
  useEffect(() => { let live = true; loadDeco().then(() => { if (live) setReady(true); }); return () => { live = false; }; }, []);
  const label = alt ?? (sub ? `${text} ${sub}` : text);
  if (!ready) {
    // For the moment before the lettering is ready: the same words in plain gold.
    return <span className={`gold-title gold-title-wait text-gold ${className}`} style={style} aria-label={label}>{text}</span>;
  }
  const g = draw(text, sub, plain);
  void v;
  return (
    <span className={`gold-title ${className}`} style={{ ...style, aspectRatio: String(g.ratio) }}>
      <img src={g.src} alt={label} draggable={false} decoding="async" />
      {sparkle && g.glints.map(([x, y], i) => (
        <span key={i} aria-hidden className="gold-glint" style={{ left: `${(x * 100).toFixed(2)}%`, top: `${(y * 100).toFixed(2)}%`, animationDelay: `${(i * 1.7).toFixed(1)}s` }} />
      ))}
    </span>
  );
}
