import { supabase } from '../supabase';

/**
 * Keeps a signed-in listener's library on the server instead of only in one
 * browser.
 *
 * Everything a person builds up in Sahrae — playlists, liked songs, podcast
 * follows and progress, watch progress, My List, equaliser settings — lived in
 * localStorage alone. Clearing site data, switching phone, or opening the app on
 * a laptop started from nothing, and signing in proved who someone was without
 * carrying anything of theirs with it.
 *
 * WHAT IS AND IS NOT SYNCED
 * Only what a person would be upset to lose. Caches (TMDB responses, the sports
 * feed, YouTube quota counters), device preferences (collapsed sidebar), and
 * anything device-specific (downloaded files, OAuth tokens) stay local — copying
 * them would be worse than useless, since a download on one phone is not a
 * download on another and an access token is bound to its device.
 *
 * CONFLICTS
 * Key by key (syncKeys.mergeBundles). Every synced key carries the time it was
 * last changed on the device that changed it; before sending, a device fetches
 * the account's copy and merges: the later change of each key wins, a key only
 * one side has is kept, and playlists and liked songs saved before these times
 * existed are put together rather than replaced. It used to be the whole library
 * at once, last device wins: a TV with no playlists, saving its theme, wiped the
 * playlists a laptop had just imported, then ignored the laptop's copy as older
 * (owner, 2026-12-05). A device also checks the account again when it comes back
 * to the screen and every few minutes while open, so a TV left on catches up.
 *
 * DEGRADES QUIETLY
 * If the table does not exist, or the listener is signed out, or the network is
 * gone, everything still works exactly as before against localStorage. Sync is
 * an addition, never a dependency.
 */

const TABLE = 'user_state';

export { SYNCED_KEYS, SCOPED_PREFIXES } from './syncKeys';
import { SYNCED_KEYS, syncedKey, mergeBundles, noteChange, UNION_KEYS, ITEM_LEDGER, type Bundle, type Stamps, type Ledger } from './syncKeys';

/** The uid of the last signed-in account, for the setItem hook (which cannot wait for a lookup). */
let knownUid: string | null = null;

interface Envelope { data: Bundle; updatedAt: number; stamps?: Stamps }

/** When each synced key last changed on this device (not synced itself). */
const KEY_STAMPS = 'sahrae.sync.keys.v1';
/** Library keys changed by a sync: screens that read them at start read them again. */
export const LIBRARY_SYNCED = 'sahrae:library-sync';
/** How often an open app checks the account for changes made elsewhere. */
export const RECHECK_MS = 4 * 60_000;

/**
 * How the last exchange with the account went, for Settings: when this device last
 * reached the account, and the last error if the latest attempt failed. Until
 * 2026-12-10 a failed send was silent, so a library that never left a device looked
 * exactly like one that had.
 */
export const SYNC_STATUS = 'sahrae:sync-status';
export interface SyncStatus { okAt: number; error: string | null }
let status: SyncStatus = { okAt: 0, error: null };
export const syncStatus = (): SyncStatus => status;
function setStatus(next: Partial<SyncStatus>): void {
  status = { ...status, ...next };
  try { window.dispatchEvent(new Event(SYNC_STATUS)); } catch { /* no window */ }
}
const ok = () => setStatus({ okAt: Date.now(), error: null });
const failed = (e: unknown) => setStatus({ error: (e as { message?: string })?.message || String(e) || 'unknown error' });

/** True once we learn the table is missing, so we stop retrying every save. */
let tableMissing = false;
/** Set while pulling, so the writes a pull causes do not bounce straight back. */
let applying = false;
/** The patch we installed, so a second start can decline rather than nest. */
let patchedSetItem: ((k: string, v: string) => void) | null = null;

function readLocal(uid: string): Bundle {
  const out: Bundle = {};
  const keys: string[] = [...SYNCED_KEYS];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && !keys.includes(k) && syncedKey(k, uid)) keys.push(k);
    }
  } catch { /* storage unavailable: the fixed keys only */ }
  for (const k of keys) {
    try {
      const raw = localStorage.getItem(k);
      if (raw !== null) out[k] = JSON.parse(raw);
    } catch { /* a corrupt key is not worth failing the whole sync for */ }
  }
  return out;
}

function writeLocal(bundle: Bundle, uid: string): void {
  applying = true;
  try {
    for (const [k, v] of Object.entries(bundle)) {
      if (!syncedKey(k, uid)) continue; // never trust the server's key list
      try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota */ }
    }
  } finally {
    applying = false;
  }
}

