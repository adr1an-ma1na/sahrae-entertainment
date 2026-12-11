import { useEffect, useRef } from 'react';

/**
 * Keyboard focus for a window (dialog) on a computer or phone with a keyboard
 * (QA 2026-12-10: windows opened with focus left behind them, and Tab walked out
 * into the page under them).
 *
 * While `active`: focus moves into the window if it is outside it, Tab and
 * Shift+Tab go round inside it, and on closing focus goes back to what had it
 * before. On a TV the remote's own focus engine does all of this already
 * (spatialNavigation.ts), so the hook stands aside there.
 */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const visible = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const onTv = () => document.documentElement.classList.contains('tv-mode');

export function useFocusTrap<T extends HTMLElement>(active: boolean) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    if (!active || onTv()) return;
    const before = document.activeElement as HTMLElement | null;
    const box = () => ref.current;
    const items = () => {
      const root = box();
      return root ? [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible) : [];
    };
    // Into the window, after it has drawn (an element with autoFocus keeps it).
    const t = window.setTimeout(() => {
      const root = box();
      if (!root || root.contains(document.activeElement)) return;
      const first = root.querySelector<HTMLElement>('[autofocus], [data-autofocus]') || items()[0];
      if (first) first.focus({ preventScroll: true });
      else { if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '-1'); root.focus({ preventScroll: true }); }
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || onTv()) return;
      const root = box();
      if (!root) return;
      const list = items();
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0], last = list[list.length - 1];
      const at = document.activeElement as HTMLElement | null;
      if (!at || !root.contains(at)) { e.preventDefault(); first.focus(); return; }
      if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey, true);
      // Back to where the person was, if that is still on the page.
      if (before && before.isConnected && !onTv()) { try { before.focus({ preventScroll: true }); } catch { /* gone */ } }
    };
  }, [active]);
  return ref;
}
