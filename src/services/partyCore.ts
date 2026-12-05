/**
 * Party Mode's rules, pure so party-check runs them alone (sauti-check.mjs).
 *
 * The host (a TV, or any Sahrae playing music) shows a code and a QR. Guests open the
 * link on their phones, with no account, search the catalogue and add songs to the host's
 * queue. Everything a guest sends is checked here before the host does anything with it:
 * a song is a catalogue id with a title and an artist, its cover only from Deezer's own
 * image servers, a name no longer than a name; and one guest cannot flood the queue.
 */

export type PartySong = { dz: number; title: string; artist: string; artistId: number; duration: number; cover?: string };
export type PartyAdd = { t: 'add'; guest: string; name: string; song: PartySong };
export type PartyNow = {
  t: 'now'; host: string;
  playing: { title: string; artist: string; cover?: string } | null;
  next: { title: string; artist: string; by?: string }[];
};
export type PartyAck = { t: 'ack'; guest: string; ok: boolean; why?: string; ahead?: number };

const str = (x: unknown, max: number): string | null =>
  typeof x === 'string' && x.trim() && x.length <= max ? x.trim() : null;
const COVER = /^https:\/\/(e-)?cdns?-images\.dzcdn\.net\/images\/cover\/[a-f0-9]{32}\/\d+x\d+-[\w-]+\.jpg$/;

export function cleanName(x: unknown): string {
  const s = typeof x === 'string' ? x.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24) : '';
  return s || 'A guest';
}

export function validSong(x: unknown): PartySong | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const dz = Number(o.dz);
  if (!Number.isInteger(dz) || dz <= 0 || dz > 1e13) return null;
  const title = str(o.title, 200), artist = str(o.artist, 200);
  if (!title || !artist) return null;
  const duration = Number(o.duration);
  if (!(duration >= 30 && duration <= 3600)) return null;
  const artistId = Number.isInteger(Number(o.artistId)) ? Number(o.artistId) : 0;
  const cover = typeof o.cover === 'string' && COVER.test(o.cover) ? o.cover : undefined;
  return { dz, title, artist, artistId, duration, cover };
}

export function validAdd(x: unknown): PartyAdd | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (o.t !== 'add') return null;
  const guest = str(o.guest, 40);
  const song = validSong(o.song);
  if (!guest || !/^[\w-]+$/.test(guest) || !song) return null;
  return { t: 'add', guest, name: cleanName(o.name), song };
}

export function validNow(x: unknown): PartyNow | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (o.t !== 'now' || !Array.isArray(o.next)) return null;
  const p = o.playing as Record<string, unknown> | null;
  const playing = p && str(p.title, 200) && str(p.artist, 200)
    ? { title: String(p.title), artist: String(p.artist), cover: typeof p.cover === 'string' && /^https:\/\//.test(p.cover) ? p.cover : undefined }
    : null;
  const next = (o.next as unknown[]).slice(0, 15).flatMap((n) => {
    const r = n as Record<string, unknown>;
    const title = str(r?.title, 200), artist = str(r?.artist, 200);
    return title && artist ? [{ title, artist, by: typeof r.by === 'string' ? cleanName(r.by) : undefined }] : [];
  });
  return { t: 'now', host: cleanName(o.host), playing, next };
}

export function validAck(x: unknown): PartyAck | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (o.t !== 'ack' || typeof o.guest !== 'string' || typeof o.ok !== 'boolean') return null;
  return { t: 'ack', guest: o.guest, ok: o.ok, why: typeof o.why === 'string' ? o.why.slice(0, 120) : undefined, ahead: Number.isInteger(o.ahead) ? Number(o.ahead) : undefined };
}

/** One guest: a song every 8 seconds at most, and no more than 5 of theirs waiting at once. */
export const ADD_GAP_MS = 8000;
export const MAX_WAITING = 5;

/**
 * Whether the host takes this guest's song now. `last` is when the guest last added one,
 * `waiting` how many of theirs are still to play, `queued` whether the song is already
 * waiting (anyone's).
 */
export function mayAdd(now: number, last: number | undefined, waiting: number, queued: boolean): { ok: true } | { ok: false; why: string } {
  if (queued) return { ok: false, why: 'That song is already in the queue.' };
  if (waiting >= MAX_WAITING) return { ok: false, why: `You have ${MAX_WAITING} songs waiting. Add more once one has played.` };
  if (last !== undefined && now - last < ADD_GAP_MS) return { ok: false, why: 'One moment: a song every few seconds.' };
  return { ok: true };
}
