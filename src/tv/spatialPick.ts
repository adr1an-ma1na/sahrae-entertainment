/**
 * Where an arrow press goes next. Pure geometry, so tvnav-check.mjs runs this very code.
 *
 * Overlap first, which is what makes a remote feel predictable: a control that is
 * genuinely in the same row (left, right) or column (up, down) beats one that is not,
 * and among those the nearest edge wins. Only when nothing overlaps, or something just
 * off the column is nearer than anything in it, does a distance score decide.
 *
 * Measuring a control makes the browser work, and a home page has hundreds: every press
 * used to measure all of them, 12 ms or more of each press on a TV's processor (owner,
 * 2026-12-04: "my users are complaining of the lag"). Controls now come in groups (a
 * shelf, the side menu, a grid), each with a box known from one measurement, and a group
 * that cannot change the answer is never opened. The answer is exactly the one the full
 * search gives (tested against it on thousands of random layouts).
 */
export type Dir = 'up' | 'down' | 'left' | 'right';
export interface Rect { left: number; top: number; right: number; bottom: number }
/** Controls that share a box. A side the box does not limit is infinite (a shelf runs on sideways). */
export interface Group<T> {
  items: readonly T[];
  box: () => Rect | null;
  /** The menu: at the side, only Left reaches it; along the top (`top`), only Up. */
  menu?: boolean;
  /** The menu runs along the top of the screen (the TV's TvTopNav). */
  top?: boolean;
}

interface Best<T> { aligned: T | null; alignedDist: number; alignedOverlap: number; loose: T | null; looseScore: number; looseReach: number }

/** How far `r` is in the pressed direction from `c`, edge to edge; null when it is not that way at all. */
function ahead(c: Rect, r: Rect, dir: Dir): number | null {
  const d = dir === 'right' ? r.left - c.right : dir === 'left' ? c.left - r.right : dir === 'down' ? r.top - c.bottom : c.top - r.bottom;
  return d < -2 ? null : Math.max(0, d);
}

function consider<T>(b: Best<T>, el: T, c: Rect, r: Rect, dir: Dir): void {
  const primary = ahead(c, r, dir);
  if (primary === null) return;
  const horizontal = dir === 'left' || dir === 'right';
  const overlap = horizontal ? Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top) : Math.min(c.right, r.right) - Math.max(c.left, r.left);
  if (overlap > 0) {
    // Nearest wins; at the same distance (a whole shelf shares one top edge) the one that overlaps most.
    if (primary < b.alignedDist - 1 || (primary <= b.alignedDist + 1 && overlap > b.alignedOverlap)) {
      b.alignedDist = primary; b.alignedOverlap = overlap; b.aligned = el;
    }
    return;
  }
  const cross = horizontal ? Math.abs((r.top + r.bottom) / 2 - (c.top + c.bottom) / 2) : Math.abs((r.left + r.right) / 2 - (c.left + c.right) / 2);
  const score = primary + cross * 2;
  if (score < b.looseScore) { b.looseScore = score; b.looseReach = primary + cross; b.loose = el; }
}

const fresh = <T>(): Best<T> => ({ aligned: null, alignedDist: Infinity, alignedOverlap: -1, loose: null, looseScore: Infinity, looseReach: Infinity });
// A control just off the column, nearer than anything in it, is the one meant.
const answer = <T>(b: Best<T>): T | null => (b.aligned && b.loose && b.looseReach < b.alignedDist ? b.loose : b.aligned || b.loose);

/** The full search: every control measured. What the grouped one must always agree with. */
export function pickInDirection<T>(current: T, dir: Dir, all: readonly T[], rect: (t: T) => Rect): T | null {
  const c = rect(current), b = fresh<T>();
  for (const el of all) if (el !== current) consider(b, el, c, rect(el), dir);
  return answer(b);
}

/** The least a group's controls can be ahead by, and off to the side by, and whether any could overlap. */
function bounds(c: Rect, g: Rect | null, dir: Dir): { p: number; cross: number; canAlign: boolean } | null {
  if (!g) return { p: 0, cross: 0, canAlign: true };
  const horizontal = dir === 'left' || dir === 'right';
  // The far edge of the group must lie that way for any of it to.
  const reach = dir === 'right' ? g.right - c.right : dir === 'left' ? c.left - g.left : dir === 'down' ? g.bottom - c.bottom : c.top - g.top;
  if (reach < -2) return null;
  const p = Math.max(0, dir === 'right' ? g.left - c.right : dir === 'left' ? c.left - g.right : dir === 'down' ? g.top - c.bottom : c.top - g.bottom);
  const [lo, hi, a, z] = horizontal ? [g.top, g.bottom, c.top, c.bottom] : [g.left, g.right, c.left, c.right];
  const mid = (a + z) / 2;
  return { p, cross: mid < lo ? lo - mid : mid > hi ? mid - hi : 0, canAlign: Math.min(z, hi) - Math.max(a, lo) > 0 };
}

