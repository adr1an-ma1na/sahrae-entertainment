/**
 * Spatial (D-pad) navigation for TV remotes, Chromebook/laptop keyboards and
 * anything else that drives the UI with arrow keys instead of a pointer.
 *
 * Android TV delivers remote presses to the WebView as ArrowUp/Down/Left/Right
 * + Enter key events. Browsers don't move focus spatially on their own, so this
 * module:
 *   - finds every visible focusable element (buttons, links, inputs and any
 *     element tagged [data-tv-focusable], e.g. poster cards),
 *   - on an arrow press, moves focus to the nearest element in that direction
 *     using a geometric score,
 *   - on Enter, activates the focused element,
 *   - draws a clear highlight ring on whatever is focused,
 *   - the FIRST time an arrow key is seen, switches the app into "TV mode"
 *     (<html class="tv-mode">) so the CSS can keep the top navigation bar always
 *     visible/reachable and give focus room to breathe.
 *
 * It's a no-op for touch/mouse users (they never send arrow keys), so phones
 * and desktop pointer use are unaffected.
 */

import { haptics } from '../services/haptics';
import { noteRemote, whenRemoteRests } from './restful';
import { anyInDirection, averageFrame, glideFor, pickGrouped, pickOnPage, takeHeldPress, type Dir, type Group, type Rect } from './spatialPick';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[data-tv-focusable]',
].join(',');

const FOCUS_CLASS = 'tv-focused';
/** OK held on a [data-tv-hold] card. */
let holdTimer = 0;
let holdFired = false;

let tvMode = false;
/** Elements we've already auto-focused once (so dialogs don't trap focus). */
const autoFocused = new WeakSet<HTMLElement>();

function enableTvMode() {
  if (tvMode) return;
  tvMode = true;
  document.documentElement.classList.add('tv-mode');
  noteRemote(); // From here on, work that can wait takes turns (restful.ts).
}

/**
 * Is this almost certainly a television?
 *
 * TV mode used to switch on only after the first arrow press, which meant a TV
 * user landed on a layout built for touch — small targets, no focus ring, and
 * nothing selected — and had to guess. When the signals are unambiguous we turn
 * it on immediately so the first thing on screen is already remote-ready.
 *
 * Deliberately conservative: a laptop must never be mistaken for a TV, so this
 * requires an explicit TV signal, not merely a big screen.
 *   • Android TV / Google TV / Chromecast / Fire TV / webOS / Tizen in the UA
 *   • or a coarse, hover-less pointer on a large display, which is what a
 *     remote-driven browser reports and a laptop never does.
 */
function looksLikeTv(): boolean {
  // The dedicated TV APK (built with VITE_TARGET=tv) is always on a television.
  // The app presents a phone browser identity to stream providers, so the
  // user-agent test below cannot see the TV there.
  try { if ((import.meta.env?.VITE_TARGET as string) === 'tv') return true; } catch { /* not a Vite build */ }
  try {
    const ua = navigator.userAgent;
    if (/\b(Android TV|GoogleTV|Google TV|CrKey|AFT[A-Z0-9]+|BRAVIA|SMART-TV|SmartTV|Tizen|Web0S|WebOS|HbbTV|NetCast|Viera)\b/i.test(ua)) {
      return true;
    }
    const remoteLike =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: none) and (pointer: coarse)').matches &&
      (navigator.maxTouchPoints || 0) === 0; // coarse but NOT a touchscreen → remote
    return remoteLike && Math.min(window.screen.width, window.screen.height) >= 720;
  } catch {
    return false;
  }
}

// Fast visibility test. `checkVisibility()` (Chromium / Android WebView) covers
// display:none, visibility:hidden and content-visibility cheaply in native code;
// the rect check covers size. NO per-element getComputedStyle ancestor walk —
// that was the source of the remote lag with hundreds of focusables on screen.
function isElementVisible(el: HTMLElement): boolean {
  const cv = (el as unknown as { checkVisibility?: () => boolean }).checkVisibility;
  if (typeof cv === 'function' && !cv.call(el)) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

/** Within an open modal/dialog, only its own focusables should be reachable. */
function topLayerRoot(): HTMLElement | null {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"], [data-tv-layer]'),
  ).filter(isElementVisible);
  return dialogs.length ? dialogs[dialogs.length - 1] : null;
}

// The set of focusables only changes when the DOM does, so we cache it and
// rebuild only on mutation / scope change / resize. Each keypress then just
// reads geometry (cheap), instead of re-querying + re-filtering the whole tree.
let cacheDirty = true;
let cachedScope: ParentNode | null = null;
let cachedSection: Element | null = null;
let cachedFocusables: HTMLElement[] = [];
/** The controls by shelf, side menu and grid, so a press opens only the ones that matter (spatialPick.ts). */
let cachedGroups: Group<HTMLElement>[] = [];
let cachedSet = new Set<HTMLElement>();
/** What each control scrolls in, found once: the search reads the style of every parent. */
let scrollers = new WeakMap<HTMLElement, HTMLElement | null>();
let rails = new WeakMap<HTMLElement, HTMLElement | null>();
/** Pictures that could lie over a control (a film, a match); most pages have none on show. */
let covers: HTMLElement[] = [];
let refreshing = () => {};
function invalidateFocusCache() {
  cacheDirty = true;
  // Found again while the remote rests, so the next press does not wait for it.
  refreshing();
  if (tvMode) refreshing = whenRemoteRests(() => { refreshing = () => {}; window.setTimeout(() => { if (cacheDirty && !document.hidden) getFocusables(); }, 60); });
}

const RAIL = '.overflow-x-auto';
const rectOf = (el: HTMLElement): Rect => el.getBoundingClientRect();

