/**
 * Sahrae's title gold (owner, 2026-12-09: "change the sahrae gold ... entirely
 * across the app ... the exact features like the texture ... the sizes,
 * articles", from a vintage film-title picture; then "go with the deco
 * capitals and build it"; asked for the grooves of the picture and "a uniform
 * gold that is light", with no dark line across the letters; then went back to
 * the lettering of that morning: "let go back to the older font we had").
 *
 * The look: the app's own lettering (Outfit for the name, Fraunces for titles,
 * both bundled), an oversized first letter, short words ("the", "for you") set
 * small and stacked, and raised gold: bronze depth beneath, a dark rim, a
 * chiselled face that catches the light on its edges, an engraved groove inside
 * each heavy stroke, one even light gold and a soft brushed grain.
 *
 * This module is pure so it can be tested without a screen (gold-check.mjs):
 * titleParts (the sizes), metalPalette (the metal in each theme's colours) and
 * goldSvg (the drawing). components/ui/GoldTitle draws each title once into an
 * image, so nothing here is redrawn while the page moves.
 */

/** Words set small and stacked between the large ones, as on a film title. */
export const SMALL_WORDS = new Set(['THE', 'FOR', 'YOU', 'OF', 'A', 'AN', 'TO', 'IN', 'ON', 'WITH', 'AND', 'YOUR', '&', 'AT', 'BY', 'FROM', 'MY', 'IS', 'NA', 'YA', 'WA', 'KWA']);
/** The first letter is this much larger than the rest; small words this much smaller. */
export const INITIAL = 1.34, SMALL = 0.34;

export interface Part { t?: string; stack?: string[]; size: number; gap?: number }

/**
 * The sizes for a title, at a base letter size of `base`.
 * "SAHRAE" → a large S, then AHRAE. "Top picks for you" → a large T, "OP PICKS",
 * then FOR / YOU stacked small. "The weekend" → THE small, then a large W.
 * `plain` sets every letter the same size (words inside a sentence).
 */
export function titleParts(text: string, base = 100, plain = false): Part[] {
  // In the case it is written: the name is capitals, titles are not (owner, 2026-12-09: "we dont need everything big caps").
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  if (plain) return [{ t: words.join(' '), size: base }];
  const isSmall = (w: string) => SMALL_WORDS.has(w.replace(/[.,:;!?]+$/, '').toUpperCase());
  // A title of nothing but small words is set large.
  const allSmall = words.every(isSmall);
  const parts: Part[] = [];
  let big: string[] = [], small: string[] = [], initialDone = false;
  const flushBig = () => {
    if (!big.length) return;
    let s = big.join(' ');
    if (!initialDone) {
      initialDone = true;
      // The large first letter is always a capital, as on a title card.
      const first = s[0].toUpperCase();
      s = s.slice(1);
      parts.push({ t: first, size: base * INITIAL, gap: s && s[0] !== ' ' ? base * 0.02 : base * 0.12 });
      if (s.trim()) parts.push({ t: s.trimStart(), size: base });
    } else parts.push({ t: s, size: base });
    big = [];
  };
  const flushSmall = () => {
    for (let i = 0; i < small.length; i += 2) parts.push({ stack: small.slice(i, i + 2), size: base * INITIAL * SMALL });
    small = [];
  };
  for (const w of words) {
    if (!allSmall && isSmall(w)) { flushBig(); small.push(w); }
    else { flushSmall(); big.push(w); }
  }
  flushBig(); flushSmall();
  return parts;
}

export interface Palette {
  /** The polished face, top to bottom (ten stops). */
  face: string[];
  /** The bronze depth beneath, light to dark. */
  side: [string, string, string];
  /** The scroll and small lettering. */
  hair: [string, string, string, string];
  rim: string;
}

/** One even, light gold (owner, 2026-12-09: "remove this dark line that cuts across the font ... a uniform gold that is light"); the light and the groove give it its shape. */
export const GOLD: Palette = {
  face: ['#fffbe6', '#fff2bd', '#ffe48e', '#ffda72', '#ffd66a', '#ffda72', '#ffe286', '#fff0b6', '#ffe08a', '#f0c45a'],
  side: ['#a8701c', '#6e430c', '#3a2205'],
  hair: ['#fff8de', '#ffe28a', '#f2c35a', '#ffe9a6'],
  rim: '#2a1603',
};

