/**
 * Which localStorage keys the account sync carries (services/cloudSync.ts).
 * Pure, so it is testable alone (library-check.mjs).
 */

/** The keys worth carrying between devices. */
export const SYNCED_KEYS = [
  'sahrae.music.playlists.v1',
  'sahrae.music.liked.v1',
  'sahrae.music.recent.v1',
  'sahrae.music.tasteSeeds.v1',
  // The artists and genres picked at first run (sautiMixes.ts).
  'sahrae.music.picks.v1',
  // What was played through and what was skipped, artist by artist, and "Not interested" (taste.ts).
  'sahrae.music.taste.v1',
  'sahrae.podcast.follows.v1',
  'sahrae.podcast.progress.v2',
  'sahrae.podcast.seen.v1',
  'sahrae.livetv.fav.v1',
  'sahrae.taste.genres.v1',
  'sahrae.eq.v1',
  // The chosen theme, so phone, laptop and the TV app look the same (useTheme).
  'sahrae.theme.v1',
  // Subtitle and audio language, subtitle size (trackPrefs.ts).
  'sahrae.tracks.v1',
  // The matches opened and the follows switched off (notify.ts): watched on the TV, announced on the phone.
  'sahrae.sports.watched.v1',
  'sahrae.sports.muted.v1',
  // Audiobooks: the saved books and where each was left (audiobooks.ts).
  'sahrae.audiobooks.saved.v1',
  'sahrae.audiobooks.places.v1',
] as const;

/**
 * Keys kept per account and profile (`<prefix><uid>` or `<prefix><uid>_<profile>`):
 * Continue watching and My List. The bare 'sahrae_watch_progress' that used to
 * sit in SYNCED_KEYS never matched these, so neither travelled between devices.
 * Only the signed-in account's own keys are sent or accepted.
 */
export const SCOPED_PREFIXES = ['sahrae_watch_progress_', 'sahrae_my_list_'] as const;

/** Is this key one to carry for account `uid`? */
export function syncedKey(k: string, uid: string | null): boolean {
  if ((SYNCED_KEYS as readonly string[]).includes(k)) return true;
  if (!uid) return false;
  return SCOPED_PREFIXES.some((p) => k === p + uid || k.startsWith(`${p}${uid}_`));
}

const isProgressKey = (k: string) => k.startsWith('sahrae_watch_progress_');

/**
 * Two copies of a per-account list (Continue watching, My List), merged rather
 * than one replacing the other. "Last write wins" let a phone left open for a
 * day overwrite the list a TV had just added to, which read as titles
 * vanishing. Every title either side has is kept; for the same title the more
 * recent entry wins. (The cost: a title removed on one device can come back
 * from another that still had it. Losing titles was the worse failure.)
 */
export function mergeScoped(key: string, local: unknown, remote: unknown): unknown {
  if (!Array.isArray(remote)) return local;
  if (!Array.isArray(local)) return remote;
  type Entry = { id?: unknown; mediaId?: unknown; timestamp?: unknown; removed?: unknown };
  const idOf = (x: Entry) => (isProgressKey(key) ? x?.mediaId : x?.id);
  const at = (x: Entry) => Number(x?.timestamp) || 0;
  const best = new Map<unknown, Entry>();
  const order: unknown[] = [];
  for (const x of [...(local as Entry[]), ...(remote as Entry[])]) {
    const id = idOf(x);
    if (id === undefined || id === null) continue;
    const cur = best.get(id);
    if (!cur) { best.set(id, x); order.push(id); } else if (at(x) > at(cur)) best.set(id, x);
  }
  const out = order.map((id) => best.get(id) as Entry);
  // Continue watching reads newest first; My List keeps this device's order, the other's additions after.
  return isProgressKey(key) ? trimProgress(out.sort((a, b) => at(b) - at(a))) : out;
}

/**
 * A title taken off Continue watching stays in the list as a marker
 * (`removed: true`, stamped when it was removed), so the merge above keeps the
 * removal instead of bringing the title back from another device's older copy
 * (owner, 2026-11-12: "remove a show before completing it"). Watching it again
 * writes a newer entry, which wins. Markers are kept for 120 days.
 */