function groupUp(list: HTMLElement[]): Group<HTMLElement>[] {
  const by = new Map<Element | null, HTMLElement[]>();
  for (const el of list) {
    const key = el.closest('.tv-full') || el.closest('.tv-top') || el.closest(RAIL) || el.closest('.grid');
    const g = by.get(key); if (g) g.push(el); else by.set(key, [el]);
  }
  return [...by].map(([box, items]) => ({
    items,
    menu: !!box?.closest('.tv-full, .tv-top'),
    top: !!box?.matches('.tv-top'),
    box: () => {
      if (!box) return null;
      const r = box.getBoundingClientRect();
      // A shelf runs on sideways and the side menu up and down, past what is on show.
      if (box.matches(RAIL)) return { left: -Infinity, right: Infinity, top: r.top, bottom: r.bottom };
      if (box.matches('.tv-full')) return { left: r.left, right: r.right, top: -Infinity, bottom: Infinity };
      if (box.matches('.tv-top')) return { left: -Infinity, right: Infinity, top: r.top, bottom: r.bottom };
      return r;
    },
  }));
}

function getFocusables(): HTMLElement[] {
  const scope: ParentNode = topLayerRoot() ?? document;
  // Going back to a kept section adds and removes nothing: only which one is shown changes.
  const section = document.querySelector('.tab-in');
  if (cacheDirty || scope !== cachedScope || section !== cachedSection) {
    cachedScope = scope;
    cachedSection = section;
    const all = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
    // A shelf is on the page or it is not: asked once for the shelf, not for each of its
    // twenty posters. Measuring one in a row that is not drawn makes the browser lay it out.
    const shelf = new Map<Element, boolean>();
    cachedFocusables = all.filter((el) => {
      // A section kept for later (App.tsx) is on the page but not on the screen.
      if (el.closest('.tab-kept')) return false;
      // A greyed-out button cannot take the focus: the ring went to it and the choice stayed behind.
      if (el.matches(':disabled')) return false;
      // Skip focusables nested inside a card — the card itself is the focus unit.
      const card = el.closest('[data-tv-focusable]');
      if (card && card !== el) return false;
      const rail = el.matches('[data-tv-focusable]') ? el.closest<HTMLElement>(RAIL) : null;
      if (rail) {
        let on = shelf.get(rail);
        if (on === undefined) { on = isElementVisible(rail); shelf.set(rail, on); }
        return on;
      }
      return isElementVisible(el);
    });
    cachedSet = new Set(cachedFocusables);
    cachedGroups = groupUp(cachedFocusables);
    scrollers = new WeakMap(); rails = new WeakMap();
    covers = Array.from(document.querySelectorAll<HTMLElement>('iframe, video'));
    cacheDirty = false;
  }
  return cachedFocusables;
}

/** Close the top-most open layer (modal/sheet/player) via its close control. */
/** The remote pointer (TvPointer.tsx) has the keys while it is out. */
const pointerOut = () => document.documentElement.classList.contains('tv-pointer');

/** Something on screen that Back should put away before the layer itself closes. */
let backHandler: (() => boolean) | null = null;
export function setTvBackHandler(fn: (() => boolean) | null) { backHandler = fn; }

/**
 * The TV's resting screen while music plays (AmbientMusic.tsx) sees every press first:
 * it notes the press, and while it is up, a press only puts it away (returns true).
 * Called with no event for the Android Back button.
 */
let ambient: ((e?: KeyboardEvent) => boolean) | null = null;
export function setTvAmbient(fn: ((e?: KeyboardEvent) => boolean) | null) { ambient = fn; }
/**
 * A screen whose first press only wakes it (a player whose buttons are hidden) says so
 * here: it is asked before the remote moves anything (QA, 2026-12-10: its own listener came
 * after this one, so the press had already moved focus behind hidden buttons). True: used.
 */
let keyGate: ((e: KeyboardEvent) => boolean) | null = null;
export function setTvKeyGate(fn: ((e: KeyboardEvent) => boolean) | null) { keyGate = fn; }

/**
 * Back, for what lies over the picture: the pointer, then whatever registered
 * a back handler (the TV controls, the server strip). The Android shell asks
 * the player to leave full screen before anything else, so the player asks
 * this first; otherwise Back took a TV out of full screen with the controls
 * still up (2026-11-13).
 */
export function tvBackFirst(): boolean {
  if (pointerOut()) { window.dispatchEvent(new Event('sahrae:pointer-exit')); return true; }
  return !!(backHandler && backHandler());
}

function closeTopLayer(e?: KeyboardEvent): boolean {
  if (!e && ambient && ambient()) return true;
  if (pointerOut()) { window.dispatchEvent(new Event('sahrae:pointer-exit')); return true; }
  if (backHandler && backHandler()) return true;
  const layers = Array.from(document.querySelectorAll<HTMLElement>('[data-tv-layer]')).filter(isElementVisible);
  const top = layers[layers.length - 1];
  if (!top) return backToMenu();
  const closer =
    top.querySelector<HTMLElement>('[data-tv-close]') ||
    top.querySelector<HTMLElement>('button[aria-label*="lose" i], button[aria-label*="inimize" i], button[aria-label*="ack" i]');
  if (closer) { closer.click(); return true; }
  return false;
}

/** Inside a window drawn over the page (position: fixed), which the page's scrolling cannot move. */
function inFixedLayer(el: HTMLElement): boolean {
  const layer = el.closest<HTMLElement>('[data-tv-layer], [role="dialog"]');
  return !!layer && getComputedStyle(layer).position === 'fixed';
}

function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  // A slider, switch or button-like input is not typed into. Treating the
  // music player's progress bar as a text box handed it every arrow key, so a
  // remote that reached it could never leave it (owner, TV, 2026-11-01).
  if (tag === 'input') return !NOT_TYPED.has((el as HTMLInputElement).type);
  return tag === 'textarea' || (el as HTMLElement).isContentEditable === true;
}
/**
 * A remote that walks onto a search box must be able to walk off it. The box kept every
 * arrow, so in Music the remote reached "Search any artist" and could never leave (found
 * 2026-12-04). On a TV, up and down leave a one-line box; left and right leave it from the
 * end of what is typed, and move the caret inside it otherwise.
 */