/** The same answer, opening only the groups that could change it. */
export function pickGrouped<T>(current: T, dir: Dir, groups: readonly Group<T>[], rect: (t: T) => Rect): T | null {
  const c = rect(current), b = fresh<T>();
  const list: { g: Group<T>; p: number; cross: number; canAlign: boolean; own: boolean }[] = [];
  for (const g of groups) {
    const k = bounds(c, g.box(), dir);
    if (k) list.push({ g, ...k, own: g.items.includes(current) });
  }
  // Its own shelf first, then the nearest: the sooner a near answer, the more is skipped.
  list.sort((x, y) => Number(y.own) - Number(x.own) || x.p + x.cross - (y.p + y.cross));
  for (const { g, p, cross, canAlign, own } of list) {
    const noBetterAligned = !canAlign || p > b.alignedDist + 1;
    const tooFarLoose = p + cross >= b.alignedDist;
    // A loose one further off could still outscore the loose one in hand, and so hand the win to the aligned one.
    const couldUnseat = b.loose !== null && b.looseReach < b.alignedDist && p + cross * 2 < b.looseScore;
    if (!own && b.aligned && noBetterAligned && tooFarLoose && !couldUnseat) continue;
    for (const el of g.items) if (el !== current) consider(b, el, c, rect(el), dir);
  }
  return answer(b);
}

/**
 * Is `to` really beside `from`? In the same row, or near enough to it to look so. The end of
 * a row used to lead to whatever was nearest in some other row; now it is the end.
 */
export const BESIDE_PX = 140;
export function beside(from: Rect, to: Rect): boolean {
  if (Math.min(from.bottom, to.bottom) - Math.max(from.top, to.top) > 0) return true;
  return Math.abs((from.top + from.bottom) / 2 - (to.top + to.bottom) / 2) <= BESIDE_PX;
}

/**
 * Where a press goes on a page with a side menu, the way Netflix has it: up and down stay
 * among the titles (or in the menu); Left from the first of a row opens the menu on the
 * section you are in; Right from the menu goes back to where you were. Down from Home's Play
 * button used to land in the menu, because it was nearer than the first row (found
 * 2026-12-04 by walking every section with the remote).
 */
export function pickOnPage<T>(current: T, dir: Dir, groups: readonly Group<T>[], rect: (t: T) => Rect, ways: { back: () => T | null; section: () => T | null }): T | null {
  const inMenu = groups.some((g) => g.menu && g.items.includes(current));
  const menu = groups.filter((g) => g.menu), page = groups.filter((g) => !g.menu);
  if (!menu.length) return pickGrouped(current, dir, groups, rect);
  // A menu along the top (2026-12-10), the way Netflix has it on a TV: sideways along it,
  // Down back to where you were; on the page, Up from the top of it reaches the menu, on
  // the section you are in, and sideways never leaves the page for it.
  if (menu.some((g) => g.top)) {
    if (inMenu) {
      if (dir === 'left' || dir === 'right') return pickGrouped(current, dir, menu, rect);
      return dir === 'down' ? ways.back() || pickGrouped(current, dir, page, rect) : null;
    }
    const next = pickGrouped(current, dir, page, rect);
    if (next || dir !== 'up') return next;
    return ways.section() || pickGrouped(current, dir, menu, rect);
  }
  if (dir === 'up' || dir === 'down') return pickGrouped(current, dir, inMenu ? menu : page, rect);
  if (inMenu) {
    const within = pickGrouped(current, dir, menu, rect);
    if (within && beside(rect(current), rect(within))) return within;
    return dir === 'right' ? ways.back() || pickGrouped(current, dir, page, rect) : null;
  }
  const next = pickGrouped(current, dir, page, rect);
  if (next && beside(rect(current), rect(next))) return next;
  return dir === 'left' ? ways.section() || pickGrouped(current, dir, menu, rect) : null;
}

/** Is there anything at all that way? Stops at the first. */
export function anyInDirection<T>(current: T, dir: Dir, groups: readonly Group<T>[], rect: (t: T) => Rect): boolean {
  const c = rect(current);
  for (const g of groups) {
    if (!bounds(c, g.box(), dir)) continue;
    for (const el of g.items) if (el !== current && ahead(c, rect(el), dir) !== null) return true;
  }
  return false;
}

/**
 * How long the ring and the row take to get there, for a screen that has lately needed
 * `frameMs` to draw each frame. The slide is there to show where the remote went. A TV that
 * cannot draw it smoothly shows three frames of it, which looks broken, and every one of
 * them holds up the next press: it gets a shorter slide, then none. Going straight there
 * reads as quick; a stutter reads as slow.
 */
export function glideFor(frameMs: number, held: boolean, full = 170, heldMs = 80): number {
  if (frameMs > 42) return 0;
  if (frameMs > 27) return held ? 0 : Math.round(full * 0.55);
  return held ? heldMs : full;
}
/** The running average of a frame while gliding; one bad frame (a picture arriving) does not decide it. */
export const averageFrame = (avg: number, frame: number): number => avg + (Math.min(frame, 120) - avg) * 0.12;

/**
 * A held arrow: the TV sends a press every 50 ms whether or not the last one has been
 * drawn. Taking them all built a queue that kept running after the finger was off the
 * button, the "drag". One move at a time, at the pace the eye can follow, and a press
 * that has waited too long is dropped rather than played late.
 */
export const HELD_STEP_MS = 95;
export const STALE_PRESS_MS = 160;
export function takeHeldPress(now: number, pressedAt: number, lastMoveAt: number): boolean {
  if (now - pressedAt > STALE_PRESS_MS) return false;
  return now - lastMoveAt >= HELD_STEP_MS;
}
