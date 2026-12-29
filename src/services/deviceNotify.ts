/**
 * A notification on the device itself, outside the app (owner, 2026-11-15:
 * "the user gets it on their devices").
 *
 *   Android phone app   Scheduled with the phone's alarm service through the
 *                       app's own reminders (KickoffReminder.java, /__remind),
 *                       so a match the app knew
 *                       about yesterday is announced with the app closed.
 *                       Sahrae has no server pushing to phones: what it can
 *                       announce is what it learned the last time it was open,
 *                       which reaches about two days ahead.
 *   Website             The browser's own notifications, while a Sahrae tab
 *                       is open. A website with no push server cannot speak
 *                       once it is closed.
 *   Android TV          Nothing: a TV has no notification shade for apps.
 *                       The bell in Settings still fills.
 *
 * It was written for Capacitor's local-notifications plugin, which the app has never carried
 * (capacitor.config.ts includePlugins: [], plugins took 3 GB phones down), so until 2026-12-29
 * nothing ever reached a phone. The reminders are in every installed app since October.
 *
 * Asked for once there is something to tell (NotifyAsk); the phone's own question follows a yes.
 */
import { Capacitor } from '@capacitor/core';
import { bookFor, deviceId, type Note } from './notifyCore';

const PENDING_KEY = 'sahrae.notif.pending.v1';
export const OPEN_EVENT = 'sahrae:notif-open';

const isTv = () => { try { return (import.meta.env?.VITE_TARGET as string) === 'tv'; } catch { return false; } };
const native = () => { try { return Capacitor.isNativePlatform() && !isTv(); } catch { return false; } };
const canRemind = () => (window as unknown as { __sahraeCaps?: { reminders?: boolean } }).__sahraeCaps?.reminders === true;
// A phone starts afresh: until 2026-12-29 turning it on there failed and was kept as "off".
const PREF_KEY = native() ? 'sahrae.notif.device.v2' : 'sahrae.notif.device.v1';
const webCapable = () => typeof window !== 'undefined' && 'Notification' in window;

/** Can this device show notifications outside the app at all? */
export function deviceCanNotify(): boolean { return native() ? canRemind() : !isTv() && webCapable(); }

export function deviceNotifyOn(): boolean {
  try { return localStorage.getItem(PREF_KEY) === 'on'; } catch { return false; }
}

const chosen = () => { try { return localStorage.getItem(PREF_KEY); } catch { return 'off'; } };
/** Never chosen, and the system already allows it: on. */
export async function settleDeviceNotify(): Promise<void> {
  if (chosen() !== null || !deviceCanNotify()) return;
  try {
    // A phone does not say whether it allows them: there Sahrae asks.
    const ok = !native() && webCapable() && Notification.permission === 'granted';
    if (ok) localStorage.setItem(PREF_KEY, 'on');
  } catch { /* asked another time */ }
}

const ASKED_KEY = 'sahrae.notif.asked.v1';
const asked = (): { n: number; at: number } => { try { const v = JSON.parse(localStorage.getItem(ASKED_KEY) || 'null'); return v && typeof v.n === 'number' ? v : { n: 0, at: 0 }; } catch { return { n: 0, at: 0 }; } };
export function noteNotifyAsked(): void { try { localStorage.setItem(ASKED_KEY, JSON.stringify({ n: asked().n + 1, at: Date.now() })); } catch { /* asked again */ } }
/** Is it time to ask? Something is worth telling, never answered, and not asked lately. */
export async function notifyAskDue(now = Date.now()): Promise<boolean> {
  await settleDeviceNotify();
  if (!deviceCanNotify() || chosen() !== null) return false;
  if (!native() && Notification.permission !== 'default') return false;
  const a = asked();
  if (a.n >= 2 || (a.n && now - a.at < 14 * 86_400_000)) return false;
  // Not to someone who has watched nothing yet.
  try { return JSON.parse(localStorage.getItem('sahrae.notif.scheduled.v1') || '[]').length > 0 || JSON.parse(localStorage.getItem('sahrae_notifications') || '[]').length > 0; } catch { return false; }
}