export function leavesField(el: Element | null, dir: Dir): boolean {
  if (!el || el.tagName.toLowerCase() !== 'input') return false;
  if (dir === 'up' || dir === 'down') return true;
  const i = el as HTMLInputElement;
  let at: number | null = null, to: number | null = null;
  try { at = i.selectionStart; to = i.selectionEnd; } catch { /* a type with no caret (email, number) */ }
  if (at === null || to === null) return !i.value;
  return dir === 'left' ? at === 0 && to === 0 : at === i.value.length && to === i.value.length;
}
const NOT_TYPED = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image']);

// ── The focus highlight ───────────────────────────────────────────────────────
// One ring that glides from control to control, with the row sliding under it
// in the same frames, the way Netflix and Apple TV move. It used to be a large
// glow painted on the focused element: the TV repainted two big blurred shadows
// on every press, and focus jumped from one button to the next with the page
// snapping after it (owner, TV, 2026-11-08). The ring is a single small layer
// moved by transform, so a press costs next to nothing to draw.
/** What a frame has lately taken while something slides (spatialPick.glideFor): starts as a screen that keeps up. */
let frameMs = 17;
/** Moves since the last slide was tried on a screen too slow for one: tried again now and then, it may have been busy. */
let jumps = 0;

interface Box { x: number; y: number; w: number; h: number }
let ring: HTMLDivElement | null = null;
let ringBox: Box | null = null;
let ringSize = { w: -1, h: -1 };
let ringShown = false;
let ringOn: HTMLElement | null = null;
let glideFrame = 0;
let gliding = false;
let settleTimer = 0;

function ringElement(): HTMLDivElement {
  if (!ring) {
    ring = document.createElement('div');
    ring.className = 'tv-ring';
    ring.setAttribute('aria-hidden', 'true');
  }
  // Inside the browser's full screen only that element is drawn.
  const host = document.fullscreenElement || document.body;
  if (ring.parentElement !== host) host.appendChild(ring);
  return ring;
}

function paintRing(b: Box) {
  const r = ringElement();
  r.style.transform = `translate3d(${b.x}px,${b.y}px,0)`;
  // Along a shelf the size does not change: writing it anyway had the page laid out and the ring redrawn each frame.
  if (ringSize.w !== b.w || ringSize.h !== b.h) {
    r.style.width = `${b.w}px`;
    r.style.height = `${b.h}px`;
    ringSize = { w: b.w, h: b.h };
  }
  if (!ringShown) { r.style.opacity = '1'; ringShown = true; }
  ringBox = b;
}

function hideRing() {
  cancelAnimationFrame(glideFrame);
  gliding = false;
  window.clearTimeout(settleTimer);
  if (ring && ringShown) { ring.style.opacity = '0'; ringShown = false; }
  ringBox = null;
  ringOn = null;
}

/**
 * Whether the ring belongs on this control. Never around a picture, and never
 * on a control the viewer cannot see: a gold box hung over films and matches,
 * around the picture itself, around buttons that had faded out, and around the
 * Play button a player had opened on top of (owner, TV, 2026-11-08).
 */
function ringBelongsOn(el: HTMLElement, r: DOMRect): boolean {
  if (cacheDirty) covers = Array.from(document.querySelectorAll<HTMLElement>('iframe, video'));
  if (el.closest('[data-tv-noring]') || el.matches('iframe, video') || covers.some((v) => el.contains(v))) return false;
  // The top menu draws its own (a white pill, TvTopNav): a gold box around words on the picture looked boxed in.
  if (el.closest('.tv-top')) return false;
  if (r.width * r.height >= window.innerWidth * window.innerHeight * 0.6) return false;
  const st = getComputedStyle(el);
  if (st.pointerEvents === 'none' || st.visibility === 'hidden') return false;
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  if (cx < 0 || cy < 0 || cx >= window.innerWidth || cy >= window.innerHeight) return true; // Off screen until the scroll lands.
  // Asking the browser what is on top at a point costs a TV several milliseconds, and it
  // was asked on every press, after every move and three times a second. Only a picture
  // can hide a control this way, so it is asked only where one lies over this control.
  const under = covers.some((v) => {
    if (!v.isConnected || el.contains(v)) return false;
    const b = v.getBoundingClientRect();
    return b.width > 40 && b.height > 40 && cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom;
  });
  if (!under) return true;
  const top = document.elementFromPoint(cx, cy);
  return !(top && top.matches('iframe, video') && !el.contains(top));
}

/** Put the ring back on its control after something else moved it (content loading, a list growing). */
function syncRing() {
  if (gliding || !ringOn) return;
  if (!ringOn.isConnected) { hideRing(); return; }
  const r = ringOn.getBoundingClientRect();
  if (r.width <= 1 || r.height <= 1) { hideRing(); return; }
  if (!ringBelongsOn(ringOn, r)) {
    // Kept in mind: a bar that fades back in gets its ring back.
    if (ring && ringShown) { ring.style.opacity = '0'; ringShown = false; }
    ringBox = null;
    return;
  }
  const b = ringBox;
  if (!b || Math.abs(b.x - r.left) > 0.5 || Math.abs(b.y - r.top) > 0.5 || Math.abs(b.w - r.width) > 0.5 || Math.abs(b.h - r.height) > 0.5) {
    paintRing({ x: r.left, y: r.top, w: r.width, h: r.height });
  }
}