function readStamps(): Stamps {
  try { return JSON.parse(localStorage.getItem(KEY_STAMPS) || '{}') || {}; } catch { return {}; }
}
let rawSetItem: (k: string, v: string) => void = (k, v) => localStorage.setItem(k, v);
function saveStamps(st: Stamps): void {
  try { rawSetItem(KEY_STAMPS, JSON.stringify(st)); } catch { /* ignore */ }
}
/** A synced key changed here, now. */
function stampKey(k: string): void {
  const st = readStamps();
  st[k] = Date.now();
  saveStamps(st);
}

/** Note in the ledger what a change to a playlist or liked-songs list removed or added back. */
function noteRemovals(k: string, before: string | null, after: string, write: (k: string, v: string) => void): void {
  try {
    const was = before ? JSON.parse(before) : [], is = JSON.parse(after);
    const old = JSON.parse(localStorage.getItem(ITEM_LEDGER) || '{}') as Ledger;
    const next = noteChange(old, k, was, is);
    const text = JSON.stringify(next);
    if (text === JSON.stringify(old)) return;
    write(ITEM_LEDGER, text);
    stampKey(ITEM_LEDGER);
  } catch { /* a list that is not JSON: nothing to note */ }
}

/** Tell the screens which library keys a sync changed, so they read them again. */
function announce(keys: string[]): void {
  if (!keys.length) return;
  try {
    window.dispatchEvent(new CustomEvent(LIBRARY_SYNCED, { detail: keys }));
    if (keys.some((k) => k.startsWith('sahrae_watch_progress_'))) window.dispatchEvent(new Event('sahrae:progress'));
    if (keys.some((k) => k.startsWith('sahrae_my_list_'))) window.dispatchEvent(new Event('sahrae:mylist'));
  } catch { /* no window */ }
}

/** The account's copy, or null when it cannot be had. */
async function fetchRemote(uid: string): Promise<{ data: Bundle; stamps: Stamps } | null | 'none'> {
  if (!supabase) return null;
  const { data, error } = await supabase.from(TABLE).select('state, updated_at').eq('user_id', uid).maybeSingle();
  if (error) {
    // 42P01 is Postgres for "relation does not exist": the table has not been made yet.
    if (error.code === '42P01' || /does not exist/i.test(error.message)) tableMissing = true;
    failed(error);
    return null;
  }
  if (!data?.state) return 'none';
  const env = data.state as Envelope;
  const at = env.updatedAt || Date.parse(data.updated_at || '') || 0;
  const remoteData = env.data || {};
  // A copy from before key times: every key it has counts as changed when it was sent.
  const stamps: Stamps = env.stamps || Object.fromEntries(Object.keys(remoteData).map((k) => [k, at]));
  return { data: remoteData, stamps };
}

/**
 * Merge this device's library with the account's: take what the account has newer,
 * and say whether the account needs this device's. Returns the keys this device took.
 */
async function reconcile(uid: string): Promise<{ took: string[]; send: Bundle | null; stamps: Stamps } | null> {
  const remote = await fetchRemote(uid);
  if (remote === null) return null;
  const local = { data: readLocal(uid), stamps: readStamps() };
  if (remote === 'none') return { took: [], send: local.data, stamps: local.stamps };
  const m = mergeBundles(local, remote);
  const took = m.toLocal.filter((k) => syncedKey(k, uid));
  if (took.length) writeLocal(Object.fromEntries(took.map((k) => [k, m.data[k]])), uid);
  saveStamps({ ...readStamps(), ...m.stamps });
  return { took, send: m.toRemote ? m.data : null, stamps: m.stamps };
}

async function currentUid(): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getUser();
    knownUid = data.user?.id || null;
    return knownUid;
  } catch { return null; }
}

/**
 * Pull the server copy and apply it when it is newer than this device's.
 *
 * Returns whether anything was applied, so the caller can refresh state that
 * was read at startup.
 */
export async function pull(): Promise<boolean> {
  if (!supabase || tableMissing) return false;
  const uid = await currentUid();
  if (!uid) return false;

  try {
    const r = await reconcile(uid);
    if (!r) return false;
    ok();
    // This device had something the account did not (or newer): send it.
    if (r.send) schedulePush(1500);
    announce(r.took);
    return r.took.length > 0;
  } catch (e) {
    failed(e);
    return false;
  }
}

let pending: number | undefined;
/** When the scheduled send will happen. */
let pendingDue = 0;

/**
 * Push local state up.
 *
 * Debounced: liking a song writes localStorage immediately and schedules one
 * upload, so hammering the like button is one request rather than thirty.
 */
export function schedulePush(delayMs = 2500): void {
  if (!supabase || tableMissing || applying) return;
  // A send already due sooner stands. Progress saves every 30 s used to push the
  // 60 s send back each time, so a film watched through was never sent.
  const due = Date.now() + delayMs;
  if (pending !== undefined && pendingDue <= due) return;
  window.clearTimeout(pending);
  pendingDue = due;
  pending = window.setTimeout(() => { pending = undefined; void push(); }, delayMs);
}

