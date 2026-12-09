import { useEffect, useState, useSyncExternalStore, type CSSProperties } from 'react';
import nameFont from '@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2?inline';
import titleFont from '@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2?inline';
import { NAME_FACE, TITLE_FACE, goldSvg, metalPalette, titleParts, type Face, type Palette } from '../../services/goldCore';

/**
 * A title in Sahrae's raised gold (services/goldCore): the wordmark, section
 * and chapter titles, the opening's name.
 *
 * Each title is drawn once into an image and kept, so scrolling, a TV's
 * remote and the opening only move a finished picture: the light on the metal
 * is never recalculated while anything moves. The lettering is the app's own
 * from before the gold (owner, 2026-12-09: "the older font we had"): Outfit for
 * the name, Fraunces for titles. Both ship inside the app (open licences), as
 * an image can't fetch a font, so they look the same offline and on a TV.
 */

const FONTS: [Face, string][] = [[NAME_FACE, nameFont], [TITLE_FACE, titleFont]];
/** The name's lettering for the wordmark ("SAHRAE", and the S alone in a TV's narrow rail). */
const isName = (text: string) => text === 'SAHRAE' || text === 'S';

let fontReady: Promise<void> | null = null;
/** Registers the bundled lettering for the page (buttons, measuring) once. */
export function loadDeco(): Promise<void> {
  if (fontReady) return fontReady;
  fontReady = (async () => {
    try {
      await Promise.all(FONTS.map(async ([f, data]) => {
        const face = new FontFace(f.family, `url(${data}) format('woff2')`, { weight: '100 900' });
        await face.load();
        document.fonts.add(face);
      }));
    } catch { /* the plain gold text stays */ }
  })();
  return fontReady;
}

const cv = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
// Widths are measured with exactly the settings the drawing uses (weight,
// tracking, softness, optical size): a canvas can't apply a font's variable
// settings, and measuring without them cut the end off "tonight".
let ruler: HTMLSpanElement | null = null;
function widthOf(f: Face, text: string, size: number, ls: number): number | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (!ruler) {
    ruler = document.createElement('span');
    ruler.setAttribute('aria-hidden', 'true');
    ruler.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;white-space:pre;line-height:1;font-kerning:normal;contain:layout style';
    document.body.appendChild(ruler);
  }
  ruler.style.fontFamily = `"${f.family}"`;
  ruler.style.fontWeight = String(f.weight);
  ruler.style.fontSize = `${size}px`;
  ruler.style.letterSpacing = `${ls}px`;
  ruler.style.fontVariationSettings = f.variation || 'normal';
  ruler.textContent = text;
  const w = ruler.getBoundingClientRect().width;
  return w > 0 ? w : null;
}
const measureIn = (f: Face) => (text: string, size: number, ls = 0) => {
  const exact = widthOf(f, text, size, ls);
  if (!cv) return { w: exact ?? text.length * size * 0.6, cap: size * 0.7 };
  cv.font = `${f.weight} ${size}px "${f.family}"`;
  try { (cv as unknown as { letterSpacing: string }).letterSpacing = `${ls}px`; } catch { /* older engines: spacing added below */ }
  const m = cv.measureText(text);
  const spaced = (cv as unknown as { letterSpacing?: string }).letterSpacing === `${ls}px`;
  return { w: exact ?? m.width + (spaced ? 0 : ls * text.length), cap: m.actualBoundingBoxAscent || size * 0.7 };
};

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
    const [face, data] = FONTS[isName(text) ? 0 : 1];
    const out = goldSvg(titleParts(text, 100, plain), { measure: measureIn(face), fontData: data, face, palette: palette || undefined, sub, light });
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