/**
 * syncRing at the next frame, once however often it is asked for. It measures the
 * page, and called from every change to the page (a player or a row arriving is
 * hundreds of changes) it made the browser lay the page out again and again
 * mid-change, a pause on a TV opening and closing a film (owner, 2026-11-21).
 */
let ringSyncQueued = false;
function queueRingSync() {
  if (ringSyncQueued) return;
  ringSyncQueued = true;
  requestAnimationFrame(() => { ringSyncQueued = false; syncRing(); });
}

/** The last control used in each section (by its own box on the page, which stays while the
 *  section is kept), for Right from the side menu. */
const lastIn = new WeakMap<Element, HTMLElement>();
/**
 * Back with nothing open, on a TV with the menu along the top: from the page it goes up
 * to the menu (on the section you are in); from the menu, to Home; from Home's menu
 * item it is the app's own Back (Android leaves the app).
 */
function backToMenu(): boolean {
  const bar = document.querySelector<HTMLElement>('.tv-top');
  if (!bar || !tvMode || !isElementVisible(bar)) return false;
  const now = document.activeElement;
  if (!(now instanceof HTMLElement && bar.contains(now))) {
    getFocusables();
    const at = menuWays.section() || bar.querySelector<HTMLElement>('[data-nav="home"]');
    if (at) { focusElement(at); return true; }
    return false;
  }
  const home = bar.querySelector<HTMLElement>('[data-nav="home"]');
  if (home && home.getAttribute('aria-current') !== 'page') { home.click(); focusElement(home); return true; }
  return false;
}
const onScreen = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth; };
const menuWays = {
  back: () => {
    const section = document.querySelector('.tab-in');
    const last = section && lastIn.get(section);
    if (last?.isConnected && cachedSet.has(last) && onScreen(last)) return last;
    // A section just opened: what it wants first (the showcase's Play).
    return cachedFocusables.find((el) => el.hasAttribute('data-tv-initial') && onScreen(el)) || null;
  },
  section: () => cachedFocusables.find((el) => el.matches('.tv-full .nav-on, .tv-full [aria-current="page"], .tv-top [aria-current="page"]')) || null,
};

/** The one control marked as focused (kept, so no press searches the page for it). */
let marked: HTMLElement | null = null;
function clearHighlight() {
  marked?.classList.remove(FOCUS_CLASS);
  marked = null;
  hideRing();
}

function highlight(el: HTMLElement) {
  if (marked === el && el.classList.contains(FOCUS_CLASS)) return;
  marked?.classList.remove(FOCUS_CLASS);
  el.classList.add(FOCUS_CLASS);
  marked = el;
}

/** The nearest ancestor that scrolls vertically (a dialog's body), or null for the page itself. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  const known = scrollers.get(el);
  if (known !== undefined && (!known || known.isConnected)) return known;
  const found = findScrollParent(el);
  scrollers.set(el, found);
  return found;
}
function findScrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 2) return p;
  }
  return null;
}

/** The nearest ancestor that scrolls sideways (a rail), or null. */
function railParent(el: HTMLElement): HTMLElement | null {
  const known = rails.get(el);
  if (known !== undefined && (!known || known.isConnected)) return known;
  const found = findRailParent(el);
  rails.set(el, found);
  return found;
}
function findRailParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.scrollWidth <= p.clientWidth + 2) continue;
    const ox = getComputedStyle(p).overflowX;
    if (ox === 'auto' || ox === 'scroll') return p;
  }
  return null;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Where the top of a previewed poster rests, as a share of the screen's height (the panel takes the top half). */
const PREVIEW_ROW_AT = 0.58;
/** Is this a poster on the page itself while the TV's large preview is in use (tv/focusPreview.ts)? */
/** The heading over a row of posters (the nearest heading before the row in its section). */
function rowHeading(el: HTMLElement): HTMLElement | null {
  const rail = railParent(el);
  let box: HTMLElement | null = rail || el;
  for (let up = 0; box && up < 4; up++, box = box.parentElement) {
    const h = box.querySelector<HTMLElement>('h2, h3, [data-row-title]');
    if (h && (!rail || !rail.contains(h)) && h.getBoundingClientRect().bottom <= (rail || el).getBoundingClientRect().top + 4) return h;
  }
  return null;
}

function underPreview(el: HTMLElement, dialog: HTMLElement | null): boolean {
  return !dialog && el.hasAttribute('data-tv-preview') && document.documentElement.classList.contains('tv-preview');
}

// Pictures near the remote are fetched before it reaches them. The browser
// only starts on a picture once it is nearly on screen, so a row arrived at
// by remote showed grey cards for a moment (owner, 2026-11-15: "so you can
// see"). After each move, once the remote rests: everything within two
// screens down, one up, and a screen to the side.
let warmTimer = 0;
function warmPictures() {
  window.clearTimeout(warmTimer);
  warmTimer = window.setTimeout(() => {
    const vh = window.innerHeight, vw = window.innerWidth;
    let n = 0;
    for (const img of document.querySelectorAll<HTMLImageElement>('img[loading="lazy"]')) {
      if (img.complete) continue;
      const r = img.getBoundingClientRect();
      if (r.width < 1 || r.bottom < -vh || r.top > vh * 3 || r.right < -vw * 0.5 || r.left > vw * 2) continue;
      img.loading = 'eager';
      if (++n >= 48) break;
    }
  }, 160);
}

/**
 * Bring `el` into place and move the ring onto it, together. Up and down settle
 * the new row near the middle of the screen, the way a TV app scrolls a page;
 * left and right only bring a tile into view. With the least possible movement
 * the banner above the first row and everything below the last were never shown
 * (owner, TV, 2026-11-01). `end` takes the page to its very top or bottom instead.
 */