export async function push(): Promise<boolean> {
  if (!supabase || tableMissing) return false;
  const uid = await currentUid();
  if (!uid) return false;

  // Before sending, merge with the account's copy (other devices' changes), so
  // sending never drops what they added. Unreachable: nothing is sent, as sending
  // this device's copy alone is exactly what wiped other devices' playlists.
  let r: Awaited<ReturnType<typeof reconcile>> = null;
  try { r = await reconcile(uid); } catch (e) { failed(e); r = null; }
  if (!r) return false;
  announce(r.took);
  if (!r.send) { ok(); return true; } // the account already has all of this

  const now = Date.now();
  const envelope: Envelope = { data: r.send, updatedAt: now, stamps: r.stamps };

  try {
    const { error } = await supabase
      .from(TABLE)
      .upsert({ user_id: uid, state: envelope, updated_at: new Date(now).toISOString() },
        { onConflict: 'user_id' });
    if (error) {
      if (error.code === '42P01' || /does not exist/i.test(error.message)) tableMissing = true;
      failed(error);
      return false;
    }
    ok();
    return true;
  } catch (e) {
    failed(e);
    return false;
  }
}

/** Settings' "Sync now": take the account's changes, then send this device's. */
export async function syncNow(): Promise<boolean> {
  if (!supabase) { failed('not signed in to an account'); return false; }
  if (tableMissing) { failed('the library table is missing on the server'); return false; }
  const uid = await currentUid();
  if (!uid) { failed('not signed in'); return false; }
  const changed = await pull();
  const sent = await push();
  if (changed) announce([...SYNCED_KEYS]);
  return sent;
}

/**
 * Start syncing.
 *
 * Pulls once, then pushes on change. `storage` only fires for OTHER tabs, so it
 * is not enough on its own — the app's own writes are caught by patching
 * setItem, which is intrusive but is the one place that sees every mutation
 * without threading a callback through every hook that owns state.
 */
export function startSync(onPulled?: () => void, onSettled?: () => void): () => void {
  if (!supabase) { onSettled?.(); return () => {}; }
  // React StrictMode runs effects twice in development. Patching setItem a
  // second time would wrap the first patch, and the teardown would then restore
  // the WRAPPER as if it were the original — leaving a permanent double-push on
  // every write. Refuse the second start instead.
  if (patchedSetItem) return () => {};

  // onSettled: the first pull has finished and changed nothing, so what is on
  // this device is what the app should start with.
  void pull().then((changed) => { if (changed) onPulled?.(); else onSettled?.(); });

  const nativeSetItem = localStorage.setItem.bind(localStorage);
  rawSetItem = nativeSetItem;
  const patched = (k: string, v: string) => {
    // Playlists and liked songs: what this change removed, so other devices remove it too
    // (everything else in these lists is put together across devices, syncKeys.mergeItems).
    const listed = !applying && UNION_KEYS.has(k);
    let before: string | null = null;
    if (listed) { try { before = localStorage.getItem(k); } catch { /* unreadable: nothing noted */ } }
    nativeSetItem(k, v);
    if (applying || !syncedKey(k, knownUid)) return;
    if (listed) noteRemovals(k, before, v, nativeSetItem);
    // When this key changed here, so a merge knows which copy is the later one.
    stampKey(k);
    // Watch progress ticks every 30 s while a film plays: send it once things settle.
    schedulePush(k.startsWith('sahrae_watch_progress_') ? 60_000 : 2500);
  };
  localStorage.setItem = patched as typeof localStorage.setItem;
  patchedSetItem = patched;

  // Another tab changed something — take it rather than racing it.
  const onStorage = (e: StorageEvent) => {
    if (e.key && (SYNCED_KEYS as readonly string[]).includes(e.key)) schedulePush(4000);
  };
  window.addEventListener('storage', onStorage);

  // Leaving is the moment most likely to lose an unsent change; coming back, the
  // moment to take what other devices changed meanwhile.
  const onHide = () => { if (document.hidden) void push(); else void pull(); };
  document.addEventListener('visibilitychange', onHide);
  // An app left open (a TV) catches up with the others every few minutes.
  const recheck = window.setInterval(() => { if (!document.hidden) void pull(); }, RECHECK_MS);

  return () => {
    // Only unpatch if ours is still the installed one.
    if (localStorage.setItem === patchedSetItem) localStorage.setItem = nativeSetItem;
    patchedSetItem = null;
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', onHide);
    window.clearInterval(recheck);
    window.clearTimeout(pending);
  };
}