/** The phone's reminders (KickoffReminder.java): one alarm for each id, delivered with Sahrae closed. */
async function remind(id: number, at: number, title: string, text: string): Promise<boolean> {
  try {
    const q = new URLSearchParams({ id: String(id), at: String(Math.round(at)), title, text });
    const r = await fetch(`https://localhost/__remind?${q}`, { cache: 'no-store' });
    return (await r.json()).ok === true;
  } catch { return false; }
}
const pendingIds = (): number[] => { try { const v = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const savePending = (ids: number[]) => { try { localStorage.setItem(PENDING_KEY, JSON.stringify(ids)); } catch { /* this session only */ } };
async function unremind(ids: number[]): Promise<void> {
  await Promise.all(ids.map((id) => fetch(`https://localhost/__unremind?id=${id}`, { cache: 'no-store' }).catch(() => null)));
}

const WELCOME = deviceId('welcome'), HELLO = ['Notifications are on', 'This is how Sahrae will tell you. Mute any of it in Settings.'];
/**
 * Ask the system, and remember the answer. Returns whether notifications are now on.
 */
export async function turnDeviceNotifyOn(): Promise<boolean> {
  let ok = false;
  try {
    // Booking one makes Android ask. It is taken back at once: one due under the question is lost,
    // and the app is not told when it is answered (showOne below is for seeing it work).
    if (native()) {
      ok = canRemind() && await remind(WELCOME, Date.now() + 600_000, HELLO[0], HELLO[1]);
      await unremind([WELCOME]);
    }
    else if (webCapable() && !isTv()) ok = Notification.permission === 'granted' || (await Notification.requestPermission()) === 'granted';
  } catch { ok = false; }
  try { localStorage.setItem(PREF_KEY, ok ? 'on' : 'off'); } catch { /* this session only */ }
  return ok;
}
/** One now, for the viewer to see that they arrive. */
export const showOne = (): Promise<boolean> => remind(WELCOME, Date.now() + 1500, HELLO[0], HELLO[1]);
/** A phone cannot say whether it was allowed, so the viewer is told what to look for. */
export const showsATest = (): boolean => native();

export async function turnDeviceNotifyOff(): Promise<void> {
  try { localStorage.setItem(PREF_KEY, 'off'); } catch { /* ignore */ }
  webTimers.forEach((t) => window.clearTimeout(t));
  webTimers.clear();
  if (native()) { await unremind(pendingIds()); savePending([]); }
}

// What this device has already announced (or been given to announce), by note
// id and time: a match scheduled yesterday and shown by the system must not be
// announced again when the app next opens and finds it due.
const GIVEN_KEY = 'sahrae.notif.given.v1';
function given(): Record<string, number> {
  try { const v = JSON.parse(localStorage.getItem(GIVEN_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function saveGiven(map: Record<string, number>, now: number) {
  const keep = Object.fromEntries(Object.entries(map).filter(([, at]) => now - at < 14 * 86_400_000));
  try { localStorage.setItem(GIVEN_KEY, JSON.stringify(keep)); } catch { /* this session only */ }
}

const extraOf = (n: Note) => ({ id: n.id, kind: n.kind, mediaId: n.mediaId, mediaType: n.mediaType, eventId: n.eventId });
const webTimers = new Map<string, number>();
const webShown = new Set<string>();

async function showOnWeb(n: Note) {
  if (webShown.has(n.id) || Notification.permission !== 'granted') return;
  webShown.add(n.id);
  { const g = given(); g[n.id] = Date.now(); saveGiven(g, Date.now()); }
  const open = () => { window.focus(); window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: extraOf(n) })); };
  const icon = `${import.meta.env.BASE_URL || '/'}pwa-icon.svg`;
  try {
    const note = new Notification(n.title, { body: n.message, tag: n.id, icon });
    note.onclick = open;
  } catch {
    // Android Chrome only shows them through the service worker.
    try { (await navigator.serviceWorker?.ready)?.showNotification(n.title, { body: n.message, tag: n.id, icon }); } catch { /* not this browser */ }
  }
}

/**
 * Hand the device everything worth announcing: `due` right now, `later` at
 * their times. Called on every check, so it replaces what was scheduled before
 * (a postponed match moves, a muted team goes).
 */
export async function deliverToDevice(due: Note[], later: Note[], now = Date.now()): Promise<void> {
  if (!deviceNotifyOn() || !deviceCanNotify()) return;
  const g = given();
  due = due.filter((n) => !(g[n.id] <= now));
  try {
    if (native()) {
      const timed = later.filter((n) => n.at && n.at > now).slice(0, 24);
      const ids = timed.map((n) => deviceId(n.id));
      // What is no longer coming goes; the rest are set again in place (same id, new time).
      await unremind(pendingIds().filter((id) => !ids.includes(id)));
      savePending(ids);
      await Promise.all([
        ...due.map((n, i) => remind(deviceId(n.id), Date.now() + 2000 + i * 1000, n.title, n.message)),
        // A match has a moment to be in time for; the rest may come a little after seven.
        ...timed.map((n) => remind(deviceId(n.id), n.kind === 'sport' ? bookFor(n.at as number, now) : n.at as number, n.title, n.message)),
      ]);
      // The phone has them now: remembered by the time each will show.
      for (const k of Object.keys(g)) if (g[k] > now) delete g[k];
      for (const n of due) g[n.id] = now;
      for (const n of timed) g[n.id] = n.at as number;
      saveGiven(g, now);
      return;
    }
    if (!webCapable() || Notification.permission !== 'granted') return;
    for (const n of due) void showOnWeb(n);
    webTimers.forEach((t) => window.clearTimeout(t));
    webTimers.clear();
    for (const n of later) {
      const wait = (n.at || 0) - now;
      // Timers this long do not survive a sleeping laptop; the next check reschedules.
      if (wait > 0 && wait < 12 * 3_600_000) webTimers.set(n.id, window.setTimeout(() => void showOnWeb(n), wait));
    }
  } catch { /* the bell in the app still has them */ }
}