function glideTo(el: HTMLElement, vertical: boolean, end?: 'top' | 'bottom') {
  cancelAnimationFrame(glideFrame);
  window.clearTimeout(settleTimer);
  const r = el.getBoundingClientRect();
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

  // Sideways: the rail the tile sits in.
  const rail = railParent(el);
  let dx = 0;
  if (rail) {
    const b = rail.getBoundingClientRect();
    const pad = 2.5 * rem;
    if (r.left < b.left + pad) dx = r.left - (b.left + pad);
    else if (r.right > b.right - pad) dx = r.right - (b.right - pad);
    dx = clamp(dx, -rail.scrollLeft, rail.scrollWidth - rail.clientWidth - rail.scrollLeft);
  }

  // Up and down: the dialog it is in, or the page. Clear of the fixed navbar.
  const sp = scrollParent(el);
  const scroller = sp || (document.scrollingElement as HTMLElement) || document.documentElement;
  const view = sp ? sp.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const padTop = sp ? rem : 7 * rem;
  const padBottom = (sp ? 1 : 3) * rem;
  let dy = 0;
  if (end === 'top') dy = -scroller.scrollTop;
  else if (end === 'bottom') dy = scroller.scrollHeight;
  // A poster with a preview (TvFocusPreview): its row sits under the large
  // picture, not in the middle of the screen behind it.
  else if (underPreview(el, sp) && (vertical || r.top < window.innerHeight * PREVIEW_ROW_AT - 4)) {
    dy = r.top - window.innerHeight * PREVIEW_ROW_AT;
    // The row's own heading shows too: just under the panel's lower edge, not behind it
    // (QA: "African stories" sat under the picture).
    const head = rowHeading(el);
    const panel = document.querySelector('.tv-preview-panel.is-on')?.getBoundingClientRect();
    if (head && panel) {
      const headTop = head.getBoundingClientRect().top - dy;
      const clear = panel.bottom + 0.5 * rem;
      if (headTop < clear) dy -= clear - headTop;
    }
  }
  else if (vertical) dy = (r.top + r.height / 2) - (view.top + view.bottom) / 2;
  else if (r.top < view.top + padTop) dy = r.top - (view.top + padTop);
  else if (r.bottom > view.bottom - padBottom) dy = r.bottom - (view.bottom - padBottom);
  // The side menu stays where it is: walking it scrolled the page behind it, drawing a page
  // nobody was moving on every press, and losing the viewer's place in it.
  if (!sp && el.closest('.tv-full, .tv-rail, .tv-top')) dy = 0;
  // Nor does a window drawn over the page (a player, a sheet): with nothing of its own to
  // scroll, its moves scrolled the hidden page behind and the ring was drawn off its button
  // (QA, 2026-12-10, the Live TV player).
  if (!sp && dy && inFixedLayer(el)) dy = 0;
  // Showing the foot of the page must not push what the remote is on off the screen: in Flow
  // Channels, Down on the last row left the viewer with nothing selected in sight.
  if (end === 'bottom') dy = Math.min(dy, r.top - (view.top + padTop));
  if (end === 'top') dy = Math.max(dy, r.bottom - (view.bottom - padBottom));
  if (dy) dy = clamp(dy, -scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop);

  const showRing = ringBelongsOn(el, r);
  if (showRing) {
    ringOn = el;
    ringElement().style.borderRadius = getComputedStyle(el).borderTopLeftRadius || '0.75rem';
  } else hideRing();

  const to: Box = { x: r.left - dx, y: r.top - dy, w: r.width, h: r.height };
  const from: Box = ringBox || to;
  const fromLeft = rail ? rail.scrollLeft : 0;
  const fromTop = scroller.scrollTop;
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The sidebar moves at once, as it always did (owner, 2026-11-08).
  let ms = reduce || el.closest('.tv-full, .tv-rail, .tv-top') ? 0 : glideFor(frameMs, heldKey);
  if (!ms && frameMs > 42 && ++jumps >= 12) { jumps = 0; frameMs = 34; }
  const start = performance.now();
  let lastFrame = 0;
  gliding = true;
  const step = (now: number) => {
    if (lastFrame && ms) frameMs = averageFrame(frameMs, now - lastFrame);
    lastFrame = now;
    const p = ms ? Math.min(1, (now - start) / ms) : 1;
    const e = 1 - (1 - p) ** 3;
    if (rail && dx) rail.scrollLeft = fromLeft + dx * e;
    if (dy) scroller.scrollTop = fromTop + dy * e;
    if (showRing) {
      paintRing({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, w: from.w + (to.w - from.w) * e, h: from.h + (to.h - from.h) * e });
    }
    if (p < 1) { glideFrame = requestAnimationFrame(step); return; }
    gliding = false;
    syncRing();
    // A tile still finishing its own entrance has not reached its final place.
    settleTimer = window.setTimeout(syncRing, 350);
  };
  glideFrame = requestAnimationFrame(step);
}

/** The current press is a key held down: glide faster, to keep up. */
let heldKey = false;
/** When the remote last moved to a control. */
let lastMoveAt = 0;

function focusElement(el: HTMLElement, vertical = false, end?: 'top' | 'bottom') {
  lastMoveAt = performance.now();
  noteRemote(lastMoveAt);
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  highlight(el);
  const section = el.closest('.tab-in');
  if (section && !el.closest('[role="dialog"], [data-tv-layer]')) lastIn.set(section, el);
  // Not left to the focus event alone: a page that is not the active window gets none.
  rememberPlace(el);
  // Tactile tick as focus lands on a new tile, for a gamepad. Not on a TV: it
  // has no motor, and each tick was a call into the native layer on every press.
  if (!onTelevision()) haptics.select();
  glideTo(el, vertical, end);
  if (onTelevision()) {
    // For the large preview of what the remote is on (components/TvFocusPreview.tsx).
    window.dispatchEvent(new CustomEvent('sahrae:tv-focused', { detail: el }));
    warmPictures();
  }
}