/** Whether the backing table is missing, so setup can be surfaced once. */
export function syncUnavailable(): boolean { return tableMissing; }

/**
 * The SQL that turns both features on. Run once in Supabase → SQL Editor.
 *
 * user_state   — a listener's library, readable and writable only by them.
 * search_cache — YouTube results shared by everyone, so the quota is spent once
 *                per query rather than once per person. Readable by all,
 *                writable by signed-in users; the rows contain nothing private,
 *                only public YouTube metadata somebody already searched for.
 * play_proof   — which movie server played which film or episode, so the next
 *                viewer starts on one that works (services/playProof.ts).
 *                Readable by all; written only through report_play, which
 *                checks its input, so nobody can write arbitrary rows.
 *                server_health sums it per server for the server pool.
 */
export const SETUP_SQL = `-- 1. A listener's own library, private to them.
create table if not exists user_state (
  user_id    uuid primary key references auth.users on delete cascade,
  state      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table user_state enable row level security;

create policy "own row" on user_state
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);


-- 2. Shared YouTube search results. Public metadata only, no user data.
--    Turns a 100-unit search into a one-off cost for the whole user base.
create table if not exists search_cache (
  cache_key  text primary key,
  payload    jsonb not null,
  created_at timestamptz not null default now()
);

alter table search_cache enable row level security;

create policy "anyone may read" on search_cache
  for select using (true);

create policy "signed-in may fill" on search_cache
  for insert with check (auth.role() = 'authenticated');

create policy "signed-in may refresh" on search_cache
  for update using (auth.role() = 'authenticated');

-- Results older than a day are stale; drop them so the table stays small.
create index if not exists search_cache_age on search_cache (created_at);

-- 3. Which server played which title, shared so the next viewer starts on one
--    that works. Keys look like movie:27205 or tv:119051:2:1.
create table if not exists play_proof (
  title_key  text not null check (title_key ~ '^(movie:[0-9]{1,9}|tv:[0-9]{1,9}:[0-9]{1,3}:[0-9]{1,4})$'),
  server_id  text not null check (server_id ~ '^[a-z0-9]{2,20}$'),
  ok_count   integer not null default 0,
  fail_count integer not null default 0,
  last_ok    timestamptz,
  last_fail  timestamptz,
  primary key (title_key, server_id)
);

alter table play_proof enable row level security;

drop policy if exists "anyone may read" on play_proof;
create policy "anyone may read" on play_proof
  for select using (true);

-- Season look-ups ("which episodes play") match on a key prefix.
create index if not exists play_proof_prefix on play_proof (title_key text_pattern_ops);

-- The only way in: one success or failure for one title and server.
create or replace function report_play(p_title text, p_server text, p_ok boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_title !~ '^(movie:[0-9]{1,9}|tv:[0-9]{1,9}:[0-9]{1,3}:[0-9]{1,4})$'
     or p_server !~ '^[a-z0-9]{2,20}$' then
    return;
  end if;
  insert into play_proof as p (title_key, server_id, ok_count, fail_count, last_ok, last_fail)
  values (p_title, p_server,
          case when p_ok then 1 else 0 end, case when p_ok then 0 else 1 end,
          case when p_ok then now() end, case when p_ok then null else now() end)
  on conflict (title_key, server_id) do update set
    ok_count   = p.ok_count   + case when p_ok then 1 else 0 end,
    fail_count = p.fail_count + case when p_ok then 0 else 1 end,
    last_ok    = case when p_ok then now() else p.last_ok end,
    last_fail  = case when p_ok then p.last_fail else now() end;
end $$;

revoke all on function report_play(text, text, boolean) from public;
grant execute on function report_play(text, text, boolean) to anon, authenticated;

-- 4. How each server is doing for viewers, across every title, so the app can
--    stand down a server that keeps failing and bring in the next best
--    (src/services/serverPoolRank.ts, crowdFailing). Rows count when they were
--    last touched within p_hours; their counts are per title, all-time.
create or replace function server_health(p_hours integer default 72)
returns table (server_id text, ok bigint, fail bigint, last_ok timestamptz, last_fail timestamptz)
language sql stable security definer set search_path = public as $$
  select p.server_id,
         sum(p.ok_count)::bigint,
         sum(p.fail_count)::bigint,
         max(p.last_ok),
         max(p.last_fail)
  from play_proof p
  where greatest(coalesce(p.last_ok, 'epoch'::timestamptz), coalesce(p.last_fail, 'epoch'::timestamptz))
        > now() - make_interval(hours => least(greatest(coalesce(p_hours, 72), 1), 720))
  group by p.server_id;
$$;

revoke all on function server_health(integer) from public;
grant execute on function server_health(integer) to anon, authenticated;`;