export const MAX_PROGRESS = 30;
const MARKER_DAYS = 120;
export function trimProgress<T extends { removed?: unknown; timestamp?: unknown }>(list: T[], now = Date.now()): T[] {
  let live = 0, gone = 0;
  return list.filter((x) => {
    if (x?.removed) return now - (Number(x.timestamp) || 0) < MARKER_DAYS * 86_400_000 && gone++ < MAX_PROGRESS;
    return live++ < MAX_PROGRESS;
  });
}

export const isScopedKey = (k: string): boolean => SCOPED_PREFIXES.some((p) => k.startsWith(p));

// ── Merging a device's library with the account's (cloudSync.ts) ─────────────
//
// Until 2026-12-05 each device sent its whole library and it replaced the account's:
// a TV with no playlists, saving its theme, wiped the playlists a laptop had just
// brought in from Spotify, and then ignored the laptop's copy as "older" (owner:
// "logging in on tv on the same account i dont have any playlists"). Now every key
// carries the time it was last changed on the device that changed it, and the two
// copies are merged key by key before anything is sent.

export type Bundle = Record<string, unknown>;
export type Stamps = Record<string, number>;

/**
 * Lists whose items have ids. When either side does not know when its copy last
 * changed (saved before stamps existed), the two are put together rather than one
 * replacing the other: losing a playlist is worse than seeing an old one again.
 */
export const UNION_KEYS: ReadonlySet<string> = new Set([
  'sahrae.music.playlists.v1',
  'sahrae.music.liked.v1',
  'sahrae.music.tasteSeeds.v1',
]);

type Item = { id?: unknown; tracks?: unknown[] };
/** Both lists, each item once (by id): this device's order, then what only the other had. */
export function unionById(local: unknown, remote: unknown): unknown {
  if (!Array.isArray(remote)) return local;
  if (!Array.isArray(local)) return remote;
  const out: Item[] = [];
  const at = new Map<unknown, number>();
  for (const x of [...(local as Item[]), ...(remote as Item[])]) {
    if (!x || x.id === undefined || x.id === null) continue;
    const i = at.get(x.id);
    if (i === undefined) { at.set(x.id, out.length); out.push(x); continue; }
    // The same playlist on both: its songs from both, once each.
    const mine = out[i];
    if (Array.isArray(mine.tracks) && Array.isArray(x.tracks)) {
      const ids = new Set(mine.tracks.map((t) => (t as Item)?.id));
      const extra = x.tracks.filter((t) => !ids.has((t as Item)?.id));
      if (extra.length) out[i] = { ...mine, tracks: [...mine.tracks, ...extra] };
    }
  }
  return out;
}

export interface SyncSide { data: Bundle; stamps: Stamps }
export interface Merged { data: Bundle; stamps: Stamps; toLocal: string[]; toRemote: boolean }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * This device's copy and the account's, merged key by key.
 * - Only one side has a key: it is kept (a device that never had playlists never removes them).
 * - Both have it with known times: the later change wins.
 * - Either time unknown (copies from before stamps): lists with ids are put together;
 *   anything else takes the account's copy when this device's time is unknown.
 * - Continue watching and My List: merged item by item, as before (mergeScoped).
 * Keys with no time on either side are stamped now, once.
 * `toLocal`: keys whose value this device must take; `toRemote`: the account copy needs sending.
 */
export function mergeBundles(local: SyncSide, remote: SyncSide, now = Date.now()): Merged {
  const data: Bundle = {}, stamps: Stamps = {};
  const toLocal: string[] = [];
  let toRemote = false;
  const keys = new Set([...Object.keys(local.data), ...Object.keys(remote.data)]);
  for (const k of keys) {
    const hasL = k in local.data, hasR = k in remote.data;
    const l = local.data[k], r = remote.data[k];
    const ls = local.stamps[k] || 0, rs = remote.stamps[k] || 0;
    let v: unknown;
    if (!hasR) v = l;
    else if (!hasL) v = r;
    else if (isScopedKey(k)) v = mergeScoped(k, l, r);
    else if ((!ls || !rs) && UNION_KEYS.has(k)) v = unionById(l, r);
    else if (ls && rs) v = rs > ls ? r : l;
    else v = ls ? l : r;
    data[k] = v;
    // A key with no time yet gets one now, so from here on a removal counts as a change.
    stamps[k] = Math.max(ls, rs) || now;
    if (hasL ? !same(v, l) : true) toLocal.push(k);
    if (!hasR || !same(v, r) || (stamps[k] && stamps[k] !== rs)) toRemote = true;
  }
  return { data, stamps, toLocal, toRemote };
}