// ── Where the remote was ─────────────────────────────────────────────────────
// Closing a film, a match or any sheet removes the control that had the focus,
// and the browser then has nothing focused: the next press started again from
// the top-left corner, the sidebar, instead of the poster the viewer had opened
// (owner, TV and phone remote, 2026-11-15). Each layer remembers its last
// control, and the page under a closed layer gets its own back.
interface Place { el: HTMLElement; x: number; y: number }
const lastPlace = new WeakMap<ParentNode, Place>();
let lastInputWasKey = false;
let restoreTries = 0;

function scopeOf(el: Element): ParentNode {
  return el.closest<HTMLElement>('[role="dialog"], [data-tv-layer]') ?? document;
}

function rememberPlace(el: HTMLElement) {
  if (el === document.body || el.matches('iframe')) return;
  const r = el.getBoundingClientRect();
  if (r.width <= 1 || r.height <= 1) return;
  lastPlace.set(scopeOf(el), { el, x: r.left + r.width / 2, y: r.top + r.height / 2 });
}

/** The control to return to in the layer now on top: the one left, or whatever stands where it stood. */
function placeToReturnTo(): HTMLElement | null {
  const place = lastPlace.get(topLayerRoot() ?? document);
  if (!place) return null;
  const focusables = getFocusables();
  if (place.el.isConnected && focusables.includes(place.el)) return place.el;
  let best: HTMLElement | null = null;
  let bestD = Infinity;
  for (const el of focusables) {
    const r = el.getBoundingClientRect();
    const d = Math.hypot(r.left + r.width / 2 - place.x, r.top + r.height / 2 - place.y);
    if (d < bestD) { bestD = d; best = el; }
  }
  return best;
}

/**
 * Nothing has the focus (the layer that had it closed): go back to where the
 * remote was. Tried again over a few frames, because the page under a player
 * is still hidden for a moment after the player goes and cannot take focus yet.
 */
function restorePlace() {
  if (!tvMode || !lastInputWasKey || pointerOut()) return;
  const a = document.activeElement;
  if (a && a !== document.body) { restoreTries = 0; return; }
  const el = placeToReturnTo();
  if (el) focusElement(el);
  const now = document.activeElement;
  if ((!now || now === document.body) && restoreTries < 8) {
    restoreTries += 1;
    window.setTimeout(restorePlace, restoreTries < 4 ? 60 : 250);
  } else restoreTries = 0;
}

/**
 * A new screen (another section, or the page after sign-in and the welcome): the spot the
 * remote was on belongs to the screen before, and must not pull focus to whatever now
 * stands there (QA: after the welcome, focus landed on a Top 10 poster).
 */
export function forgetPagePlace(): void { lastPlace.delete(document); }

/** Give a control the remote's focus from the page (the Sports player's title bar and picture). */
export function tvFocus(el: HTMLElement) { focusElement(el); }

/**
 * The one thing OK does right now, whatever has the focus, as Netflix's Skip
 * Intro: it pops up and OK skips (owner, 2026-11-13). Only while the remote is
 * resting on the picture (or nothing): a viewer who moved to a button on
 * purpose still presses that button.
 */
let priorityAction: (() => void) | null = null;
export function setTvPriorityAction(fn: (() => void) | null): void { priorityAction = fn; }
export function clearTvPriorityAction(fn: () => void): void { if (priorityAction === fn) priorityAction = null; }
/** Would OK, pressed now with `active` focused, go to the priority action? */
export function okGoesToPriority(active: Element | null): boolean {
  if (!priorityAction) return false;
  if (!active || active === document.body || active.tagName === 'IFRAME') return true;
  return !!active.closest('[data-tv-noring], [data-tv-priority]');
}

function nearestToViewportTopLeft(candidates: HTMLElement[]): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of candidates) {
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) continue; // prefer on-screen
    const score = r.top * 2 + r.left;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best ?? candidates[0] ?? null;
}

const KEY_TO_DIR: Record<string, Dir> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

let tvCached: boolean | null = null;
const onTelevision = () => (tvCached ??= looksLikeTv());

