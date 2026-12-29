import { Capacitor } from '@capacitor/core';
import { mayMention, webStep, type Mentioned, type Tried } from './updateCore.ts';

/**
 * Updates from inside Sahrae (owner, 2026-12-12). The website compares its own
 * build with version.json beside it; the apps ask their shell (/__update,
 * Updater.java), which reads a signed note. Offline, or on an app too old to
 * know the bridge, there is simply no update.
 */
export interface Update { kind: 'web' | 'pages' | 'app'; bytes?: number; build?: number }
/** Asked for by hand in Settings: UpdateGate shows it whatever the time or the day. */
export const SHOW_UPDATE_EVENT = 'sahrae:show-update';
export interface Progress { phase: string; percent: number; problem: string }

const native = (() => { try { return Capacitor.isNativePlatform(); } catch { return false; } })();
const RUNNING: string = (import.meta.env?.VITE_BUILD as string) || 'dev';
const TRIED = 'sahrae.updateTried';
const MENTIONED = 'sahrae.updateMentioned';

async function bridge<T>(what: string): Promise<T | null> {
  try {
    const r = await fetch(`https://localhost/__update?do=${what}`, { cache: 'no-store' });
    return r.ok ? (await r.json()) as T : null;
  } catch { return null; }
}

const tried = (): Tried | null => { try { return JSON.parse(localStorage.getItem(TRIED) || 'null'); } catch { return null; } };
let published = '';

async function webUpdate(): Promise<Update | null> {
  if (RUNNING === 'dev') return null;
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    published = (await r.json()).build;
    return webStep(RUNNING, published, tried(), Date.now()) ? { kind: 'web' } : null;
  } catch { return null; }
}

interface Answer { build?: number; next?: number; kind?: 'pages' | 'app'; bytes?: number }
const lastMention = (): Mentioned | null => { try { const m = JSON.parse(localStorage.getItem(MENTIONED) || 'null'); return m && typeof m.build === 'number' ? m : null; } catch { return null; } };
const toUpdate = (a: Answer | null): Update | null => (a?.next && a.kind ? { kind: a.kind, bytes: a.bytes, build: a.next } : null);

async function nativeUpdate(what: 'known' | 'check'): Promise<Update | null> {
  const u = toUpdate(await bridge<Answer>(what));
  return u?.kind === 'app' && !mayMention(lastMention(), u.build!, Date.now()) ? null : u;
}

/** The version in use, for Settings: the apps' build number. */
export const versionNow = async (): Promise<string> => { const b = native ? (await bridge<Answer>('known'))?.build : 0; return b ? String(b) : ''; };

/** Settings' "Check for updates": offered now if there is one, whatever was mentioned before. */
export async function askForUpdate(): Promise<'shown' | 'none' | 'offline'> {
  if (navigator.onLine === false) return 'offline';
  const u = native ? toUpdate(await bridge<Answer>('check')) : await webUpdate();
  if (!u) return 'none';
  window.dispatchEvent(new CustomEvent(SHOW_UPDATE_EVENT, { detail: u }));
  return 'shown';
}

/** What the last check already found: no network, so an update found too late last time is offered at once. */
export const knownUpdate = () => (native ? nativeUpdate('known') : Promise.resolve(null));
export const checkUpdate = () => (native ? nativeUpdate('check') : webUpdate());

/** The viewer has seen that there is a new app to download. */
export function mentioned(u: Update): void { if (u.kind === 'app') try { localStorage.setItem(MENTIONED, JSON.stringify({ build: u.build || 0, at: Date.now() } satisfies Mentioned)); } catch { /* mentioned again at worst */ } }

/** Tells the shell these pages work, so it keeps them. */
export function pagesWork(): void { if (native) void bridge('ok'); }

/** The opening plays on the new version. */
const replayOpening = () => { try { sessionStorage.removeItem('sahrae.introPlayed'); } catch { /* it plays next time */ } };

async function updateWebsite(): Promise<void> {
  const step = webStep(RUNNING, published, tried(), Date.now());
  const t = tried();
  try { localStorage.setItem(TRIED, JSON.stringify({ build: published, times: t?.build === published && step === 'hard' ? t.times + 1 : 1, at: Date.now() } satisfies Tried)); } catch { /* offered again at worst */ }
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg && step === 'hard') {
      await reg.unregister();
      await Promise.all((await caches.keys()).filter((k) => k.includes('precache')).map((k) => caches.delete(k)));
    } else if (reg) {
      await Promise.race([reg.update().catch(() => {}), wait(20_000)]);
      const sw = reg.installing || reg.waiting;
      if (sw) {
        await Promise.race([
          new Promise<void>((done) => {
            const see = () => { if (sw.state === 'activated' || sw.state === 'redundant') done(); };
            sw.addEventListener('statechange', see);
            see();
          }),
          wait(90_000),
        ]);
      }
    }
    // Past the browser's own copy of the page too.
    await Promise.race([fetch(window.location.href, { cache: 'reload' }).catch(() => {}), wait(8_000)]);
  } catch { /* the reload below still brings what it can */ }
  replayOpening();
  window.location.reload();
}

/** Does the update and reports as it goes. The page is replaced at the end, so this only ends on a problem. */
export async function runUpdate(u: Update, report: (p: Progress) => void): Promise<void> {
  if (u.kind === 'web') { report({ phase: 'loading', percent: -1, problem: '' }); await updateWebsite(); return; }
  if (u.kind === 'pages') replayOpening();
  let last = await bridge<Progress>('start');
  let openingSince = 0;
  for (;;) {
    // The new pages should have replaced this one by now: never sit here for good.
    if (last?.phase === 'opening') openingSince ||= Date.now();
    if (last?.phase === 'idle' || (openingSince && Date.now() - openingSince > 20_000)) last = { phase: 'error', percent: 0, problem: 'stuck' };
    if (!last) last = { phase: 'error', percent: 0, problem: 'network' };
    report(last);
    if (['error', 'cancelled', 'none'].includes(last.phase)) return;
    await new Promise((r) => setTimeout(r, 400));
    last = await bridge<Progress>('status');
  }
}
