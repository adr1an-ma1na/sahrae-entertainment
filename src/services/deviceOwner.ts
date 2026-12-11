import { SYNCED_KEYS } from './syncKeys.ts';

/**
 * Whose library is on this device (QA, 2026-12-10). Watch progress and My List were
 * kept per account, but music, podcasts, audiobooks, follows and tastes sat under one
 * set of device keys: a second account on a shared phone saw the first one's library,
 * resumed their episodes, and could send it into its own account copy.
 *
 * The device now has an owner. When a different account signs in, the owner's library
 * is put aside under their uid and the newcomer's own (if they used this device before)
 * is put back; the account sync then brings in the rest. The first account to sign in
 * on an existing install simply becomes the owner of what is already here.
 */
export const OWNER_KEY = 'sahrae.device.owner.v1';
const stashKey = (uid: string) => `sahrae.stash.${uid}.v1`;

/** An account's own library and preferences on this device. */
export const ACCOUNT_KEYS: readonly string[] = [
  ...SYNCED_KEYS,
  'sahrae.sync.keys.v1',          // when each of those last changed here
  'sahrae.music.videoMode.v1', 'sahrae.music.queue.v1',
  'sahrae.podcast.rate.v1',
  'sahrae_notifications',
];

// Straight to storage: the account sync watches setItem and would take these restored
// copies for fresh changes made just now.
const raw = {
  get: (k: string) => { try { return Storage.prototype.getItem.call(localStorage, k); } catch { return null; } },
  set: (k: string, v: string) => { try { Storage.prototype.setItem.call(localStorage, k, v); } catch { /* storage full or off */ } },
  del: (k: string) => { try { Storage.prototype.removeItem.call(localStorage, k); } catch { /* storage off */ } },
};

/** Make `uid` the device's owner. True when the library changed (the app reloads to show it). */
export function claimDevice(uid: string, store = raw): boolean {
  const owner = store.get(OWNER_KEY);
  if (owner === uid) return false;
  if (!owner) { store.set(OWNER_KEY, uid); return false; }
  const kept: Record<string, string> = {};
  for (const k of ACCOUNT_KEYS) {
    const v = store.get(k);
    if (v !== null) kept[k] = v;
    store.del(k);
  }
  store.set(stashKey(owner), JSON.stringify(kept));
  const mine = store.get(stashKey(uid));
  if (mine) {
    try { for (const [k, v] of Object.entries(JSON.parse(mine) as Record<string, string>)) if (ACCOUNT_KEYS.includes(k)) store.set(k, v); } catch { /* damaged: start clean */ }
    store.del(stashKey(uid));
  }
  store.set(OWNER_KEY, uid);
  return true;
}

/** An account deleted: only its own things leave the device; other accounts keep theirs. */
export function forgetAccount(uid: string, store = raw): void {
  store.del(stashKey(uid));
  if (store.get(OWNER_KEY) === uid) {
    for (const k of ACCOUNT_KEYS) store.del(k);
    store.del(OWNER_KEY);
  }
  const mine = [`sahrae_watch_progress_${uid}`, `sahrae_my_list_${uid}`, `sahrae_profiles_${uid}`];
  const keys: string[] = [];
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k) keys.push(k); } } catch { /* storage off */ }
  for (const k of keys) if (mine.some((m) => k === m || k.startsWith(m + '_')) || k.endsWith('.' + uid) || k.includes(`.u.${uid}`)) store.del(k);
}