const hex = (c: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const toHex = (r: number[]) => '#' + r.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
/** a mixed toward b by k (0..1). */
export const mixHex = (a: string, b: string, k: number) => { const x = hex(a)!, y = hex(b)!; return toHex(x.map((v, i) => v + (y[i] - v) * k)); };

function hueSat(c: string): [number, number] {
  const [r, g, b] = hex(c)!.map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  if (!d) return [0, 0];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60; if (h < 0) h += 360;
  return [h, s];
}

/**
 * The metal in a theme's own colours (its --logo-hi, --logo-1, --logo-2,
 * --logo-deep). Every golden theme gets the gold of the picture exactly; other
 * themes get the same polish, depth and rim in their own colour.
 */
export function metalPalette(v: { hi?: string; g1?: string; g2?: string; deep?: string }): Palette {
  const ok = [v.hi, v.g1, v.g2, v.deep].every((c) => c && hex(c));
  if (!ok) return GOLD;
  const [h, s] = hueSat(v.g1!);
  if (h >= 25 && h <= 60 && s >= 0.35) return GOLD;
  const hi = v.hi!, g1 = v.g1!, g2 = v.g2!, deep = v.deep!;
  return {
    face: [mixHex(hi, '#ffffff', 0.4), mixHex(g1, hi, 0.6), mixHex(g1, hi, 0.35), mixHex(g1, hi, 0.2), g1, mixHex(g1, hi, 0.2), mixHex(g1, hi, 0.35), mixHex(g1, hi, 0.6), mixHex(g1, hi, 0.3), mixHex(g1, g2, 0.4)],
    side: [mixHex(g2, deep, 0.3), deep, mixHex(deep, '#000000', 0.5)],
    hair: [mixHex(hi, '#ffffff', 0.3), g1, mixHex(g2, deep, 0.3), mixHex(g1, hi, 0.4)],
    rim: mixHex(deep, '#000000', 0.65),
  };
}

/** Where the groove sits inside a stroke and how wide it is, in drawing units (k). */
export const GROOVE = { inset: 4.5, width: 1.1 };

/** A lettering: its family name, weight, tracking (in em) and any variable-font settings. */
export interface Face { family: string; weight: number; tracking: number; variation?: string }
/** The name, as it was set that morning: Outfit at its heaviest, tightly tracked (.brand-mark). */
export const NAME_FACE: Face = { family: 'SahraeName', weight: 800, tracking: -0.05 };
/** Titles, as they were set that morning: Fraunces at 620, a little soft (.lux-h), at its text-size optical cut. */
export const TITLE_FACE: Face = { family: 'SahraeTitle', weight: 620, tracking: -0.016, variation: "'SOFT' 40, 'WONK' 0, 'opsz' 36" };

export type Measure = (text: string, size: number, letterSpacing?: number) => { w: number; cap: number };

export const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const n = (x: number) => (Math.round(x * 100) / 100).toString();

export interface GoldOut {
  svg: string;
  /** Size in the drawing's own units (the aspect ratio is what matters). */
  w: number; h: number;
  /** Where sparkles may sit, as fractions of the width and height. */
  glints: [number, number][];
}

/**
 * The raised gold title as one SVG document, the lettering embedded
 * (`fontData`, a data: URL), so it can be shown as an image and drawn once.
 * Nothing in it moves: a moving part would make the graphics chip redraw the
 * light on every frame. Sparkles are separate page layers (GoldTitle).
 */
export function goldSvg(parts: Part[], o: { measure: Measure; fontData: string; face?: Face; palette?: Palette; sub?: string; light?: boolean }): GoldOut {
  const P = o.palette || GOLD, FC = o.face || TITLE_FACE;
  const F = FC.family;
  // Every measurement includes the face's tracking, as the drawing does.
  const M: Measure = (s, size, ls) => o.measure(s, size, ls ?? FC.tracking * size);
  let capMax = 1;
  for (const p of parts) if (p.t) capMax = Math.max(capMax, M(p.t, p.size).cap);
  const k = capMax / 110;
  const els: { s: string; x: number; y: number; size: number; cap: number }[] = [];
  let x = 0;
  for (const p of parts) {
    if (p.t) {
      const m = M(p.t, p.size);
      els.push({ s: p.t, x, y: 0, size: p.size, cap: m.cap });
      x += m.w + (p.gap ?? 4 * k);
    } else if (p.stack) {
      const ms = p.stack.map((s) => M(s, p.size)), wm = Math.max(...ms.map((m) => m.w)), cap = ms[0].cap;
      p.stack.forEach((s, i) => els.push({ s, x: x + 6 * k + (wm - ms[i].w) / 2, y: -capMax + cap + i * cap * 1.5, size: p.size, cap }));
      x += wm + 14 * k;
    }
  }
  const W = Math.max(1, x - 4 * k);
  let H = capMax, sub = '';
  if (o.sub) {
    const ss = capMax * 0.16, ls = ss * 0.42, sw = M(o.sub, ss, ls).w, sy = capMax * 0.5;
    const half = sw / 2 + ss * 1.2, reach = Math.max(half + ss, Math.min(W / 2 - 4 * k, half + capMax * 1.15));
    const curl = (d: number) => `M ${n(d * half)} ${n(sy - ss * 0.36)} L ${n(d * (reach - capMax * 0.16))} ${n(sy - ss * 0.36)} C ${n(d * (reach - capMax * 0.04))} ${n(sy - ss * 0.36)} ${n(d * reach)} ${n(sy - ss * 0.9)} ${n(d * (reach - capMax * 0.07))} ${n(sy - ss * 1.25)} C ${n(d * (reach - capMax * 0.13))} ${n(sy - ss * 1.55)} ${n(d * (reach - capMax * 0.2))} ${n(sy - ss * 1.05)} ${n(d * (reach - capMax * 0.12))} ${n(sy - ss * 0.86)}`;
    const swell = (d: number) => `M ${n(d * half)} ${n(sy - ss * 0.36)} Q ${n(d * (half + (reach - half) * 0.45))} ${n(sy - ss * 0.05)} ${n(d * (reach - capMax * 0.16))} ${n(sy - ss * 0.36)}`;
    sub = `<g transform="translate(${n(W / 2)} 0)" filter="url(#s)">${[-1, 1].map((d) => `<path d="${curl(d)}" fill="none" stroke="url(#h)" stroke-width="${n(2.2 * k)}" stroke-linecap="round"/><path d="${swell(d)}" fill="none" stroke="url(#h)" stroke-width="${n(1.3 * k)}" stroke-linecap="round"/>`).join('')}<text x="0" y="${n(sy)}" text-anchor="middle" font-family="${F}" font-weight="${FC.weight}"${FC.variation ? ` style="font-variation-settings:${FC.variation}"` : ''} font-size="${n(ss)}" letter-spacing="${n(ls)}" fill="url(#h)">${esc(o.sub)}</text></g>`;
    H = capMax + sy + ss * 0.4;
  }
  const pad = 14 * k, dx = 0.022, dy = 0.04, steps = 7;
  const t = (e: (typeof els)[number], a: string) => `<text x="${n(e.x)}" y="${n(e.y)}" font-family="${F}" font-weight="${FC.weight}" font-size="${n(e.size)}" letter-spacing="${n(FC.tracking * e.size)}"${FC.variation ? ` style="font-variation-settings:${FC.variation}"` : ''} ${a}>${esc(e.s)}</text>`;
  const stops = (c: string[]) => c.map((s, i) => `<stop offset="${n(i / (c.length - 1))}" stop-color="${s}"/>`).join('');
  const faceStops = [0, 0.12, 0.3, 0.44, 0.5, 0.56, 0.7, 0.84, 0.94, 1].map((off, i) => `<stop offset="${off}" stop-color="${P.face[i]}"/>`).join('');
  const grads = els.map((e, i) => `<linearGradient id="g${i}" gradientUnits="userSpaceOnUse" x1="0" y1="${n(e.y - e.cap)}" x2="0" y2="${n(e.y)}">${faceStops}</linearGradient>`).join('');
  let depth = '';
  for (const e of els) for (let j = steps; j >= 1; j--) { const f = j / steps; depth += `<g transform="translate(${n(e.size * dx * f)} ${n(e.size * dy * f)})">${t(e, `fill="url(#d)" stroke="url(#d)" stroke-width="${n(0.6 * k)}"`)}</g>`; }
  const vx = -pad, vy = -capMax - pad, vw = W + pad * 2.4, vh = H + pad * 2.4;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(vx)} ${n(vy)} ${n(vw)} ${n(vh)}" width="${n(vw)}" height="${n(vh)}"><defs><style>@font-face{font-family:'${F}';font-weight:100 900;src:url(${o.fontData}) format('woff2')}</style>${grads}`
    + `<linearGradient id="d" x1="0" y1="0" x2="0" y2="1">${stops(P.side)}</linearGradient>`
    + `<linearGradient id="h" x1="0" y1="0" x2="0" y2="1">${stops(P.hair)}</linearGradient>`
    + `<filter id="c" x="-10%" y="-20%" width="120%" height="140%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="${n(2 * k)}" result="b"/>`
    + `<feSpecularLighting in="b" surfaceScale="5" specularConstant="1.6" specularExponent="24" lighting-color="#fffdf2" result="s"><feDistantLight azimuth="235" elevation="40"/></feSpecularLighting><feComposite in="s" in2="SourceAlpha" operator="in" result="si"/>`
    + `<feDiffuseLighting in="b" surfaceScale="5" diffuseConstant="1.22" lighting-color="#fff" result="df"><feDistantLight azimuth="235" elevation="72"/></feDiffuseLighting>`
    + `<feComposite in="SourceGraphic" in2="df" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" result="lit"/><feComposite in="lit" in2="si" operator="arithmetic" k1="0" k2="1" k3=".95" k4="0" result="shine"/>`
    + `<feTurbulence type="fractalNoise" baseFrequency="${(0.5 / k).toFixed(3)} ${(0.02 / k).toFixed(4)}" numOctaves="2" seed="5" result="n"/><feColorMatrix in="n" values="0 0 0 0 1  0 0 0 0 .93  0 0 0 0 .75  0 0 0 .7 -.42" result="nn"/><feComposite in="nn" in2="SourceAlpha" operator="in" result="brush"/>`
    + `<feMerge result="m"><feMergeNode in="shine"/><feMergeNode in="brush"/></feMerge><feComposite in="m" in2="SourceAlpha" operator="in" result="face"/>`
    + `<feOffset in="SourceAlpha" dx="${n(1.3 * k)}" dy="${n(1.8 * k)}" result="sh"/><feComposite in="SourceAlpha" in2="sh" operator="out" result="edge"/><feFlood flood-color="#fffbe8" flood-opacity=".95"/><feComposite in2="edge" operator="in" result="cut"/>`
    // The engraved groove: a line set in from the edge of each heavy stroke, dark with a bright lip (thin strokes are too narrow to carry one, as on the picture).
    + `<feMorphology in="SourceAlpha" operator="erode" radius="${n(GROOVE.inset * k)}" result="i1"/><feMorphology in="SourceAlpha" operator="erode" radius="${n((GROOVE.inset + GROOVE.width) * k)}" result="i2"/><feComposite in="i1" in2="i2" operator="out" result="ring"/>`
    + `<feFlood flood-color="${P.side[0]}" flood-opacity=".8"/><feComposite in2="ring" operator="in" result="gd"/><feOffset in="ring" dx="${n(0.7 * k)}" dy="${n(0.9 * k)}" result="ro"/><feComposite in="ro" in2="i1" operator="in" result="ro2"/><feFlood flood-color="#fffbe8" flood-opacity=".95"/><feComposite in2="ro2" operator="in" result="gl"/>`
    + `<feMerge><feMergeNode in="face"/><feMergeNode in="cut"/><feMergeNode in="gl"/><feMergeNode in="gd"/></feMerge></filter>`
    + `<filter id="s" x="-5%" y="-40%" width="110%" height="180%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation="${n(0.5 * k)}" result="b"/><feSpecularLighting in="b" surfaceScale="2" specularConstant="1" specularExponent="22" lighting-color="#fff7de" result="s"><feDistantLight azimuth="230" elevation="40"/></feSpecularLighting><feComposite in="s" in2="SourceAlpha" operator="in" result="si"/><feComposite in="SourceGraphic" in2="si" operator="arithmetic" k2="1" k3=".7" result="f"/><feMorphology in="SourceAlpha" operator="dilate" radius="${n(0.6 * k)}" result="fat"/><feFlood flood-color="${P.rim}"/><feComposite in2="fat" operator="in" result="rim"/><feOffset in="SourceAlpha" dx="${n(0.8 * k)}" dy="${n(1.4 * k)}" result="o"/><feFlood flood-color="${P.side[1]}"/><feComposite in2="o" operator="in" result="drop"/><feMerge><feMergeNode in="drop"/><feMergeNode in="rim"/><feMergeNode in="f"/></feMerge></filter>`
    + `<filter id="b" x="-20%" y="-30%" width="140%" height="170%"><feGaussianBlur stdDeviation="${n(7 * k)}"/></filter></defs>`
    + `<g filter="url(#b)" opacity="${o.light ? 0.3 : 0.6}" transform="translate(${n(6 * k)} ${n(12 * k)})">${els.map((e) => t(e, 'fill="#000"')).join('')}</g>`
    + depth
    + els.map((e) => t(e, `fill="none" stroke="${P.rim}" stroke-width="${n(2.4 * k)}" stroke-linejoin="round"`)).join('')
    + `<g filter="url(#c)">${els.map((e, i) => t(e, `fill="url(#g${i})"`)).join('')}</g>`
    + sub + '</svg>';
  // Sparkles: on the first letter's crown and on the last large letter.
  const first = els[0], lastBig = [...els].reverse().find((e) => e.y === 0) || first;
  const fx = (px: number) => (px - vx) / vw, fy = (py: number) => (py - vy) / vh;
  const glints: [number, number][] = first ? [[fx(first.x + first.size * 0.12), fy(-first.cap * 0.86)], [fx(lastBig.x + lastBig.size * 0.25), fy(-lastBig.cap * 0.92)]] : [];
  return { svg, w: vw, h: vh, glints };
}