/** A mouse or trackpad that hovers: a computer (an air-mouse TV remote reports a TV first, above). */
const mouseComputer = () => { try { return window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch { return false; } };

/** Is this a television (the TV app, or a TV browser)? Same test the TV layout uses. */
export function isTelevision(): boolean { return looksLikeTv(); }

export function initSpatialNavigation() {
  if (typeof window === 'undefined') return;
  if ((window as unknown as { __tvNavInit?: boolean }).__tvNavInit) return;
  (window as unknown as { __tvNavInit?: boolean }).__tvNavInit = true;

  // On an actual television, be remote-ready from the first frame rather than
  // waiting for a keypress to reveal that this is a TV.
  if (looksLikeTv()) {
    enableTvMode();
    // Claim focus once the first screen has rendered, so there is always
    // something selected to move from — landing with nothing focused is a large
    // part of why a remote felt unresponsive.
    // The TV opens on what is on, never in the navigation rail (2026-12-08): a start in
    // the rail opened it over the page before anything was pressed.
    let pressed = false;
    window.addEventListener('keydown', () => { pressed = true; }, { capture: true, once: true });
    const claim = () => {
      const now = document.activeElement;
      const inRail = !!(now instanceof HTMLElement && now.closest('.tv-full, .tv-top'));
      if (now && now !== document.body && !(inRail && !pressed)) return;
      // A page may name where a remote should start ([data-tv-initial]: the
      // showcase Play), so the TV opens on it instead of whatever sits
      // nearest the corner.
      const page = getFocusables().filter((el) => !el.closest('.tv-full, .tv-top'));
      const first = document.querySelector<HTMLElement>('[data-tv-autofocus]')
        || page.find((el) => el.hasAttribute('data-tv-initial'))
        || nearestToViewportTopLeft(page.length ? page : getFocusables());
      if (first && first !== now) focusElement(first);
    };
    // Repeated through start-up: a slow TV box can take several seconds to draw
    // its first screen, and a claim before then finds nothing to select. Each
    // one does nothing once something has focus.
    for (const ms of [600, 1800, 4000, 8000, 15000]) setTimeout(claim, ms);
    // And when the opening has finished, however long it took (QA: nothing selected 32 s in).
    window.addEventListener('sahrae:screen-ready', () => { for (const ms of [80, 600]) setTimeout(claim, ms); });
  }

  // Remove the highlight ring as soon as a pointer is used, so mouse/touch
  // sessions don't show a stale selection.
  window.addEventListener('mousedown', clearHighlight, true);
  window.addEventListener('touchstart', clearHighlight, true);
  window.addEventListener('mousedown', () => { lastInputWasKey = false; }, true);
  window.addEventListener('touchstart', () => { lastInputWasKey = false; }, true);
  window.addEventListener('keydown', () => { lastInputWasKey = true; }, true);
  document.addEventListener('focusin', (e) => { if (e.target instanceof HTMLElement) rememberPlace(e.target); }, true);

  // When a dialog (modal / sign-in / player) appears, jump focus to its primary
  // action so "press OK to play / sign in" is a single click. Each element is
  // auto-focused only once, so the user can freely move away afterwards.
  const carries = (n: Node) => n.nodeType === 1 && ((n as Element).matches(FOCUSABLE_SELECTOR + ',iframe,video,[role="dialog"],[data-tv-layer]') || !!(n as Element).querySelector(FOCUSABLE_SELECTOR + ',iframe,video,[role="dialog"],[data-tv-layer]'));
  const observer = new MutationObserver((changes) => {
    // The large preview rewrites its words and the clock ticks: no control came or went, so
    // what is known about them stands. Finding them all again was the first cost of the next press.
    if (changes.some((c) => c.type === 'attributes')) invalidateFocusCache(); // a button was greyed out, or came back
    const moved = changes.filter((c) => c.type === 'childList' && !(c.target instanceof Element && c.target.closest('.tv-preview-panel')) && ![...c.addedNodes, ...c.removedNodes].every((n) => n === ring));
    if (!moved.length) return;
    if (!moved.some((c) => [...c.addedNodes, ...c.removedNodes].some(carries))) { if (tvMode) queueRingSync(); return; }
    invalidateFocusCache();
    if (!tvMode) return;
    queueRingSync();
    const target = document.querySelector<HTMLElement>('[data-tv-autofocus]');
    if (target && !autoFocused.has(target) && isElementVisible(target)) {
      autoFocused.add(target);
      // Defer so the element is laid out before we scroll to it.
      requestAnimationFrame(() => focusElement(target));
      return;
    }
    // A window opened with nothing named to start on (QA, 2026-12-10: Account, Set up Sauti):
    // focus stayed on the control behind it, and the first press moved behind the window.
    // The remote starts on the window's first control instead, once per window.
    const layer = topLayerRoot();
    const now = document.activeElement as HTMLElement | null;
    if (layer && !autoFocused.has(layer) && !(now && layer.contains(now))) {
      autoFocused.add(layer);
      requestAnimationFrame(() => {
        if (topLayerRoot() !== layer || layer.contains(document.activeElement)) return;
        const inside = getFocusables().filter((el) => layer.contains(el));
        const first = layer.querySelector<HTMLElement>('[data-tv-initial]') || nearestToViewportTopLeft(inside);
        if (first) focusElement(first);
      });
      return;
    }
    // The button in focus was greyed out (a step's Next until a choice is made): to the nearest
    // control instead of nowhere.
    if (now instanceof HTMLButtonElement && now.disabled) {
      const near = getFocusables().filter((el) => el !== now && (!layer || layer.contains(el)));
      const r = now.getBoundingClientRect();
      const best = near.sort((x, y) => dist(x, r) - dist(y, r))[0];
      if (best) { requestAnimationFrame(() => focusElement(best)); return; }
    }
    if (!document.activeElement || document.activeElement === document.body) {
      restoreTries = 0;
      requestAnimationFrame(restorePlace);
    }
  });
  function dist(el: HTMLElement, r: DOMRect) { const q = el.getBoundingClientRect(); return Math.hypot(q.left + q.width / 2 - (r.left + r.width / 2), q.top + q.height / 2 - (r.top + r.height / 2)); }
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  window.addEventListener('resize', () => { invalidateFocusCache(); queueRingSync(); });
  // Anything else that scrolls under the ring takes it along.
  let scrollPending = false;
  window.addEventListener('scroll', () => {
    if (gliding || !ringOn || scrollPending) return;
    scrollPending = true;
    requestAnimationFrame(() => { scrollPending = false; syncRing(); });
  }, { capture: true, passive: true });
  // A control can fade away or be covered with nothing else changing (the bar
  // over a film hiding itself), and no event says so.
  window.setInterval(() => { if (tvMode && ringOn && !gliding && !document.hidden) queueRingSync(); }, 300);
  // The ring has to live inside the browser's full screen while there is one.
  document.addEventListener('fullscreenchange', () => { if (ring && ringOn) { ringElement(); syncRing(); } });

  // Expose a Back handler for the native Android Back button (MainActivity calls
  // this; if it returns false, the app does its default Back/exit).
  (window as unknown as { __sahraeBack?: () => boolean }).__sahraeBack = closeTopLayer;

  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      // The resting screen while music plays: a press only puts it away.
      if (ambient && ambient(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (keyGate && e.key !== 'Escape' && keyGate(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (pointerOut()) return;
      // The opening takes the arrows (it turns) and OK (it enters): SplashIntro.
      if (document.querySelector('.hz:not(.hz-out)')) return;
      const active = document.activeElement as HTMLElement | null;

      // Escape / Back — close the top-most open layer (player, sheet, modal).
      if (e.key === 'Escape') {
        if (closeTopLayer(e)) e.preventDefault();
        return;
      }

      // A computer with a mouse is not a TV (QA, 2026-12-10): Enter on a focused poster, or
      // an arrow to scroll the page, switched the whole laptop into the TV layout. There the
      // keys keep their usual meaning (Tab, Enter, arrows scroll), as on any website.
      if (!onTelevision() && mouseComputer()) return;

      // Enter / "OK" — activate the focused element.
      if (e.key === 'Enter') {
        // Enter in a text field is a phone keyboard's Go key, not a remote's OK.
        // Treating it as a TV signal laid the TV sidebar over the phone layout
        // for anyone who searched.
        if (isTypingTarget(active)) return;
        enableTvMode();
        // A card with a second action (a Live TV channel's favourite): a short OK opens it,
        // holding OK does the second action (QA: the heart inside the card was unreachable).
        const holdBox = active?.closest<HTMLElement>('[data-tv-hold]');
        if (holdBox && onTelevision()) {
          e.preventDefault(); e.stopImmediatePropagation();
          if (e.repeat || holdTimer) return;
          holdFired = false;
          holdTimer = window.setTimeout(() => {
            holdFired = true; holdTimer = 0;
            holdBox.querySelector<HTMLElement>('[data-tv-hold-action]')?.click();
          }, 650);
          const up = (ev: KeyboardEvent) => {
            if (ev.key !== 'Enter') return;
            window.removeEventListener('keyup', up, true);
            if (holdTimer) { window.clearTimeout(holdTimer); holdTimer = 0; }
            if (!holdFired) holdBox.click();
          };
          window.addEventListener('keyup', up, true);
          return;
        }
        if (priorityAction && okGoesToPriority(active)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          priorityAction();
          return;
        }
        if (active && active !== document.body && !isTypingTarget(active)) {
          const tag = active.tagName.toLowerCase();
          const isNative = tag === 'button' || tag === 'a' || tag === 'select' || tag === 'textarea' || tag === 'input';
          if (!isNative) {
            e.preventDefault();
            active.click();
          }
        }
        return;
      }

      const dir = KEY_TO_DIR[e.key];
      if (!dir) return;

      enableTvMode();
      heldKey = e.repeat;
      // Held: one move at a time, and a press that waited too long is dropped, not played late.
      if (e.repeat && !(isTypingTarget(active) && !onTelevision()) && !active?.closest('[data-tv-keys], [data-tv-seek]') && !(active instanceof HTMLInputElement && active.type === 'range')) {
        const now = performance.now();
        if (!takeHeldPress(now, e.timeStamp, lastMoveAt)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      }

      // Let arrow keys move the caret while typing in a text field.
      if (isTypingTarget(active) && !(onTelevision() && leavesField(active, dir))) return;

      // A slider (the music player's progress bar) takes left and right to
      // seek; up and down leave it, like any other control.
      if ((dir === 'left' || dir === 'right') && active instanceof HTMLInputElement && active.type === 'range') return;

      // Sahrae's own film player skips 10 s on left and right; up and down
      // still move between the buttons.
      if ((dir === 'left' || dir === 'right') && active?.closest('[data-tv-seek]')) return;

      // A server's picture on a TV takes every arrow itself (ui/TvTransport.tsx).
      if (active?.closest('[data-tv-keys]')) return;

      const focusables = getFocusables();
      if (focusables.length === 0) return;

      // With nothing selected, the first press goes where the page starts (the showcase Play),
      // not into the menu (QA).
      const onPage = focusables.filter((el) => !el.closest('.tv-full, .tv-top'));
      const current =
        active && active !== document.body && cachedSet.has(active)
          ? active
          : onPage.find((el) => el.hasAttribute('data-tv-initial')) || nearestToViewportTopLeft(onPage.length ? onPage : focusables);

      if (!current) return;

      // If nothing was focused yet, the first arrow press just claims focus.
      if (current !== active) {
        e.preventDefault();
        focusElement(current);
        return;
      }

      const vertical = dir === 'up' || dir === 'down';
      // Rows of choices (the servers strip). Sideways stays on the row; up and
      // down go to the next row even when it is too short to sit under this chip.
      let pool: Group<HTMLElement>[] | null = null;
      const stripRow = current.closest('[data-strip-row]');
      if (stripRow) {
        const rows = Array.from(stripRow.parentElement?.querySelectorAll(':scope > [data-strip-row]') ?? []);
        const beside = vertical ? rows[rows.indexOf(stripRow) + (dir === 'down' ? 1 : -1)] : stripRow;
        if (beside) pool = [{ items: focusables.filter((f) => beside.contains(f)), box: () => null }];
      }
      const next = pool ? pickGrouped(current, dir, pool, rectOf) : pickOnPage(current, dir, cachedGroups, rectOf, menuWays);
      if (next) {
        e.preventDefault();
        // Up onto the first row: show the top of the page too (the banner, the title).
        focusElement(next, vertical, dir === 'up' && !anyInDirection(next, 'up', cachedGroups.filter((g) => !!g.menu === !!next.closest('.tv-full, .tv-top')), rectOf) ? 'top' : undefined);
      } else {
        // Nothing further that way: show the rest of the page in that direction
        // (its top, or what sits below the last row), keeping the focus put.
        e.preventDefault();
        // Unless the page has a use for the press (the players' server strip).
        if (!window.dispatchEvent(new CustomEvent('sahrae:tv-edge', { detail: dir, cancelable: true }))) return;
        if (vertical) glideTo(current, true, dir === 'up' ? 'top' : 'bottom');
        else glideTo(current, false);
      }
    },
    true,
  );
}
